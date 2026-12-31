# 更新日志

本文件记录 `dsh-notify-plus` 面向使用者的对外变更。格式参考
[Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循
[语义化版本](https://semver.org/lang/zh-CN/)。

## [0.3.2] - 2026-12-31

### 变更

- npm 包名改为 `dsh-notify-plus-mentu420`：`dsh-notify-plus` 在 npm 已被另一位作者的插件占用；GitHub 仓库名、entry id 与配置命名空间仍为 `dsh-notify-plus`，功能与配置项不变。
- `package.json`、`cordis.patch.yml` 的模块名、浏览器 bundle 的 loader id 与 `plugins.bundle.config` 的 package key 同步改为新 npm 包名；安装/升级/README/发布工作流同步更新。

## [0.3.1] - 2026-12-31

### 变更

- 首次发布到 npm：补齐 `publishConfig`、仓库信息、`dsh.manifestVersion`、CI/Release 工作流与发布前校验脚本。
- 新增英文 `README.md` 与中文 `README.zh.md`（按 `dsh-run-scripts` 格式对齐），补本地化详情页与特性预览图。
- 新增 `mail` 开关与 `notifyPlus` client 服务（`version: 1`）：其他本地插件可通过 `notifyPlus.notify({ source, key, title, body, priority, onOpen })` 借用本插件的开关、聚合与通知通道发提醒（含重要邮件）；默认阻塞，`priority: 'info'` 为自动消失的普通通知；受总开关、`mail` 开关、免打扰与通知权限约束。点击回调异常不会阻断通知关闭，外部调用会触发过期通知引用清理。

## [0.3.0] - 2026-12-28

### 变更

- 适配 DeepSeek Harness `0.4.0-rc.1`：`engines.dsh` 与 peer/dev 依赖提升到
  `0.4.0-rc.1`（Cordis `4.3.0`）；会话状态表改从关联服务键
  `uiSession:sessionStatus` 读取。DSH 0.3 及更早版本不再支持。
- 仓库改为独立维护，不再跟随上游。

## [0.2.0] - 2026-12-17

### 新增

- **脚本运行通知**：接入 `dsh-run-scripts` 提供的只读 client 服务 `runScripts`
  （version 1），对脚本运行成功、失败、停止分别提醒。失败正文带退出码，打开
  「正文显示详情」时再带最后一行输出；点击通知打开该次运行的输出日志，运行已
  回收时回到 Run scripts 面板。
- 三个新开关：`scriptSuccess`（默认开）、`scriptFailure`（默认开）、
  `scriptStopped`（默认关）。脚本失败与「出错」同级，不受免打扰时段限制。
- 运行表订阅只在 `dsh-run-scripts` 存在时安装；它缺席、停用或版本不符时脚本
  通知自动降级，会话通知与设置卡不受影响。

### 变更

- 通知聚合键从「会话 id」泛化为 `key`：会话通知行为不变，运行通知按脚本身份
  聚合（失败各留一张卡，成功/停止只留最新一条）。
- `dsh-run-scripts` 的 client 在存在外部订阅者时，窗口隐藏也保持轮询，让后台
  完成的运行仍能送达通知。

## [0.1.0] - 2026-12-16

首个版本。移植自 [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify) `0.4.5`（MIT），
功能对齐，针对 DeepSeek Harness `0.3.0-rc.2` 适配。

### 变更

- 包名改为 `dsh-notify-plus`，cordis entry id 与配置 namespace 同步改为 `dsh-notify-plus`，
  locale namespace 改为 `notify-plus`，通知 tag / 自定义事件 / CSS dataset 前缀全部独立，
  可与原插件、`dsh-notify-me` 并存安装互不干扰。
- `engines.dsh` 由 `^0.2.1-rc.2` 提升为 `^0.3.0-rc.2`（原范围会拒绝 0.3 的宿主）。
- 官方依赖与开发依赖提升到 `0.3.0-rc.2`；React 类型改用 19。
- locale namespace 的声明合并目标从 `@deepseek-ai/dsh-client-ui-slots` 改为
  `@deepseek-ai/dsh-client-ui-slots/client`（0.3 的类型入口）。
- 补齐插件管理器的展示元数据：`locale/zh.json`、`locale/en.json`、
  `docs/DETAIL.md` 与 `icon.svg`，并在 `package.json` 的 `exports` / `files` 中导出。

### 内容

- 六类事件开关：审批、提问、轮次完成、会话结束、出错、子代理完成（默认关）。
- 点击通知回到对应会话（`uiWorkspace.openSession`，回落旧版 `sessions.open`）。
- 按会话聚合，阻塞卡（审批/提问）与信息卡分表持有、互不顶替。
- 免打扰时段（支持跨午夜）、正文隐私开关、按事件分类的 Web Audio 合成音效。
- 中文 / English 双语文案，跟随界面语言。
