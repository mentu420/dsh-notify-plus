# 桌面通知 Plus

需要审批 / 需要你回答 / 轮次完成 / 会话结束 / Agent 出错时弹系统原生通知，**点击通知直接回到对应会话**。

## 它做什么

- **六类事件分别开关**：审批、提问、轮次完成、会话结束、出错、子代理完成（默认关）。
- **只在看不见时打扰**：审批与提问是阻塞性的，始终送达；轮次完成只在运行时判定「后台跑完」、窗口不在前台、或主视图正看着别的会话时提醒。
- **按会话聚合**：同一会话的新通知替换上一张卡；并行会话各自独立。审批与提问带 `requireInteraction`，会留在通知中心等人处理，不会被随后的完成类通知顶掉。
- **点击回到会话**：聚焦窗口并通过官方 `uiWorkspace.openSession` 切到该会话。
- **免打扰时段**：可设起止时间（支持跨午夜）。时段内静音轮次完成 / 会话结束 / 子代理，审批、提问与出错不受影响。
- **正文隐私开关**：关闭后横幅只显示会话名，不把工作内容带进通知中心。
- **按事件分类的音效**：音色由插件用 Web Audio 合成（Web Notification 无法指定音色）。关闭音效时系统提示音一并关闭。

## 通道与依赖

通知由渲染进程的 Web Notification API 发出。桌面 App 里那就是系统原生通知，**发送方身份是 App 本身**，不需要 terminal-notifier / osascript / PowerShell 之类的外部程序，也不需要额外授权或签名。

运行时依赖为零：所有 `@deepseek-ai/*` 包都声明为 `peerDependencies`，由宿主的模块表提供；没有 preinstall / install / postinstall 生命周期脚本。

## 配置位置

插件启用后，开关在 **Plugins 面板 → 本插件 → 配置表单**（设置 namespace `dsh-notify-plus`）。拨动即写、即时生效，无需保存或重启。

## 限制

- **页面/窗口完全退出后收不到通知**：Web Notification 依赖页面存活；桌面 App 收进托盘仍能收。
- **多个客户端同时在线会各弹一次**：去重是客户端本地的，跨客户端没有仲裁。
- **Windows 上通知来源署名是宿主 App**（DeepSeek Harness），不是插件；在系统设置里关掉该来源会静默不弹。
- **macOS 专注模式/定时摘要**会把横幅收进摘要；一条都看不到时先看 系统设置 → 通知 → DeepSeek Harness。
- 若 profile 未装配会话状态表，插件退化为「只有设置卡、不发通知」，不会报错。
- 通知文案跟随界面语言：中文 / English。

## 许可与来源

MIT。功能与实现移植自 [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify)（MIT），
针对 DeepSeek Harness `0.3.0-rc.2` 适配，包名与配置命名空间独立。
