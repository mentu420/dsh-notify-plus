/**
 * dsh-notify-plus — dsh-run-scripts 运行通知桥。
 *
 * 触发源是 run-scripts 提供的**只读 client 服务** `runScripts`（version 1），
 * 不是它自己的 DOM、HTTP 路由或 store 内部：
 *   - 服务缺席（未安装 / 停用 / 版本不符）时本模块什么都不做，会话通知不受影响；
 *   - 订阅由 cordis fiber 持有，run-scripts 卸载或 HMR 时自动退订；
 *   - 运行表的变化由 run-scripts 在后台继续轮询保证（`subscribeFeed` 会维持
 *     轮询，即使窗口最小化/被遮挡）。
 *
 * 通知只携带「仓库[/包] · 脚本」身份；失败额外带退出码，最后一行输出受
 * `summary` 隐私开关约束。点击回到该次运行的输出日志。
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import {
  isRunStatus, runLabelOf, runTagKeyOf, summaryOf,
  type RunRowLike, type RunStatus,
} from '../notify-policy.ts'
import type { NotifyConfig } from './config.ts'
import type { LocaleT } from './locale.ts'

/** 通知正文最大长度（与 notifications.ts 的 BODY_MAX 同一系统约束）。 */
const BODY_MAX = 96

/** 运行脚本通知的三类 kind。 */
export type RunNoticeKind = 'scriptSuccess' | 'scriptFailure' | 'scriptStopped'

/** 交给通知控制器投递的一条运行通知。 */
export interface RunNotice {
  kind: RunNoticeKind
  /** 系统聚合键。 */
  key: string
  title: string
  body: string
  /** 点击动作：打开该次运行的日志。 */
  open: () => void
}

/** run-scripts 服务的最小结构面（不 import 它的包）。 */
interface RunFeedLike {
  readonly version: 1
  getSnapshot(): unknown
  subscribeFeed(listener: () => void): () => void
  revealRun(runId: string): boolean
}

/** 本模块需要的配置与文案读取面。 */
export interface RunRuntime {
  config: () => NotifyConfig
  t: LocaleT
}

/** 标题词条（按 kind 固定）。 */
const TITLE_KEYS: Readonly<Record<RunNoticeKind, string>> = {
  scriptSuccess: 'titleScriptSuccess',
  scriptFailure: 'titleScriptFailure',
  scriptStopped: 'titleScriptStopped',
}

/**
 * 校验并收窄 run-scripts 提供的服务。
 *
 * 名字可能被另一个插件占用，或未来版本换了形状；任何不符都只应退化为
 * 「没有脚本通知」，绝不能抛到通知控制器。
 * @param value - `scope.get('runScripts')` 的结果。
 * @returns 可用的服务面，或 undefined。
 */
export function asRunFeed(value: unknown): RunFeedLike | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const candidate = value as Partial<RunFeedLike>
  if (candidate.version !== 1) return undefined
  if (typeof candidate.getSnapshot !== 'function') return undefined
  if (typeof candidate.subscribeFeed !== 'function') return undefined
  if (typeof candidate.revealRun !== 'function') return undefined
  return candidate as RunFeedLike
}

/**
 * 订阅 run-scripts 的运行表并按终态投递通知。
 *
 * 基线规则：`ready` 为 true 的第一份快照只记录、不补发历史终态。之后只对
 * 「上次在跑 → 现在终态」或「两次轮询之间新出现且已终态」的 run 发一次；
 * 同一 run 的同一终态重复快照不会重复通知。
 *
 * @param ctx - client root context。
 * @param runtime - 配置与文案。
 * @param deliver - 投递回调（由 notifications.ts 注入，负责开关/免打扰/tag）。
 */
export function applyRunNotifications(
  ctx: ClientContext,
  runtime: RunRuntime,
  deliver: (notice: RunNotice) => void,
): void {
  /** 第一份 ready 快照只建基线，不补历史通知。 */
  let baselined = false
  /** 最近一次观测到的每个 run 状态；run 从表里消失时清掉对应项。 */
  const seen = new Map<string, RunStatus>()

  /** 组装并投递一条运行终态通知。 */
  const emit = (feed: RunFeedLike, run: RunRowLike, status: RunStatus): void => {
    const runId = typeof run.id === 'string' ? run.id : ''
    const kind: RunNoticeKind = status === 'failed'
      ? 'scriptFailure'
      : status === 'stopped' ? 'scriptStopped' : 'scriptSuccess'
    const label = runLabelOf(run)
    const parts = [label]
    if (kind === 'scriptFailure') {
      const code = typeof run.exitCode === 'number' ? run.exitCode : '?'
      parts.push(runtime.t('bodyScriptExit', { code }))
    }
    // 隐私开关只约束「工作内容」（最后一行输出）；退出码不是内容，始终保留。
    if (kind === 'scriptFailure'
      && runtime.config().summary
      && typeof run.lastLine === 'string'
      && run.lastLine !== '') {
      parts.push(summaryOf(run.lastLine, 48))
    }
    deliver({
      kind,
      key: runTagKeyOf(run),
      title: runtime.t(TITLE_KEYS[kind]),
      body: summaryOf(parts.filter(part => part !== '').join(' · '), BODY_MAX),
      open: () => {
        try {
          if (!feed.revealRun(runId)) {
            // 成功运行只保留 60s，点击时可能已被回收；服务侧会回退到面板。
            console.warn(`[dsh-notify-plus] 运行 ${runId} 的日志已回收，已转到 Run scripts 面板`)
          }
        } catch {
          // 服务可能在通知点击前被卸载（run-scripts HMR/停用）。
        }
      },
    })
  }

  /** 读取一份快照并推进基线/终态判定。 */
  const handle = (feed: RunFeedLike, value: unknown): void => {
    if (value === null || typeof value !== 'object') return
    const snapshot = value as { ready?: unknown; runs?: unknown }
    if (snapshot.ready !== true) return
    const rows = Array.isArray(snapshot.runs) ? snapshot.runs : []
    const nextIds = new Set<string>()
    for (const row of rows) {
      if (row === null || typeof row !== 'object') continue
      const run = row as RunRowLike
      if (typeof run.id !== 'string' || run.id === '') continue
      if (!isRunStatus(run.status)) continue
      const status = run.status
      nextIds.add(run.id)
      const previous = seen.get(run.id)
      seen.set(run.id, status)
      if (!baselined) continue
      if (status === 'running' || previous === status) continue
      // 上次在跑，或两次轮询之间就结束了的快跑：都构成一次真正的终态变化。
      if (previous === undefined || previous === 'running') emit(feed, run, status)
    }
    baselined = true
    for (const id of [...seen.keys()]) {
      if (!nextIds.has(id)) seen.delete(id)
    }
  }

  try {
    // 可选依赖：服务出现时启动，消失时由 fiber 自动退订并等待再次出现。
    ctx.inject(['runScripts'], (scope) => {
      const feed = asRunFeed(scope.get('runScripts'))
      if (feed === undefined) return
      scope.effect(() => {
        let stopped = false
        const read = (): void => {
          if (stopped) return
          try {
            handle(feed, feed.getSnapshot())
          } catch {
            // 观察失败一律静默：通知是增益不是依赖。
          }
        }
        const off = feed.subscribeFeed(read)
        read()
        return () => {
          stopped = true
          off()
        }
      }, 'dsh-notify-plus: run scripts feed')
    })
  } catch {
    // ctx.inject 在当前上下文不可用时只关闭脚本通知，不影响会话通知。
  }
}
