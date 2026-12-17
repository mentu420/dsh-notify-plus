/**
 * dsh-run-scripts 运行通知的行为测试：驱动真实的 `lib/client.js` 产物，用假
 * `runScripts` 服务推送运行表，断言「哪些终态在什么配置下真的弹了什么，点击去
 * 哪里」。
 *
 * 覆盖基线、成功/失败/停止、去重、快跑、开关、免打扰、点击与服务缺失/畸形。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadClientBundle, makeClientContext } from './helpers/client-harness.mjs'

/** 一条运行行。 */
function run(id, status, extra = {}) {
  return {
    id,
    repoName: 'alpha',
    repoRelPath: 'alpha',
    packageRelPath: '',
    packageName: 'alpha',
    script: 'build',
    command: 'npm run build',
    status,
    exitCode: status === 'running' ? null : status === 'success' ? 0 : 1,
    previewUrl: null,
    lastLine: status === 'failed' ? 'boom' : null,
    outputLines: 1,
    startedAt: 1,
    endedAt: status === 'running' ? null : 2,
    ...extra,
  }
}

/**
 * 假的 `runScripts` 服务：可推送快照、记录点击。
 * @param {object[]} [initialRuns] - 首次 getSnapshot 返回的运行表。
 */
function makeRunFeed(initialRuns = []) {
  let snapshot = { ready: true, runs: initialRuns }
  const listeners = new Set()
  const revealed = []
  return {
    feed: {
      version: 1,
      getSnapshot: () => snapshot,
      subscribeFeed: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      revealRun: (runId) => {
        revealed.push(runId)
        return true
      },
    },
    push(runs) {
      snapshot = { ready: true, runs }
      for (const listener of listeners) listener()
    },
    pushRaw(value) {
      snapshot = value
      for (const listener of listeners) listener()
    },
    revealed,
  }
}

/** 装载插件 + 假环境；首次运行表为空，基线已建立。 */
function setup(options = {}) {
  const runFeed = options.runFeed ?? makeRunFeed()
  const bundle = loadClientBundle(options)
  const harness = makeClientContext({ ...options, runScripts: runFeed.feed })
  bundle.exports.apply(harness.ctx)
  harness.setSessions([{ id: 's1', title: '会话一' }])
  harness.pushStatus({ s1: { running: true } })
  return { bundle, harness, notifications: bundle.notifications, runFeed }
}

/** 标题列表。 */
function titles(notifications) {
  return notifications.instances.map((notification) => notification.title)
}

test('基线：启动前已经结束的运行不补通知', () => {
  const runFeed = makeRunFeed([run('old', 'success')])
  const { notifications } = setup({ runFeed })
  assert.deepEqual(titles(notifications), [])
})

test('成功：running → success 弹一条，正文带仓库与脚本', () => {
  const { notifications, runFeed } = setup()
  runFeed.push([run('r1', 'running')])
  runFeed.push([run('r1', 'success')])
  assert.deepEqual(titles(notifications), ['titleScriptSuccess'])
  assert.match(notifications.instances[0].options.body, /alpha/)
  assert.match(notifications.instances[0].options.body, /build/)
  assert.equal(notifications.instances[0].options.requireInteraction, false)
})

test('失败：正文带退出码与最后一行；摘要关闭后不泄漏输出', () => {
  const on = setup()
  on.runFeed.push([run('r1', 'running')])
  on.runFeed.push([run('r1', 'failed', { exitCode: 2, lastLine: 'TypeError: boom' })])
  assert.deepEqual(titles(on.notifications), ['titleScriptFailure'])
  assert.match(on.notifications.instances[0].options.body, /bodyScriptExit/)
  assert.match(on.notifications.instances[0].options.body, /TypeError: boom/)
  assert.ok(
    on.harness.translateCalls.some(([key, params]) => key === 'bodyScriptExit' && params?.code === 2),
    '正文必须把真实退出码交给本地化插值，而不是只渲染词条键',
  )

  const off = setup({ config: { summary: false } })
  off.runFeed.push([run('r1', 'running')])
  off.runFeed.push([run('r1', 'failed', { exitCode: 2, lastLine: 'TypeError: boom' })])
  assert.deepEqual(titles(off.notifications), ['titleScriptFailure'])
  assert.match(off.notifications.instances[0].options.body, /bodyScriptExit/)
  assert.doesNotMatch(off.notifications.instances[0].options.body, /TypeError: boom/)
  assert.ok(
    off.harness.translateCalls.some(([key, params]) => key === 'bodyScriptExit' && params?.code === 2),
    '隐私开关关闭时退出码仍必须保留',
  )
})

test('去重：同一终态的重复快照只发一条；快跑（首次出现即终态）仍发一次', () => {
  const { notifications, runFeed } = setup()
  runFeed.push([run('fast', 'failed')])
  runFeed.push([run('fast', 'failed')])
  runFeed.push([run('fast', 'failed')])
  assert.deepEqual(titles(notifications), ['titleScriptFailure'])

  runFeed.push([run('Fast', 'success')])
  assert.deepEqual(titles(notifications), ['titleScriptFailure', 'titleScriptSuccess'])
})

test('回收：运行从快照消失后不补发终态', () => {
  const { notifications, runFeed } = setup()
  runFeed.push([run('r1', 'running')])
  runFeed.push([])
  runFeed.push([run('r1', 'success')])
  // 重新出现的 run 在 seen 表里已被清掉，按「新出现的终态」发一次。
  assert.deepEqual(titles(notifications), ['titleScriptSuccess'])
})

test('开关：关闭成功/停止后不弹，失败不受影响', () => {
  const { notifications, runFeed } = setup({ config: { scriptSuccess: false, scriptStopped: false } })
  runFeed.push([run('a', 'running')])
  runFeed.push([run('a', 'success')])
  runFeed.push([run('b', 'stopped')])
  runFeed.push([run('c', 'failed')])
  assert.deepEqual(titles(notifications), ['titleScriptFailure'])
})

test('停止：默认关闭，打开后发送', () => {
  const off = setup()
  off.runFeed.push([run('s1', 'stopped')])
  assert.deepEqual(titles(off.notifications), [])

  const on = setup({ config: { scriptStopped: true } })
  on.runFeed.push([run('s1', 'stopped')])
  assert.deepEqual(titles(on.notifications), ['titleScriptStopped'])
})

test('总开关关闭：脚本终态也不弹', () => {
  const { notifications, runFeed } = setup({ config: { enabled: false } })
  runFeed.push([run('r1', 'failed')])
  assert.deepEqual(titles(notifications), [])
})

test('免打扰：成功被抑制，失败仍送达', () => {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const clock = (offsetMinutes) => {
    const at = new Date(now.getTime() + offsetMinutes * 60_000)
    return `${pad(at.getHours())}:${pad(at.getMinutes())}`
  }
  const { notifications, runFeed } = setup({
    config: { quietHours: true, quietStart: clock(-30), quietEnd: clock(30) },
  })
  runFeed.push([run('ok', 'success')])
  runFeed.push([run('bad', 'failed')])
  assert.deepEqual(titles(notifications), ['titleScriptFailure'])
})

test('点击：聚焦窗口并打开该次运行的输出', () => {
  const { notifications, runFeed, bundle } = setup()
  runFeed.push([run('r1', 'failed')])
  assert.equal(notifications.instances.length, 1)
  notifications.instances[0].click()
  assert.deepEqual(runFeed.revealed, ['r1'])
  assert.equal(bundle.globals.window.focused, true)
})

test('服务缺失或版本不符：不抛错、不发脚本通知，会话通知照常', () => {
  // 服务缺席：ctx.inject 不会调用回调。
  const bundle = loadClientBundle()
  const harness = makeClientContext()
  bundle.exports.apply(harness.ctx)
  harness.setSessions([{ id: 's1', title: '会话一' }])
  harness.pushStatus({ s1: { running: true } })
  harness.pushStatus({ s1: { running: false } })
  assert.deepEqual(titles(bundle.notifications), ['titleTurn'])

  // 形态不符：只降级脚本通知。
  const runFeed = makeRunFeed()
  const wrong = { ...runFeed.feed, version: 2 }
  const mismatch = setup({ runFeed: { ...runFeed, feed: wrong } })
  mismatch.runFeed.push([run('r1', 'failed')])
  assert.equal(mismatch.notifications.instances.length, 0)
})

test('畸形快照：不抛错，也不发通知', () => {
  const { notifications, runFeed } = setup()
  runFeed.pushRaw(null)
  runFeed.pushRaw({ ready: false, runs: [run('x', 'failed')] })
  runFeed.pushRaw({ ready: true, runs: [null, { id: 1 }, { id: 'y', status: 'weird' }] })
  assert.deepEqual(titles(notifications), [])
})
