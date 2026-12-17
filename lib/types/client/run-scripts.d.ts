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
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { NotifyConfig } from './config.ts';
import type { LocaleT } from './locale.ts';
/** 运行脚本通知的三类 kind。 */
export type RunNoticeKind = 'scriptSuccess' | 'scriptFailure' | 'scriptStopped';
/** 交给通知控制器投递的一条运行通知。 */
export interface RunNotice {
    kind: RunNoticeKind;
    /** 系统聚合键。 */
    key: string;
    title: string;
    body: string;
    /** 点击动作：打开该次运行的日志。 */
    open: () => void;
}
/** run-scripts 服务的最小结构面（不 import 它的包）。 */
interface RunFeedLike {
    readonly version: 1;
    getSnapshot(): unknown;
    subscribeFeed(listener: () => void): () => void;
    revealRun(runId: string): boolean;
}
/** 本模块需要的配置与文案读取面。 */
export interface RunRuntime {
    config: () => NotifyConfig;
    t: LocaleT;
}
/**
 * 校验并收窄 run-scripts 提供的服务。
 *
 * 名字可能被另一个插件占用，或未来版本换了形状；任何不符都只应退化为
 * 「没有脚本通知」，绝不能抛到通知控制器。
 * @param value - `scope.get('runScripts')` 的结果。
 * @returns 可用的服务面，或 undefined。
 */
export declare function asRunFeed(value: unknown): RunFeedLike | undefined;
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
export declare function applyRunNotifications(ctx: ClientContext, runtime: RunRuntime, deliver: (notice: RunNotice) => void): void;
export {};
//# sourceMappingURL=run-scripts.d.ts.map