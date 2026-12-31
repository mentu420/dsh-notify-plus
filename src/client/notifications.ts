/**
 * dsh-notify-plus — client-side notification controller.
 *
 * 通道：渲染进程的 Web `Notification` API。
 *   - 桌面 App（Electron）：就是系统原生通知，发送方身份是 App 本身；DSH 壳对
 *     非 media 权限一律放行（`apps/desktop/src/microphone-permissions.ts`），
 *     因此 `Notification.permission` 恒为 `granted`，没有授权流程；
 *   - 浏览器：走浏览器通知，首次需要一次用户手势（设置卡的「开启通知」）。
 *
 * 事件源全部是**官方 client 缝**，不依赖 host 侧自建事件或 HTTP 上报：
 *   - `ctx.uiSession.sessionStatus`：每个会话的 `running` / `pendingInteraction`
 *     / `completionUnread`。`completionUnread` 由官方运行时在「会话结束但主视图
 *     不在该会话」时置位，正是「后台会话跑完了」的权威判据；
 *   - `ctx.remote.$on('api-session/error')`：会话级错误；
 *   - `ctx.sessions.list`：标题、`origin === 'subagent'` 与「会话被移除」。
 *
 * 投递失败一律静默（通知是增益不是依赖），但**订阅回调里的异常绝不冒泡**：
 * 这些回调挂在官方事件总线上，抛错会污染主视图与其它插件。
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the ui-session Context merge (ctx.uiSession, sessionStatus).
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
// Type-only: pulls the session controller merge (ctx.sessions) and remote events.
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import {
  approvalDetailOf, errorDedupKey, isTurnEnd, noticePriorityOf, notificationTagOf, parseClockMinutes,
  pruneExpired, quietHoursActive, replacesPreviousNotice, sessionLabelOf, summaryOf, systemSoundSuppressed,
  tagSupportedBy, type NoticeKind, type NoticePriority,
} from '../notify-policy.ts'
import type { NotifyConfig } from './config.ts'
import type { LocaleT } from './locale.ts'
import type { OpenSession } from './navigation.ts'
import { applyRunNotifications } from './run-scripts.ts'
import { playNoticeSound } from './sound.ts'

/** 通知正文最大长度（超出截断加 …），保持系统横幅一行可读。 */
const BODY_MAX = 96

/** 轮次完成去重窗口：同一会话 5s 内只发一条（running 抖动/重连会重复上报）。 */
const TURN_DEDUP_MS = 5_000

/** 出错去重窗口：同一会话的同一错误 30s 内只发一条。 */
const ERROR_DEDUP_MS = 30_000

/**
 * 持有 Notification 对象的最长时间。Electron 的点击/关闭回调在通知被 GC 后
 * 不再触发（Electron 通知的已知坑），而 `onclose` 并不保证到达，所以用一张
 * 有界表持有引用，超时兜底释放，避免长跑后无界增长。
 */
const HOLD_MS = 5 * 60_000

/** 会话列表行（本控制器用到的字段面）。 */
interface SessionRowLike {
  title?: string
  displayTitle?: string
  origin?: string
  retainedBy?: { mainView?: number }
}

/** `ctx.sessions` 的最小面（导航不在这里，见 navigation.ts）。 */
interface SessionsLike {
  list: {
    getSnapshot(): { ids: string[]; byId: Record<string, SessionRowLike> }
    subscribe(listener: () => void): () => void
  }
}

/** 单个会话的官方 UI 状态。 */
interface StatusLike {
  running?: boolean | undefined
  pendingInteraction?: { kind: string; key: string; sessionId: string } | undefined
  completionUnread?: boolean | undefined
}

/** 会话状态表的最小面（可观察快照存储）。 */
interface StatusStoreLike {
  getSnapshot(): ReadonlyMap<string, StatusLike>
  subscribe(listener: () => void): () => void
}

/** `ctx.uiSession` 的最小面：0.3 之前状态表挂在它上面。 */
interface UiSessionLike {
  readonly sessionStatus?: StatusStoreLike | undefined
}

/**
 * 取会话状态表。
 *
 * DSH 0.3 起状态表由独立包 `dsh-client-ui-session-status` 注册成**关联服务**。
 * 0.4 起 Cordis 关联服务键名使用冒号：`uiSession:sessionStatus`（属性访问仍是
 * `ctx.uiSession.sessionStatus`）。没有在 `inject` 里声明它时，从 `ctx.uiSession`
 * 读 `sessionStatus` 会被 cordis 的服务代理直接抛错；这个抛错发生在 apply 阶段，
 * 会把整个 client 半区判成启动失败。所以按名字直接向注册表要冒号服务名
 * （`ctx.get` 不触发 inject 校验），再回落到旧宿主挂在实例上的成员。
 * 两条路都拿不到时返回 undefined，插件退化为「只有设置卡、不发通知」。
 * @param ctx - client root context。
 * @param uiSession - 已解析的 `uiSession` 服务（可能没有状态表成员）。
 * @returns 可观察的状态表；不可用时 undefined。
 */
function statusStoreOf(ctx: ClientContext, uiSession: UiSessionLike | undefined): StatusStoreLike | undefined {
  const isStore = (value: unknown): value is StatusStoreLike => {
    const candidate = value as Partial<StatusStoreLike> | null | undefined
    return typeof candidate?.getSnapshot === 'function' && typeof candidate.subscribe === 'function'
  }
  const nested = ctx.get('uiSession:sessionStatus') as unknown as StatusStoreLike | undefined
  if (isStore(nested)) return nested
  try {
    const legacy = uiSession?.sessionStatus
    return isStore(legacy) ? legacy : undefined
  } catch {
    // 旧宿主里这个成员同样受服务代理约束：读不到就当作没有状态表。
    return undefined
  }
}

/** `ctx.remote` 的最小面。 */
interface RemoteLike {
  $on(event: 'api-session/error', listener: (sessionId: string, message: string) => void): () => void
}

/** 通知文案与配置的读取面（由组合器注入）。 */
export interface NotifyRuntime {
  /** 当前配置快照。 */
  config: () => NotifyConfig
  /** locale 绑定的翻译函数。 */
  t: LocaleT
  /** 当前语言 id（`zh` / `en`），用于 displayReason 取词。 */
  activeLocale: () => string
}

/** A notification submitted by another local client plugin. */
export interface ExternalNotice {
  source: string
  key: string
  title: string
  body: string
  priority?: 'info' | 'blocking'
  onOpen?: () => void
}

/** Public client-side notification seam (version 1). */
export interface NotifyPlusService {
  readonly version: 1
  notify(input: ExternalNotice): { shown: boolean; reason?: string }
}

/** 一条待投递的通知。 */
interface Notice {
  kind: NoticeKind
  /**
   * 聚合键：会话通知用 `sessionId`，运行通知用脚本身份/类别。
   * 决定 tag、替换关系与持有表。
   */
  key: string
  /** 会话身份；运行通知没有会话。 */
  sessionId?: string
  title: string
  body: string
  /** 显式优先级；缺省时按通知类别决定（外部提醒可由调用方传入）。 */
  priority?: NoticePriority
  /** 点击后的动作；缺省时打开 `sessionId`。 */
  open?: () => void
}

/** 设备平台串（Windows 上不发 tag，见 notificationTagOf 的契约）。 */
function platformOf(): string {
  if (typeof navigator === 'undefined') return ''
  // platform 比 userAgent 稳（UA 会被伪装/精简）；两者都读，交给整词判据。
  return `${navigator.platform ?? ''} ${navigator.userAgent}`
}

/** 页面当前是否「用户正在看」：可见且有焦点。 */
function watchingNow(): boolean {
  if (typeof document === 'undefined') return false
  return document.visibilityState === 'visible' && document.hasFocus()
}

/** 通知权限状态（`unsupported` 表示该运行时不提供 Notification）。 */
export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission
}

/**
 * 申请通知权限。**必须在用户手势里调用**（浏览器会静默拒绝无手势的请求）；
 * 桌面 App 恒为已授权，此调用直接返回 granted。
 * @returns 申请后的权限状态。
 */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

/**
 * 发一条测试通知（设置卡按钮用；同时消化掉浏览器对 requestPermission 的
 * 用户手势要求）。
 *
 * ⚠ 与真实通知**完全一致**的两点，否则「试听」听到的和实际收到的不是一回事：
 *  1. **恒带 `silent`**：真实通知一律静音系统声（音色由本插件合成），试听
 *     也必须静音。否则 Windows 上会「系统提示音 + 插件合成音」同时响——双声，
 *     而且跟真实体验对不上（真实通知没有系统声那一份）。
 *  2. **用固定的测试 tag**：连点几次「试听」时后一条替换前一条，不在通知
 *     中心里堆一排一样的测试卡。
 * @param title - 通知标题。
 * @param body - 通知正文。
 * @returns 实际投递成功时为 true。
 */
export function sendTestNotification(title: string, body: string): boolean {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
  try {
    const notification = new Notification(title, {
      body,
      silent: systemSoundSuppressed(),
      ...(tagSupportedBy(platformOf()) ? { tag: 'dsh-notify-plus:test' } : {}),
    })
    notification.onclick = () => { try { window.focus() } catch { /* 聚焦可能被拒绝 */ } }
    return true
  } catch {
    return false
  }
}

/**
 * 安装通知控制器：订阅官方 client 事件并按策略投递系统通知。
 *
 * @param ctx - client root context。
 * @param runtime - 配置与文案读取面。
 * @param openSession - 打开会话（点击通知时的导航入口，见 navigation.ts）。
 */
export function applyNotifications(
  ctx: ClientContext,
  runtime: NotifyRuntime,
  openSession: OpenSession,
): NotifyPlusService | undefined {
  // activation safety：服务对象在 apply 时一次性取出。回调里再走 `ctx.<service>`
  // 会撞上「inactive context」，在桌面壳里会升级成启动失败。
  const sessions = ctx.get('sessions') as unknown as SessionsLike | undefined
  const uiSession = ctx.get('uiSession') as unknown as UiSessionLike | undefined
  const sessionStatus = statusStoreOf(ctx, uiSession)
  const remote = ctx.get('remote') as unknown as RemoteLike | undefined
  // 组合可能缺少会话控制器或 ui-session（自定义 profile）：此时插件退化为只有
  // 设置卡，绝不抛错——client 入口抛错会让桌面壳判定启动失败。
  if (sessions === undefined || typeof sessions.list?.getSnapshot !== 'function') return
  if (sessionStatus === undefined) return

  /** 已发出的通知（按会话）：既用于替换，也持有引用防 GC。 */
  const live = new Map<string, { notification: Notification; at: number; priority: NoticePriority }>()
  /**
   * 阻塞性通知（审批 / 提问）单独记账：它们带 `requireInteraction`，**必须
   * 留在通知中心等人来点**，不能被同会话后续的信息类通知顶掉。
   *
   * Windows 上这条差别是生死问题：`close()` 会把 toast 从通知中心摘掉。
   * 旧实现用一张 `live` 表管所有通知，于是「审批卡 → 轮次完成」会把审批卡
   * 关掉，用户回到电脑只看到一条无关的完成提示，需要处理的那个请求凭空
   * 消失。分开记账后，信息类通知只顶掉同类，阻塞卡一直留到用户点击。
   */
  const blockingLive = new Map<string, { notification: Notification; at: number }>()
  /** 各类去重表。 */
  const lastTurnAt = new Map<string, number>()
  const lastErrorAt = new Map<string, number>()
  /** 上一条已通知的会话级时间（避免 completionUnread 与 running 边沿双发）。 */
  const lastNotifiedAt = new Map<string, number>()
  /** 上一次观测到的 running / pendingInteraction key。 */
  const running = new Map<string, boolean | undefined>()
  const pendingKeys = new Map<string, string>()
  /**
   * 会话标题与子代理标记的最后已知值：行被移除后（会话结束）仍要用它们判定
   * 「是不是子代理」与「正文写什么」。生命周期与行绑定——会话被移除时清掉，
   * 所以表的大小上界是「当前列表里的会话数」，不会随历史会话无界增长。
   */
  const knownLabels = new Map<string, string>()
  const knownSubagent = new Map<string, boolean>()
  const platform = platformOf()
  /** 首次快照只建基线，不为历史状态补通知。 */
  let baselined = false

  const snapshotOf = (): { ids: string[]; byId: Record<string, SessionRowLike> } => sessions.list.getSnapshot()

  /**
   * 记住一行的身份信息。会话被移除后 `byId` 里就没有它了，而「子代理不该弹」
   * 与「正文用会话名」这两条判定都要在移除之后继续成立，所以标记必须落缓存。
   */
  const rememberRow = (sessionId: string): void => {
    const row = snapshotOf().byId[sessionId]
    if (row === undefined) return
    const label = sessionLabelOf(row.title ?? row.displayTitle)
    if (label !== undefined) knownLabels.set(sessionId, label)
    knownSubagent.set(sessionId, row.origin === 'subagent')
  }

  /** 会话身份标签：标题 → 最后已知标题 → 短 id（用户至少能分辨是哪一个）。 */
  const labelOf = (sessionId: string): string => {
    rememberRow(sessionId)
    return knownLabels.get(sessionId) ?? sessionId.slice(0, 8)
  }

  const isSubagent = (sessionId: string): boolean => {
    rememberRow(sessionId)
    return knownSubagent.get(sessionId) === true
  }
  const isMainView = (sessionId: string): boolean =>
    (snapshotOf().byId[sessionId]?.retainedBy?.mainView ?? 0) > 0

  /** 免打扰：审批 / 提问 / 出错 / 脚本失败属阻塞性或故障类，不受限制。 */
  const quietNow = (kind: NoticeKind, cfg: NotifyConfig): boolean => {
    if (!cfg.quietHours) return false
    if (kind === 'approval' || kind === 'question' || kind === 'error' || kind === 'scriptFailure') return false
    const start = parseClockMinutes(cfg.quietStart)
    const end = parseClockMinutes(cfg.quietEnd)
    if (start === undefined || end === undefined) return false
    const now = new Date()
    return quietHoursActive(now.getHours() * 60 + now.getMinutes(), start, end)
  }

  /** 类别开关。 */
  const kindEnabled = (kind: NoticeKind, cfg: NotifyConfig): boolean => {
    switch (kind) {
      case 'approval': return cfg.approval
      case 'question': return cfg.question
      case 'turn': return cfg.turn
      case 'sessionDone': return cfg.sessionDone
      case 'error': return cfg.error
      case 'subagent': return cfg.subagent
      case 'scriptSuccess': return cfg.scriptSuccess
      case 'scriptFailure': return cfg.scriptFailure
      case 'scriptStopped': return cfg.scriptStopped
      case 'mail': return cfg.mail
      default: return false
    }
  }

  /**
   * 丢掉一条通知的持有引用。
   *
   * ⚠ 只在**存的就是这一条**时才删：同一会话可能同时有一条信息卡与一条阻塞
   * 卡（见 `blockingLive`），`onclose` 回调不知道自己是哪一条，无条件按会话删
   * 会误伤另一条——那条卡从此不再被替换，也不再被持有（Electron 通知被 GC 后
   * 点击回调不再触发）。
   * @param key - 聚合键（会话 id 或脚本身份）。
   * @param notification - 触发回调的那条通知。
   */
  const release = (key: string, notification: Notification): void => {
    if (live.get(key)?.notification === notification) live.delete(key)
  }

  /** 丢掉一条阻塞性通知的持有引用（同 `release`：只删存着的那一条）。 */
  const releaseBlocking = (key: string, notification: Notification): void => {
    if (blockingLive.get(key)?.notification === notification) blockingLive.delete(key)
  }

  /** 策略过滤 + 真投递。所有失败静默。 */
  const notify = (notice: Notice): boolean => {
    try {
      if (typeof Notification === 'undefined') return false
      if (Notification.permission !== 'granted') return false
      const cfg = runtime.config()
      if (!cfg.enabled) return false
      // 子代理会话只由 subagent 开关决定：主开关不能把子代理刷屏一起放出来。
      // 运行通知没有 sessionId，不参与这条归一化。
      const kind: NoticeKind = notice.sessionId !== undefined
        && isSubagent(notice.sessionId)
        && notice.kind !== 'subagent'
        ? 'subagent'
        : notice.kind
      if (!kindEnabled(kind, cfg)) return false
      if (quietNow(kind, cfg)) return false

      // 同一会话的新通知替换旧卡（tag 相同由系统合并，这里再显式关掉上一条，
      // 两条路径互为兜底：Windows 不发 tag，只能靠 close）。
      //
      // ⚠ 但**不能无条件关**：阻塞性通知（审批 / 提问）带 requireInteraction，
      // 留在通知中心等人来点。若随后一条信息类通知（轮次完成 / 出错 / 会话结束）
      // 把它关掉，Windows 会把 toast 从通知中心摘掉——用户回到电脑只看到一条
      // 无关提示，那个需要处理的请求凭空消失。规则见 replacesPreviousNotice：
      // 阻塞卡只被新的阻塞卡顶掉，信息卡只顶掉信息卡。
      const priority = notice.priority ?? noticePriorityOf(kind)
      if (priority === 'blocking') {
        // 新的阻塞请求取代同会话旧的阻塞请求（用户已经处理完前一个）。
        const previousBlocking = blockingLive.get(notice.key)
        if (previousBlocking !== undefined) {
          try { previousBlocking.notification.close() } catch { /* 已关闭 */ }
          releaseBlocking(notice.key, previousBlocking.notification)
        }
      } else {
        const previous = live.get(notice.key)
        if (previous !== undefined && replacesPreviousNotice(previous.priority, priority)) {
          try { previous.notification.close() } catch { /* 已关闭 */ }
          release(notice.key, previous.notification)
        }
      }
      const tag = notificationTagOf(platform, notice.key, priority)
      const notification = new Notification(notice.title, {
        body: notice.body,
        ...(tag === undefined ? {} : { tag }),
        // 系统声一律静音：音色由本插件合成（Web Notification 无法指定音色），
        // 叠加系统声会变成双声，「关闭声音」也关不掉系统那一份。
        silent: systemSoundSuppressed(),
        // 阻塞性通知留在通知中心等用户处理，其余自动消失。
        requireInteraction: priority === 'blocking',
      })
      // 音效在通知构造之后播放：构造失败（权限撤销等）就不该只响一声没有横幅。
      playNoticeSound(kind, cfg.sound)
      if (priority === 'blocking') {
        blockingLive.set(notice.key, { notification, at: Date.now() })
      } else {
        live.set(notice.key, { notification, at: Date.now(), priority })
      }
      notification.onclick = () => {
        release(notice.key, notification)
        releaseBlocking(notice.key, notification)
        try { window.focus() } catch { /* 浏览器可能拒绝聚焦 */ }
        if (notice.open !== undefined) {
          // 运行通知或外部提醒的点击动作；回调异常不得阻断通知关闭。
          try {
            notice.open()
          } catch {
            /* 外部回调失败只丢这一次点击动作 */
          }
        } else if (notice.sessionId !== undefined) {
          // 导航入口缺失或拒绝时不抛错：通知已送达，点击失败只留一条可见提示。
          if (!openSession(notice.sessionId)) {
            console.warn(`[dsh-notify-plus] 会话 ${notice.sessionId} 打开失败：导航入口不可用`)
          }
        }
        try { notification.close() } catch { /* 已关闭 */ }
      }
      notification.onclose = () => { release(notice.key, notification); releaseBlocking(notice.key, notification) }
      notification.onerror = () => { release(notice.key, notification); releaseBlocking(notice.key, notification) }
      lastNotifiedAt.set(notice.key, Date.now())
      return true
    } catch {
      // 构造失败（权限被撤销、平台不支持）：静默，通知是增益不是依赖。
      return false
    }
  }

  /** 清理过期条目（onclose 未必到达，去重表也必须逐事件收敛）。 */
  const sweep = (): void => {
    const now = Date.now()
    for (const [key, entry] of live) {
      if (now - entry.at >= HOLD_MS) live.delete(key)
    }
    // 阻塞性通知同样要过期回收：它一直留在通知中心，引用不放手会无界增长。
    for (const [key, entry] of blockingLive) {
      if (now - entry.at >= HOLD_MS) blockingLive.delete(key)
    }
    pruneExpired(lastTurnAt, now, TURN_DEDUP_MS)
    pruneExpired(lastErrorAt, now, ERROR_DEDUP_MS)
    pruneExpired(lastNotifiedAt, now, HOLD_MS)
  }

  /**
   * 会话完成的公共判定：只要用户**没有正看着这个会话**就提醒。
   *   - 运行时已判定（`completionUnread`）= 后台会话跑完了，直接提醒；
   *   - 否则看「窗口是否在前台」：切到别的 App / 最小化时也要提醒；
   *   - 再看「主视图是不是这个会话」：正看着 A 而 B 跑完，B 必须提醒。
   * 三者取或：只要有一条说明用户看不见它，就不算打扰。
   */
  const shouldNotifyCompletion = (sessionId: string, completionUnread: boolean): boolean =>
    completionUnread || !watchingNow() || !isMainView(sessionId)

  /** 正文：摘要关闭时只给会话标签，不把内容带到横幅上。 */
  const bodyWith = (cfg: NotifyConfig, label: string, detail: string): string => bodyOf(cfg, label, detail)

  /** 轮次完成（含子代理）：带 5s 去重。 */
  const notifyTurn = (sessionId: string): void => {
    const now = Date.now()
    if (now - (lastTurnAt.get(sessionId) ?? 0) < TURN_DEDUP_MS) return
    lastTurnAt.set(sessionId, now)
    const subagent = isSubagent(sessionId)
    notify({
      kind: subagent ? 'subagent' : 'turn',
      key: sessionId,
      sessionId,
      title: runtime.t(subagent ? 'titleSubagent' : 'titleTurn'),
      body: bodyWith(runtime.config(), labelOf(sessionId), runtime.t('bodyTurn')),
    })
  }

  /** 第一次拿到快照时只记录基线，不为已经发生的状态补通知。 */
  const baseline = (snapshot: ReadonlyMap<string, StatusLike>): void => {
    for (const [sessionId, status] of snapshot) {
      running.set(sessionId, status.running)
      const key = status.pendingInteraction?.key
      if (key !== undefined) pendingKeys.set(sessionId, key)
      labelOf(sessionId)
    }
  }

  // ── 1. 会话状态：轮次结束 / 审批 / 提问 ──────────────────────────────────
  ctx.effect(() => sessionStatus.subscribe(() => {
    try {
      sweep()
      const snapshot = sessionStatus.getSnapshot()
      if (!baselined) {
        baselined = true
        baseline(snapshot)
        return
      }
      const cfg = runtime.config()
      for (const [sessionId, status] of snapshot) {
        // 审批 / 提问：以 pendingInteraction 的 key 变化为「新请求」判据，
        // 同一个请求在快照里持续存在时不会重复通知。
        const pending = status.pendingInteraction
        if (pending === undefined) {
          pendingKeys.delete(sessionId)
        } else if (pending.key !== pendingKeys.get(sessionId)) {
          pendingKeys.set(sessionId, pending.key)
          if (cfg.enabled) notify(pendingNotice(sessionId, pending, labelOf, runtime, cfg))
        }
        // 轮次结束：running → idle，或从未观测到 running 但 completionUnread 置位。
        const previous = running.get(sessionId)
        running.set(sessionId, status.running)
        const ended = isTurnEnd(previous, status.running)
        const backgrounded = status.completionUnread === true
          && previous === undefined
          && Date.now() - (lastNotifiedAt.get(sessionId) ?? 0) >= TURN_DEDUP_MS
        if ((ended || backgrounded) && shouldNotifyCompletion(sessionId, status.completionUnread === true)) {
          notifyTurn(sessionId)
        }
      }
    } catch { /* 观察失败静默 */ }
  }), 'dsh-notify-plus: session status subscription')

  // ── 2. 会话错误 ─────────────────────────────────────────────────────────
  if (remote !== undefined && typeof remote.$on === 'function') {
    ctx.effect(() => remote.$on('api-session/error', (sessionId, message) => {
      try {
        const cfg = runtime.config()
        const now = Date.now()
        const detail = summaryOf(message, BODY_MAX) || runtime.t('bodyUnknownError')
        const key = errorDedupKey(sessionId, detail)
        pruneExpired(lastErrorAt, now, ERROR_DEDUP_MS)
        if (now - (lastErrorAt.get(key) ?? 0) < ERROR_DEDUP_MS) return
        lastErrorAt.set(key, now)
        notify({
          kind: 'error',
          key: sessionId,
          sessionId,
          title: runtime.t('titleError'),
          body: bodyWith(cfg, labelOf(sessionId), detail),
        })
      } catch { /* 观察失败静默 */ }
    }), 'dsh-notify-plus: session error subscription')
  }

  // ── 3. 会话被移除 = 会话完成 ─────────────────────────────────────────────
  ctx.effect(() => {
    let previous = new Set<string>(snapshotOf().ids)
    return sessions.list.subscribe(() => {
      try {
        const next = new Set<string>(snapshotOf().ids)
        // 先刷新仍在列表里的行的身份标记，被移除的那些才能靠缓存判定。
        for (const id of next) rememberRow(id)
        for (const lost of previous) {
          if (next.has(lost)) continue
          const label = labelOf(lost)
          running.delete(lost)
          pendingKeys.delete(lost)
          // 子代理不在这里拦：`notify` 会把它的类别归一成 `subagent`，由该开关决定。
          // 缓存必须在 `notify` 之后清——它内部还要用这两个标记（行已不在快照里）。
          notify({
            kind: 'sessionDone',
            key: lost,
            sessionId: lost,
            title: runtime.t('titleSessionDone'),
            body: bodyWith(runtime.config(), label, runtime.t('bodySessionDone')),
          })
          knownLabels.delete(lost)
          knownSubagent.delete(lost)
        }
        previous = next
      } catch { /* 观察失败静默 */ }
    })
  }, 'dsh-notify-plus: session list subscription')

  // ── 4. dsh-run-scripts 运行结果（可选服务） ───────────────────────────────
  // 服务缺席时模块内部什么都不做；会话通知与设置卡完全不受影响。
  applyRunNotifications(ctx, runtime, notify)

  const external: NotifyPlusService = {
    version: 1,
    notify(input) {
      try {
        sweep()
        if (input === null || typeof input !== 'object') return { shown: false, reason: 'bad-request' }
        const source = typeof input.source === 'string' ? input.source.trim() : ''
        const key = typeof input.key === 'string' ? input.key.trim() : ''
        const title = summaryOf(input.title, 120)
        const body = summaryOf(input.body, 240)
        if (!/^[a-z0-9-]{1,32}$/u.test(source) || key === '' || key.length > 180 || title === '') {
          return { shown: false, reason: 'bad-request' }
        }
        const priority = input.priority === 'info' || input.priority === 'blocking' ? input.priority : undefined
        const shown = notify({
          kind: 'mail',
          key: `ext:${source}:${key}`,
          title,
          body,
          ...(priority !== undefined ? { priority } : {}),
          ...(typeof input.onOpen === 'function' ? { open: input.onOpen } : {}),
        })
        return shown ? { shown: true } : { shown: false, reason: 'suppressed' }
      } catch {
        return { shown: false, reason: 'error' }
      }
    },
  }
  return external
}

/** 正文：摘要关闭时只给会话标签，不把内容带到横幅上。 */
function bodyOf(cfg: NotifyConfig, label: string, detail: string): string {
  if (!cfg.summary) return label
  return detail === '' ? label : summaryOf(`${label} · ${detail}`, BODY_MAX)
}

/** 审批 / 提问通知的组装（两类共用一个入口，判别在 `pending.kind`）。 */
function pendingNotice(
  sessionId: string,
  pending: { kind: string; key: string; sessionId: string },
  labelOf: (id: string) => string,
  runtime: NotifyRuntime,
  cfg: NotifyConfig,
): Notice {
  const label = labelOf(sessionId)
  const bodyWith = (detail: string): string => bodyOf(cfg, label, detail)

  if (pending.kind === 'approval') {
    const request = pending as unknown as {
      toolName?: string
      reason?: string
      displayReason?: unknown
    }
    const tool = typeof request.toolName === 'string' && request.toolName !== ''
      ? request.toolName
      : runtime.t('approvalToolFallback')
    const detail = approvalDetailOf(request, runtime.activeLocale())
    return {
      kind: 'approval',
      key: sessionId,
      sessionId,
      title: runtime.t('titleApproval'),
      body: bodyWith(detail === undefined ? tool : `${tool} · ${detail}`),
    }
  }
  const question = pending as unknown as {
    kind?: string
    questions?: readonly { question?: string }[]
  }
  const first = question.kind === 'plan-review'
    ? runtime.t('questionPlanReview')
    : (typeof question.questions?.[0]?.question === 'string' ? question.questions[0].question : '')
  return {
    kind: 'question',
    key: sessionId,
    sessionId,
    title: runtime.t('titleQuestion'),
    body: bodyWith(summaryOf(first, BODY_MAX)),
  }
}
