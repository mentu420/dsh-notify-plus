# dsh-notify-plus

DeepSeek Harness（DSH）的**桌面通知**插件：需要审批 / 需要你回答 / 轮次完成 / 会话结束 / Agent 出错，以及 `dsh-run-scripts` 的脚本运行成功 / 失败 / 停止时弹系统原生通知，**点击通知回到对应会话或该次运行的输出**。

- 包名：`dsh-notify-plus`（本地插件，未发布到 npm）
- 适配：DeepSeek Harness `^0.3.0-rc.2`，Node.js `^22.19.0 || >=24.0.0`
- 来源：功能与实现移植自 [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify)（MIT），针对 0.3.0-rc.2 重新适配，包名、entry id 与配置命名空间均为独立的一套，可与原插件并存安装。

通知由渲染进程的 Web Notification API 发出——在桌面 App 里那就是系统原生通知，**发送方身份是 App 本身**，不需要 terminal-notifier / osascript / PowerShell 之类的外部程序，也不需要额外授权或签名。

## 功能

- **九类事件分别开关**：审批（`approval`）/ 提问（`question`）/ 轮次完成（`turn`）/ 会话结束（`sessionDone`）/ 出错（`error`）/ 子代理完成（`subagent`，默认关），以及脚本成功（`scriptSuccess`）/ 脚本失败（`scriptFailure`）/ 脚本停止（`scriptStopped`，默认关）
- **点击回到会话或输出**：会话通知点击 → 聚焦窗口 + 在 App 内切到该会话（走官方 `uiWorkspace.openSession`，缺失时回落 `sessions.open`）；脚本通知点击 → 打开 `dsh-run-scripts` 中该次运行的输出日志，运行已回收时回到 Run scripts 面板。
- **按会话/脚本聚合**：同一会话的新通知替换上一张卡，并行会话各自独立；审批/提问带 `requireInteraction`，不会被随后的完成类通知顶掉。脚本失败按「仓库 + 包 + 脚本」各留一张卡；成功/停止只保留最新一条。
- **只在看不见时打扰**：运行时判定「后台会话跑完」、窗口不在前台、或主视图不是该会话时才提醒；审批与提问是阻塞性的，**始终送达**。
- **免打扰时段**：可设起止时间（支持跨午夜）；时段内静音轮次完成 / 会话结束 / 子代理 / 脚本成功 / 脚本停止，审批、提问、出错与脚本失败不受影响。
- **隐私开关**：关掉「正文显示详情」后，横幅只显示会话名或脚本身份；脚本失败仍保留退出码，但不带最后一行输出。
- **按事件分类的音效**：音色由插件用 Web Audio 合成；关闭时系统提示音也一并关掉。
- **通知文案跟随界面语言**：中文 / English。

## 安装

本地目录安装（推荐，当前只在本地开发）：

```bash
# 方式一：Plugins 面板 → Add plugin → 选择本目录
# 方式二：dsh plugin --profile <profile> add <本目录绝对路径>
```

启用后开关在 **Plugins 面板 → 本插件 → 配置表单**（entry id / 设置 namespace `dsh-notify-plus`）。
**拨动即写、即时生效**，无需保存或重启。

> 安装或升级插件后需重启宿主生效（本地目录安装为 link，改动 `lib/` 后在 Plugins 面板重新启用该行即可重组生效）。

## 已知限制

- **页面/窗口完全退出后收不到通知**：Web Notification 依赖页面存活；桌面 App 收进托盘仍能收。
- **窗口最小化/被完全遮挡时通知可能延迟**：脚本结果的观测依赖渲染进程轮询，系统会节流后台定时器，通常延迟不超过约 1 分钟。
- **脚本通知需要同时启用 `dsh-run-scripts`**：插件缺席或停用时只在设置卡里保留开关，不报错、不影响其它通知。
- **多个客户端同时在线会各弹一次**（桌面窗口 + 浏览器标签页）：去重是客户端本地的。
- **Windows 上通知来源署名是宿主 App**（DeepSeek Harness），不是插件。
- **macOS 专注模式 / 定时摘要**会把横幅收进摘要；一条都看不到时先检查 系统设置 → 通知 → DeepSeek Harness。
- 若 profile 未装配会话状态表（自定义组合），插件退化为「只有设置卡、不发通知」，不会报错。
- 导航入口缺失时点击通知只聚焦、不跳转，并在控制台留一条 `[dsh-notify-plus]` 提示。

## 权限

**权限等级：`low`**——插件不落盘、不 spawn 子进程、不发起外部网络请求、不读用户文件与会话内容。
client 半区只读官方事件与状态（`ctx.uiSession.sessionStatus`、`api-session/error`、`ctx.sessions.list`），
以及 `dsh-run-scripts` 提供的**只读** `runScripts` client 服务（运行表快照与「打开某次运行日志」）；
host 半区只持有一份 volatile 配置 schema，没有任何副作用。

## 开发

```bash
npm install
npm run typecheck   # 双 program（host + client），纯检查不产出
npm run build       # tsc host + tsc client 声明 + tsdown client bundle
npm test            # node --test test/*.test.mjs
```

源码结构：

- host：`src/index.ts`（volatile Config schema + 空 apply）、`src/notify-policy.ts`（纯策略：截断、去重键、本地化取词、时钟解析、免打扰判定、tag 策略）
- client：`notifications.ts`（事件订阅与投递控制器）、`navigation.ts`（会话导航缝）、`config.ts`（配置快照与写路径）、`settings-card.tsx`（设置表单）、`sound.ts`（合成音）、`locales.ts`（文案）、`deep-link.ts`（URL 深链）

测试三层：`notify-policy.test.mjs`（纯函数）、`config-parity.test.mjs` / `artifact-parity.test.mjs`（契约漂移守卫）、`client-notifications.test.mjs`（行为测试：在 Node 里加载真实的 `lib/client.js` 产物，配假 `Notification` / 假 `ctx`，断言什么事件在什么配置下真的弹了什么）。

## License

MIT。见 [LICENSE](LICENSE) 与上游仓库 [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify)。
