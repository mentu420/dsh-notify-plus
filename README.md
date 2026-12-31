---
description: "Desktop notifications for DeepSeek Harness: approvals, questions, turn and session completion, errors, and dsh-run-scripts success/failure/stop, with click-to-open navigation."
kind: "package-bundle"
---

# dsh-notify-plus

English | [中文](README.zh.md)

<a href="https://github.com/mentu420/dsh-notify-plus/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mentu420/dsh-notify-plus/actions/workflows/ci.yml/badge.svg" /></a>
<a href="https://github.com/mentu420/dsh-notify-plus/releases"><img alt="Release" src="https://img.shields.io/github/v/release/mentu420/dsh-notify-plus" /></a>
<a href="https://www.npmjs.com/package/dsh-notify-plus-mentu420"><img alt="npm" src="https://img.shields.io/npm/v/dsh-notify-plus-mentu420" /></a>
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg" /></a>
<img alt="DSH: 0.4" src="https://img.shields.io/badge/DSH-0.4-4d6bfe" />

## Summary

Desktop notifications for DeepSeek Harness (DSH): system notifications when approval or an answer is needed, a turn or session completes, the agent errors, and when a `dsh-run-scripts` run succeeds, fails, or stops. Clicking a notification returns to that session or that run's output. Notifications are sent through the renderer's Web Notification API — inside the desktop app the sender is the app itself, so no terminal-notifier / osascript / PowerShell helper, extra permission, or signing is required.

Ported from [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify) (MIT) and adapted for DSH `^0.4.0-rc.1`. The npm package name, entry id, and configuration namespace are independent, so it can coexist with the original plugin. This repository is published on npm as **`dsh-notify-plus-mentu420`**; the npm name `dsh-notify-plus` belongs to an unrelated plugin, while the GitHub repository, entry id and settings namespace keep `dsh-notify-plus`.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)
- [Contributing](#contributing)
- [License](#license)

-----

<a id="use-this-package"></a>
## Use this package

Enable **Desktop notifications Plus** in the Web or Desktop **Plugins** page. The plugin registers a settings card in `plugins.bundle.config` and subscribes to DSH session status and events; the Host half only holds a volatile configuration schema, while subscription and delivery live entirely in the browser half.

### Installing the Bundle

Install from npm:

```sh
dsh plugin --profile <profile> add dsh-notify-plus-mentu420
```

pnpm's fresh-release window can skip a version published within the last 24 hours; name the exact version to install it right away or to pin a reproducible install:

```sh
dsh plugin --profile <profile> add dsh-notify-plus-mentu420@0.3.2
```

The release workflow also attaches prebuilt tarballs (`dsh-notify-plus-mentu420-<version>.tgz` and the version-free `dsh-notify-plus-mentu420.tgz`) to each GitHub release as a fallback that needs no registry:

```sh
dsh plugin --profile <profile> add https://github.com/mentu420/dsh-notify-plus/releases/latest/download/dsh-notify-plus-mentu420.tgz
```

If the harness starts through npx, prefix the command with `npx @deepseek-ai/dsh`. Desktop manages its own profile: add the plugin from **Plugins** → **Add plugin**, or quit the app and run the CLI with `--profile desktop`.

For local development, install the directory from **Plugins** → **Add plugin** or with `dsh plugin --profile <profile> add /path/to/dsh-notify-plus`. After installing or upgrading, reload the window (`Cmd/Ctrl+R`) so the client bundle loads; for a linked local checkout, re-enable the row in **Plugins** after rebuilding `lib/`.

### Upgrade and removal

Upgrade with `dsh plugin --profile <profile> add dsh-notify-plus-mentu420@<version>` (or the Plugin Manager's update action), replace a tarball install with the next release URL, and remove with `dsh plugin --profile <profile> remove dsh-notify-plus-mentu420`. Switching the plugin off in **Plugins** only deselects its row; the package stays installed.

### Compatibility

- [DeepSeek (DSH)](https://github.com/deepseek-ai/deepseek-harness) `^0.4.0-rc.1`
- Node.js `^22.19.0 || >=24.0.0`
- Optional companion: `dsh-run-scripts` exposes a read-only `runScripts` client service (version 1); when it is absent or disabled, script notifications degrade silently while session notifications and the settings card keep working
- Zero runtime dependencies: `@deepseek-ai/*` and React are peer dependencies supplied by the host module table, and the package has no install / postinstall lifecycle scripts

### Configuration

Settings live under **Plugins** → this plugin → **Configuration** (entry id / settings namespace `dsh-notify-plus`). Changes are written as you toggle them and take effect immediately, with no save or restart.

| Key | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Master notification switch; turning it off keeps the per-kind values. |
| `approval` | `true` | Notify when an approval is needed. |
| `question` | `true` | Notify when the user's answer is needed. |
| `turn` | `true` | Notify when a turn completes. |
| `sessionDone` | `true` | Notify when a session ends. |
| `error` | `true` | Notify when the agent errors. |
| `subagent` | `false` | Notify when a subagent completes. |
| `scriptSuccess` | `true` | Notify when a `dsh-run-scripts` run succeeds. |
| `scriptFailure` | `true` | Notify when a `dsh-run-scripts` run fails. |
| `scriptStopped` | `false` | Notify when a `dsh-run-scripts` run is stopped. |
| `mail` | `true` | Allow other local plugins to send reminders through the `notifyPlus` client service (including important mail); the master switch, quiet hours, and sound settings still apply. |
| `sound` | `true` | Play a Web Audio synthesized tone per event kind; turning it off also silences the system sound. |
| `summary` | `true` | Show details in the notification body; when off, banners carry only the session or script identity (a failed script still shows its exit code, but not the last output line). |
| `quietHours` | `false` | Enable quiet hours. |
| `quietStart` | `22:00` | Quiet-hours start (`HH:mm`). |
| `quietEnd` | `08:00` | Quiet-hours end (`HH:mm`, crossing midnight is supported). |

To configure by hand, add `config` to this plugin's row in the profile's `cordis.patch.yml`:

```yaml
- id: dsh-notify-plus
  config:
    quietHours: true
    quietStart: '23:00'
    quietEnd: '08:30'
```

### Usage

1. Once enabled, approval, question, turn completion, session end, error, and script success/failure notifications are on by default; subagent completion and stopped scripts are off by default and can be enabled individually.
2. Approval and question notifications are blocking: they are always delivered, carry `requireInteraction`, stay in the notification center, and are not replaced by later completion notifications. External-plugin (`mail`) reminders are blocking by default and can request an auto-dismissing notification with `priority: 'info'`.
3. A turn-completion notification is sent only when the runtime reports the session finished in the background, the window is not in the foreground, or the main view is showing a different session.
4. Clicking a session notification focuses the window and switches to that session (preferring `uiWorkspace.openSession`, falling back to `sessions.open` when missing). Clicking a script notification opens that run's output log in `dsh-run-scripts`; if the run has been pruned, it returns to the Run scripts panel.
5. Quiet hours silence turn completion, session end, subagent completion, script success, and script stop. Approval, question, error, and script failure are not suppressed.
6. URL `#session=<id>` or `?session=<id>` deep links open the corresponding session on page load or `hashchange`.

### Notification rules

- **Ten event kinds, each switchable**: approval, question, turn, sessionDone, error, subagent, scriptSuccess, scriptFailure, scriptStopped, and `mail` (reminders submitted by other local plugins through `notifyPlus`).
- **Aggregated by session / script**: a new notification for the same session replaces its previous card, while parallel sessions stay independent; approval and question use `requireInteraction` so completion notifications cannot displace them. Script failures leave one card per repository + package + script identity; success and stop keep only the latest.
- **Only disturb when unseen**: background turn completions, an unfocused window, or a different main view trigger a notification; approval and question are always delivered.
- **Privacy switch**: turning `summary` off leaves only the session or script identity in the banner; a failed script still includes the exit code, without the last output line.
- **Per-kind synthesized tones**: tones are generated with Web Audio; turning sound off also disables the system sound.
- **Localized copy**: Chinese and English follow the interface language.

### NotifyPlus client service

The client half provides a local Cordis service named `notifyPlus` (`version: 1`) so other local client plugins can raise reminders through this plugin's switches, aggregation, and notification channel:

```ts
const service = ctx.get('notifyPlus') as {
  version: 1
  notify(input: {
    source: string        // ^[a-z0-9-]{1,32}$
    key: string           // <= 180 chars; identifies the reminder within the source
    title: string         // <= 120 chars, required
    body: string          // <= 240 chars
    priority?: 'info' | 'blocking' // default 'blocking'; 'info' creates an auto-dismissing notification
    onOpen?: () => void
  }): { shown: boolean; reason?: string }
}
```

`notify()` returns `{ shown: true }` after the notification is constructed, or `{ shown: false, reason }` with `bad-request` (malformed source/key/title), `suppressed` (master switch off, `mail` off, quiet hours, or notification permission not granted), or `error` (unexpected failure). Delivered reminders are aggregated under `ext:<source>:<key>`, play the `mail` tone when sound is enabled, and invoke `onOpen` when clicked without letting a failing callback stop the notification from closing. Blocking reminders carry `requireInteraction`; `priority: 'info'` reminders auto-dismiss. Other plugins read the service optionally; when the notification controller fails to start, `notifyPlus` is simply absent.

### Permissions

**Permission level: `low`** — the plugin writes no files, spawns no child processes, makes no external network requests, and reads no user files or conversation bodies. The client half only reads official events and state (`ctx.uiSession.sessionStatus`, `api-session/error`, `ctx.sessions.list`) and the read-only `runScripts` client service exposed by `dsh-run-scripts` (run-table snapshot and "open a run's log"). The host half only holds a volatile configuration schema and has no side effects.

### Failure and recovery

- When `dsh-run-scripts` is absent, disabled, or reports a different `runScripts` service version, the script switches stay visible in the settings card without errors, and other notifications are unaffected.
- If the profile has no session status table (a custom composition), the plugin degrades to "settings card only, no notifications" without throwing.
- If the navigation entry is missing, clicking a notification only focuses the window and logs a `[dsh-notify-plus]` message in the console; a failed deep link keeps the URL so a refresh can retry.
- With multiple clients open, each client shows its own notification: deduplication is local, with no cross-client arbitration.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation details — click to expand</summary>

### Design concept

- **The Host only owns configuration.** The Host entry exports a volatile `Config` schema and an empty `apply`, used by the official profile-backed configuration form; it never delivers notifications and has no host-side side effects.
- **Notifications live in the browser half.** Delivery uses the renderer's Web Notification API; inside the desktop app the sender is the app itself, so no external binary, extra permission, or signing is involved.
- **Read, don't intrude.** Session events come from official services; script notifications consume only the read-only `runScripts` client service (`version: 1`) exposed by `dsh-run-scripts`, without importing its package or reading its DOM or internal store.
- **Policy is separate from delivery.** `src/notify-policy.ts` is pure, with zero I/O and no platform dependency: body truncation, aggregation keys, localized text lookup, clock parsing, quiet-hours decisions, and tag policy. `src/client/notifications.ts` owns subscription and delivery.
- **Hot configuration.** All fields are volatile; changing a control in the settings card updates the local snapshot and writes back to the Host Config without remounting the plugin.

### Source map

| File | Role |
| --- | --- |
| [`src/index.ts`](src/index.ts) | Host entry: volatile `Config` schema and empty `apply` |
| [`src/notify-policy.ts`](src/notify-policy.ts) | Pure policy: truncation, dedupe keys, localized text lookup, clock parsing, quiet hours, tag policy |
| [`src/client/index.ts`](src/client/index.ts) | Browser entry: config binding, locale, styles, notification controller, settings card, and deep-link assembly |
| [`src/client/notifications.ts`](src/client/notifications.ts) | Event subscription and delivery controller: Web Notification, aggregation, polling, click handling |
| [`src/client/run-scripts.ts`](src/client/run-scripts.ts) | `dsh-run-scripts` bridge: validates and subscribes to the read-only `runScripts` service |
| [`src/client/config.ts`](src/client/config.ts) | Configuration snapshot and write path |
| [`src/client/settings-card.tsx`](src/client/settings-card.tsx) | Settings form (event switches, general, quiet hours, permissions) |
| [`src/client/navigation.ts`](src/client/navigation.ts) | Session navigation seam: `uiWorkspace.openSession` first, `sessions.open` fallback |
| [`src/client/sound.ts`](src/client/sound.ts) | Web Audio synthesized tones and user-gesture warm-up |
| [`src/client/locales.ts`](src/client/locales.ts) | Chinese / English copy |
| [`src/client/deep-link.ts`](src/client/deep-link.ts) | `#session=` / `?session=` session deep links |
| [`src/client/styles.ts`](src/client/styles.ts) | Settings card styles |
| [`cordis.patch.yml`](cordis.patch.yml) | Loader patch that mounts this bundle in a DSH profile |

### Notification flow

1. When the Host loads, it validates the volatile configuration; after the client starts it binds the snapshot through `configForms`, registers the locale, settings card, and URL deep-link handling.
2. The notification controller subscribes to official session events (turn, session end, approval / question, error, subagent) and optionally to the `runScripts` run table; the run table keeps polling while the window is hidden so background script completions can still be delivered.
3. Each event passes through the pure policy layer: whether the kind is enabled, whether quiet hours apply, whether the user is "unseen", whether the body is redacted, and how the aggregation key and tag are built.
4. Delivery uses the Web Notification API; clicking a session notification calls `openSession` to focus and switch, while clicking a script notification calls `revealRun` to open its log, returning to the Run scripts panel if the run has been pruned.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Feature preview](docs/DETAIL.md) — the single-image document shown on the plugin details page.
- [Changelog](CHANGELOG.md) — what changed in each release.
- [Upstream repository bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify) — original features and implementation (MIT).
- [DeepSeek Harness plugin market documentation](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md) — how bundles are discovered and mounted.
- [DSH plugin manager documentation](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/boot/plugin-manager/README.md) — install, update, and removal rules.

-----

<a id="model-experience"></a>
## Model Experience

### What the model sees

Nothing. The plugin registers no model tools, injects no instructions or context into sessions, and writes no host row read by the model; notification subscriptions, the settings card, and deep links all live in the browser half.

### Token effect

Zero. The package declares no tools and its notification logic never enters a Session request.

### KV Cache effect

None. It appends nothing to requests, so the reusable request prefix is identical before and after enabling.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **No notifications after the page / window exits completely** — Web Notification needs a live page; on desktop, minimizing to tray still works.
- **Script notifications may be delayed when the window is minimized or fully covered** — observing script results relies on renderer polling, and the OS throttles background timers; the delay is usually under about one minute.
- **Script notifications require `dsh-run-scripts` to be enabled too** — when it is absent or disabled, the switches remain but nothing errors, and other notifications are unaffected.
- **Multiple clients each show a notification** — the desktop window and browser tabs are independent, and deduplication is local to each client.
- **On Windows the notification source is the host App** (DeepSeek Harness), not the plugin.
- **macOS Focus / scheduled summary** can collect banners into a summary; if none appear, check System Settings → Notifications → DeepSeek Harness.
- **Custom compositions may lack the session status table** — without `uiSession.sessionStatus` in the profile, the plugin degrades to "settings card only, no notifications" without throwing.
- **If the navigation entry is missing, the window is focused but no session is opened** — the console logs a `[dsh-notify-plus]` hint.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context — click to expand</summary>

This note is the maintainer's working context. Shipped behavior and limits above and the source code are authoritative.

```sh
npm install
npm run typecheck   # host + client programs, check only
npm run build       # tsc host + tsc client declarations + tsdown client bundle
npm test            # node --test test/*.test.mjs
npm run verify      # typecheck + test + build + verify-package.mjs
```

`lib/` is generated: `lib/index.js` and `lib/types/` come from tsc, `lib/client.js` from tsdown. **Do not edit `lib/` by hand.** Behavior tests load the real `lib/client.js` artifact, so run `npm run build` after changing `src/`.

Tests cover `notify-policy.test.mjs` (pure functions), `config-parity.test.mjs` / `artifact-parity.test.mjs` / `deps-double-listing.test.mjs` (contract drift guards), `client-notifications.test.mjs` / `run-scripts-notifications.test.mjs` / `settings-card-switch.test.mjs` (loading `lib/client.js` in Node with fake `Notification` / `ctx` to assert real delivery behavior), plus `sound.test.mjs` and `deep-link.test.mjs`.

Tests pin the consistency of the package name, entry id, config namespace, and locale namespace; rename them together in `package.json`, `cordis.patch.yml`, `src/client/config.ts`, and the related tests. The repository is maintained independently and no longer follows upstream.

</details>

## Contributing

Issues and suggestions are welcome in [mentu420/dsh-notify-plus](https://github.com/mentu420/dsh-notify-plus/issues). Run `npm run typecheck && npm test` before opening a PR, and mention whether `lib/` was rebuilt.

## License

MIT. Original copyright belongs to [bitterSmilezzz/dsh-notify](https://github.com/bitterSmilezzz/dsh-notify) (Copyright (c) 2026 bitterSmilezzz); this repository is a port and extension for DeepSeek Harness 0.4 (Modifications copyright (c) 2026 mentu420). See [LICENSE](LICENSE).
