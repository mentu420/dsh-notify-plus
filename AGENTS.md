# AGENTS.md — dsh-notify-plus

本仓库是 DeepSeek Harness（DSH）的本地插件包：桌面通知（host 半区只持配置 schema，
通知全部在 client 半区走 Web Notification）。

## 事实

- 适配版本：DSH `0.4.0-rc.1`（`package.json` 的 `engines.dsh` 是安装门禁，改版本先改它）。
- npm 包名：`dsh-notify-plus-mentu420`；GitHub 仓库 / entry id / 配置 namespace：`dsh-notify-plus`；locale namespace：`notify-plus`。
  这四处字符串的一致性由 `test/config-parity.test.mjs` 钉住，改名要一起改。
- `lib/` 是构建产物（`lib/index.js` 由 tsc 产出，`lib/client.js` 由 tsdown 产出且
  banner 里写死了模块 id）。**不要手改 `lib/`**，改 `src/` 后重新 `npm run build`。
- 本仓库独立维护，不再跟随上游（历史来源与 MIT 许可说明见 README/LICENSE）。

## 命令

```bash
npm install
npm run typecheck   # host + client 双 program，纯检查
npm run build       # tsc host + tsc client 声明 + tsdown
npm test            # node --test test/*.test.mjs
```

## 纪律

- 改完 `src/` 必须重跑 `npm run build`：行为测试加载的是 `lib/client.js` 产物，不是源码。
- 不直接改 profile 的 `package.json` / `cordis.patch.yml`；安装、启用、停用走 Plugin Manager
  或 `plugin_manager` 工具。
- 通知回调里的异常必须就地吞掉：它们挂在官方事件总线上，冒泡会污染主视图。
- `src/notify-policy.ts` 必须是零 I/O、零平台依赖的纯函数（host/client 共享，纯 Node 可测）。
- **0.4 的会话状态表是关联服务**：`sessionStatus` 由独立包
  `dsh-client-ui-session-status` 提供，服务键名是 `uiSession:sessionStatus`（属性访问
  仍是 `ctx.uiSession.sessionStatus`）。没在 `inject` 里声明它时，读
  `ctx.get('uiSession').sessionStatus` 会被 cordis 服务代理抛
  `cannot get property "uiSession.sessionStatus" without inject`（发生在 apply 阶段，
  整个 client 半区判为启动失败）。正解是用冒号全名 `ctx.get('uiSession:sessionStatus')`，
  测试里 `makeClientContext()` 的假 uiSession 会故意抛这句错来钉住它。
- 不提交密钥；本包不需要任何凭据。
