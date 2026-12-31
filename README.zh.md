---
description: "DeepSeek Harness 的桌面通知：审批、提问、轮次完成、会话结束、出错，以及 dsh-run-scripts 脚本运行成功/失败/停止时弹系统原生通知，点击回到对应会话或该次运行的输出。"
kind: "package-bundle"
---

# dsh-notify-plus

[English](README.md) | 中文

<a href="https://github.com/mentu420/dsh-notify-plus/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mentu420/dsh-notify-plus/actions/workflows/ci.yml/badge.svg" /></a>
<a href="https://github.com/mentu420/dsh-notify-plus/releases"><img alt="Release" src="https://img.shields.io/github/v/release/mentu420/dsh-notify-plus" /></a>
<a href="https://www.npmjs.com/package/dsh-notify-plus-mentu420"><img alt="npm" src="https://img.shields.io/npm/v/dsh-notify-plus-mentu420" /></a>
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg" /></a>
<img alt="DSH: 0.4" src="https://img.shields.io/badge/DSH-0.4-4d6bfe" />

## Summary

DeepSeek Harness（DSH）的桌面通知插件：在需要审批、需要你回答、轮次完成、会话结束、Agent 出错，以及 `dsh-run-scripts` 的脚本运行成功 / 失败 / 停止时弹系统原生通知，点击通知回到对应会话或该次运行的输出。通知由渲染进程的 Web Notification API 发出——在桌面 App 里那就是系统原生通知，发送方身份是 App 本身，不需要 terminal-notifier / osascript / PowerShell 之类的外部程序，也不需要额外授权或签名。

功能与实现移植自上游 [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify)（MIT），针对 DeepSeek Harness `0.4.0-rc.1` 重新适配；npm 包名、entry id 与配置命名空间均为独立的一套，可与原插件并存安装。本仓库在 npm 上的包名是 **`dsh-notify-plus-mentu420`**（`dsh-notify-plus` 在 npm 上属于另一个插件），GitHub 仓库名、entry id 与配置命名空间仍保持 `dsh-notify-plus`。

## 目录

- [使用这个插件](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用这个插件

在 Web 或 Desktop 的 **插件** 页启用 **桌面通知 Plus**。插件在 `plugins.bundle.config` 注册一张设置卡片，并订阅 DSH 的会话状态与事件；Host 半区只持有 volatile 配置 schema，通知的订阅与投递全部在浏览器半区完成。

### 安装

从 npm 安装：

```sh
dsh plugin --profile <profile> add dsh-notify-plus-mentu420
```

pnpm 的 24 小时新版本窗口可能跳过刚发布的版本；需要立即安装或可复现安装时写明确版本：

```sh
dsh plugin --profile <profile> add dsh-notify-plus-mentu420@0.3.2
```

发布流程也会把预构建 tarball 附在 GitHub Release 上，作为不依赖 registry 的备选：

```sh
dsh plugin --profile <profile> add https://github.com/mentu420/dsh-notify-plus/releases/latest/download/dsh-notify-plus-mentu420.tgz
```

如果通过 npx 启动 harness，在同一条命令前加 `npx @deepseek-ai/dsh`。Desktop 可以在 **插件** → **添加插件** 里选择本目录，或完全退出应用后用 `--profile desktop` 运行 CLI。

本地开发时也可以用 **插件** → **添加插件** → 选择本目录安装。安装或升级后刷新窗口（`Cmd/Ctrl+R`）让 client bundle 加载；本地 link 改动 `lib/` 后在 **插件** 面板重新启用该行即可重组生效。

### 兼容性

- [DeepSeek (DSH)](https://github.com/deepseek-ai/deepseek-harness) `^0.4.0-rc.1`
- Node.js `^22.19.0 || >=24.0.0`
- 可选联动：`dsh-run-scripts` 提供只读 `runScripts` client 服务（version 1）；缺席或停用时脚本通知自动降级，会话通知与设置卡片不受影响
- 运行时依赖为零：`@deepseek-ai/*` 与 React 都声明为 `peerDependencies`，由宿主的模块表提供，没有 install / postinstall 生命周期脚本

### 配置

开关在 **插件** → **本插件** → **配置**（entry id / 设置 namespace `dsh-notify-plus`）。**拨动即写、即时生效**，无需保存或重启。

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 通知总开关；关闭后保留各分项的值。 |
| `approval` | `true` | 需要审批时提醒。 |
| `question` | `true` | 需要你回答时提醒。 |
| `turn` | `true` | 轮次完成时提醒。 |
| `sessionDone` | `true` | 会话结束时提醒。 |
| `error` | `true` | Agent 出错时提醒。 |
| `subagent` | `false` | 子代理完成时提醒。 |
| `scriptSuccess` | `true` | `dsh-run-scripts` 脚本运行成功时提醒。 |
| `scriptFailure` | `true` | `dsh-run-scripts` 脚本运行失败时提醒。 |
| `scriptStopped` | `false` | `dsh-run-scripts` 脚本被停止时提醒。 |
| `mail` | `true` | 允许其他本地插件通过 `notifyPlus` client 服务发提醒（含重要邮件）；仍受总开关、免打扰和声音设置约束。 |
| `sound` | `true` | 按事件播放 Web Audio 合成音效；关闭时系统提示音也一并关闭。 |
| `summary` | `true` | 正文显示详情；关闭后横幅只显示会话名或脚本身份，脚本失败仍保留退出码，但不带最后一行输出。 |
| `quietHours` | `false` | 启用免打扰时段。 |
| `quietStart` | `22:00` | 免打扰开始时间（`HH:mm`）。 |
| `quietEnd` | `08:00` | 免打扰结束时间（`HH:mm`，支持跨午夜）。 |

要手动设置，可在 profile 的 `cordis.patch.yml` 中给本插件的行添加 `config`：

```yaml
- id: dsh-notify-plus
  config:
    quietHours: true
    quietStart: '23:00'
    quietEnd: '08:30'
```

### 用法

1. 启用插件后，默认打开审批、提问、轮次完成、会话结束、出错以及脚本成功 / 失败通知；子代理完成和脚本停止默认关闭，可在配置里单独打开。
2. 审批与提问是阻塞性的，**始终送达**，并带 `requireInteraction` 留在通知中心，不会被随后的完成类通知顶掉。外部插件提醒（`mail`）默认阻塞，传 `priority: 'info'` 时改为自动消失的普通通知。
3. 轮次完成只在运行时判定「后台会话跑完」、窗口不在前台，或主视图不是该会话时提醒。
4. 点击会话通知会聚焦窗口并切到该会话（优先走官方 `uiWorkspace.openSession`，缺失时回落 `sessions.open`）。点击脚本通知会打开 `dsh-run-scripts` 中该次运行的输出日志；运行已回收时回到 Run scripts 面板。
5. 免打扰时段内静音轮次完成、会话结束、子代理完成、脚本成功与脚本停止；审批、提问、出错与脚本失败不受影响。
6. URL 中的 `#session=<id>` 或 `?session=<id>` 也会在页面加载或 `hashchange` 时直达对应会话。

### 通知规则

- **十类事件分别开关**：审批（`approval`）/ 提问（`question`）/ 轮次完成（`turn`）/ 会话结束（`sessionDone`）/ 出错（`error`）/ 子代理完成（`subagent`）/ 脚本成功（`scriptSuccess`）/ 脚本失败（`scriptFailure`）/ 脚本停止（`scriptStopped`），以及 `mail`（其他本地插件通过 `notifyPlus` 提交的提醒）。
- **按会话 / 脚本聚合**：同一会话的新通知替换上一张卡，并行会话各自独立；审批 / 提问带 `requireInteraction`，不会被完成类通知顶掉。脚本失败按「仓库 + 包 + 脚本」各留一张卡；成功 / 停止只保留最新一条。
- **只在看不见时打扰**：后台完成的轮次、窗口不在前台，或主视图不是该会话时才提醒；审批与提问始终送达。
- **隐私开关**：关掉 `summary`（正文显示详情）后，横幅只显示会话名或脚本身份；脚本失败仍保留退出码，但不带最后一行输出。
- **按事件分类的音效**：音色由插件用 Web Audio 合成；关闭时系统提示音也一并关掉。
- **通知文案跟随界面语言**：中文 / English。

### NotifyPlus client 服务

client 半区提供一个本地 Cordis 服务 `notifyPlus`（`version: 1`），供其他本地 client 插件借用本插件的开关、聚合与通知通道发提醒：

```ts
const service = ctx.get('notifyPlus') as {
  version: 1
  notify(input: {
    source: string        // ^[a-z0-9-]{1,32}$
    key: string           // <= 180 字符；同一来源内标识这条提醒
    title: string         // <= 120 字符，必填
    body: string          // <= 240 字符
    priority?: 'info' | 'blocking' // 默认 'blocking'；'info' 为自动消失的普通通知
    onOpen?: () => void
  }): { shown: boolean; reason?: string }
}
```

`notify()` 在通知构造后返回 `{ shown: true }`；失败时返回 `{ shown: false, reason }`：`bad-request`（source/key/title 不合法）、`suppressed`（总开关关闭、`mail` 关闭、处于免打扰时段或未授予通知权限）或 `error`（意外异常）。送达的提醒按 `ext:<source>:<key>` 聚合，开启声音时播放 `mail` 音色，点击时调用 `onOpen`，回调抛错不会阻断通知关闭。阻塞提醒带 `requireInteraction`，`priority: 'info'` 的提醒自动消失。其他插件按可选服务读取它；通知控制器装配失败时 `notifyPlus` 缺席即可。

### 权限

**权限等级：`low`**——插件不落盘、不 spawn 子进程、不发起外部网络请求、不读用户文件与会话正文。client 半区只读官方事件与状态（`ctx.uiSession.sessionStatus`、`api-session/error`、`ctx.sessions.list`），以及 `dsh-run-scripts` 提供的**只读** `runScripts` client 服务（运行表快照与「打开某次运行日志」）；host 半区只持有一份 volatile 配置 schema，没有任何副作用。

### 失败与恢复

- `dsh-run-scripts` 缺席、停用或 `runScripts` 服务版本不符时，只在设置卡里保留脚本开关，不报错、不影响其它通知。
- 若 profile 未装配会话状态表（自定义组合），插件退化为「只有设置卡、不发通知」，不会报错。
- 导航入口缺失时点击通知只聚焦、不跳转，并在控制台留一条 `[dsh-notify-plus]` 提示；deep-link 打开失败时保留 URL，刷新可重试。
- 多个客户端同时在线时会各弹一次：去重是客户端本地的，跨客户端没有仲裁。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 —— 点击展开</summary>

### 设计概念

- **Host 只管配置。** Host 入口只导出 volatile `Config` schema 和一个空的 `apply`，供官方 profile-backed 配置表单读写；不参与通知投递，也没有 host 侧副作用。
- **通知全在浏览器半区。** 通道是渲染进程的 Web Notification API；在桌面 App 里发送方就是 App 本身，因此免授权、免外部二进制、免签名。
- **读取而非侵入。** 会话事件来自官方服务；脚本通知只消费 `dsh-run-scripts` 暴露的只读 `runScripts` client 服务（`version: 1`），不 import 对方的包，也不读取对方的 DOM 或内部 store。
- **策略与投递分离。** `src/notify-policy.ts` 是零 I/O、零平台依赖的纯函数：正文截断、聚合键、本地化取词、时钟解析、免打扰判定与 tag 策略；`src/client/notifications.ts` 负责订阅与投递。
- **配置热更新。** 所有字段都是 volatile；设置卡改动后同步本地快照并写回 Host Config，无需重新挂载插件。

### 源码地图

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | Host 入口：volatile `Config` schema 与空 `apply` |
| [`src/notify-policy.ts`](src/notify-policy.ts) | 纯策略：截断、去重键、本地化取词、时钟解析、免打扰判定、tag 策略 |
| [`src/client/index.ts`](src/client/index.ts) | 浏览器入口：配置绑定、locale、样式、通知控制器、设置卡片与 deep-link 装配 |
| [`src/client/notifications.ts`](src/client/notifications.ts) | 事件订阅与投递控制器：Web Notification、聚合、轮询与点击处理 |
| [`src/client/run-scripts.ts`](src/client/run-scripts.ts) | `dsh-run-scripts` 运行通知桥：校验并订阅只读 `runScripts` 服务 |
| [`src/client/config.ts`](src/client/config.ts) | 配置快照与写路径 |
| [`src/client/settings-card.tsx`](src/client/settings-card.tsx) | 插件配置表单（事件开关、通用、免打扰、权限） |
| [`src/client/navigation.ts`](src/client/navigation.ts) | 会话导航缝：`uiWorkspace.openSession` 优先，回落 `sessions.open` |
| [`src/client/sound.ts`](src/client/sound.ts) | Web Audio 合成音与用户手势预热 |
| [`src/client/locales.ts`](src/client/locales.ts) | 中文 / English 双语文案 |
| [`src/client/deep-link.ts`](src/client/deep-link.ts) | `#session=` / `?session=` 会话深链 |
| [`src/client/styles.ts`](src/client/styles.ts) | 设置卡片样式 |
| [`cordis.patch.yml`](cordis.patch.yml) | 把本包挂载到 DSH profile 的插件清单补丁 |

### 通知流程

1. Host 加载时校验 volatile 配置；client 启动后通过 `configForms` 绑定 snapshot，注册 locale、设置卡与 URL deep-link。
2. 通知控制器订阅官方会话事件（轮次、会话结束、审批 / 提问、出错、子代理），并可选订阅 `runScripts` 运行表；运行表支持在窗口隐藏时继续轮询，让后台完成的脚本仍能送达通知。
3. 事件进入纯策略层判断：是否启用、是否处于免打扰时段、是否在「看不见」状态、正文是否脱敏、聚合键与 tag 如何生成。
4. 通过 Web Notification API 发出通知；点击会话通知走 `openSession` 聚焦并切会话，点击脚本通知调用 `revealRun` 打开对应日志，运行已回收时回到 Run scripts 面板。

</details>

-----

<a id="further-exploration"></a>
## 进一步阅读

- [功能预览](docs/DETAIL.zh.md) —— 插件页展示的单图说明文档。
- [变更记录](CHANGELOG.md) —— 每个版本改了什么。
- [上游仓库 bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify) —— 原版功能与实现（MIT）。
- [DeepSeek Harness 插件市场文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md) —— bundle 如何被发现与挂载。
- [DSH 插件管理器文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/plugin-manager/README.md) —— 安装、更新与卸载规则。

-----

<a id="model-experience"></a>
## 模型体验

### 模型看到什么

没有。本插件不注册模型工具、不向会话注入指令或上下文，也不写入模型读取的 host row；通知订阅、设置卡片和 deep-link 都只运行在浏览器半区。

### Token 影响

零。包内没有工具声明，通知逻辑的请求不会进入 Session。

### KV Cache 影响

无。不会向请求追加任何内容，启用前后可复用的请求前缀一致。

## 已知限制与暂缓事项

<a id="known-limitations-and-deferred-work"></a>

- **页面 / 窗口完全退出后收不到通知** —— Web Notification 依赖页面存活；桌面 App 收进托盘仍能收。
- **窗口最小化 / 被完全遮挡时脚本通知可能延迟** —— 脚本结果的观测依赖渲染进程轮询，系统会节流后台定时器，通常延迟不超过约 1 分钟。
- **脚本通知需要同时启用 `dsh-run-scripts`** —— 插件缺席或停用时只保留设置开关，不报错、不影响其它通知。
- **多个客户端同时在线会各弹一次** —— 桌面窗口与浏览器标签页各自独立，去重是客户端本地的。
- **Windows 上通知来源署名是宿主 App**（DeepSeek Harness），不是插件。
- **macOS 专注模式 / 定时摘要**会把横幅收进摘要；一条都看不到时先检查 系统设置 → 通知 → DeepSeek Harness。
- **自定义组合可能没有会话状态表** —— profile 未装配 `uiSession.sessionStatus` 时，插件退化为「只有设置卡、不发通知」，不报错。
- **导航入口缺失时只聚焦不跳转** —— 并在控制台留一条 `[dsh-notify-plus]` 提示。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文 —— 点击展开</summary>

本开发备注是维护者的工作上下文。已发布的行为与限制以上文章节和源码为准。

```sh
npm install
npm run typecheck   # 双 program（host + client），纯检查不产出
npm run build       # tsc host + tsc client 声明 + tsdown client bundle
npm test            # node --test test/*.test.mjs
npm run verify      # typecheck + test + build + verify-package.mjs
```

`lib/` 是构建产物：`lib/index.js` 与 `lib/types/` 由 tsc 产出，`lib/client.js` 由 tsdown 产出。**不要手改 `lib/`**；行为测试加载的是真实的 `lib/client.js` 产物，改完 `src/` 必须重跑 `npm run build`。

测试覆盖：`notify-policy.test.mjs`（纯函数）、`config-parity.test.mjs` / `artifact-parity.test.mjs` / `deps-double-listing.test.mjs`（契约漂移守卫）、`client-notifications.test.mjs` / `run-scripts-notifications.test.mjs` / `settings-card-switch.test.mjs`（在 Node 里加载 `lib/client.js`，配假 `Notification` / 假 `ctx` 断言真实投递行为）、`sound.test.mjs` 与 `deep-link.test.mjs`。

插件名、entry id、配置 namespace 与 locale namespace 的一致性由测试钉住；改名前需同步修改 `package.json`、`cordis.patch.yml`、`src/client/config.ts` 与相关测试。本仓库独立维护，不再跟随上游。

</details>

## 参与贡献

欢迎在本仓库 [mentu420/dsh-notify-plus](https://github.com/mentu420/dsh-notify-plus/issues) 提交问题与建议。发送 PR 前请运行 `npm run typecheck && npm test`，并说明是否已重新构建 `lib/`。

## License

MIT。原版版权归 [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify)（Copyright (c) 2026 bitterSmilezzz）所有；本仓库是针对 DeepSeek Harness 0.4 的移植与扩展（Modifications copyright (c) 2026 mentu420）。完整许可见 [LICENSE](LICENSE)。
