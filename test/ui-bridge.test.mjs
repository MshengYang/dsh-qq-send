import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createUiBridge } from '../lib/ui-bridge.js'
import { ToolError } from '../lib/errors.js'

const fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-ui.mjs')

function bridge(timeoutMs = 1500) {
  return createUiBridge({
    psPath: process.execPath,
    scriptPath: fixture,
    timeoutMs,
    buildArgs: (script) => [script],
  })
}

test('作业往返：结果按 id 对上', async () => {
  const ui = bridge()
  try {
    const result = await ui.run({ op: 'send', chat: { name: '测试群', kind: 'group' } })
    assert.equal(result.ok, true)
    assert.equal(result.echo, 'send')
    assert.equal(result.chat, '测试群')
  } finally {
    ui.close()
  }
})

test('脚本返回 ok:false：抛出 ToolError，带上脚本给的原因', async () => {
  const ui = bridge()
  try {
    await assert.rejects(ui.run({ op: 'fail' }), (error) => error instanceof ToolError && /操作 QQ 界面失败：boom/.test(error.message))
  } finally {
    ui.close()
  }
})

test('并发作业串行执行，结果顺序与提交顺序一致', async () => {
  const ui = bridge()
  try {
    const [a, b, c] = await Promise.all([ui.run({ op: 'one' }), ui.run({ op: 'two' }), ui.run({ op: 'three' })])
    assert.deepEqual([a.echo, b.echo, c.echo], ['one', 'two', 'three'])
  } finally {
    ui.close()
  }
})

test('超时：显式报错并结束进程，之后作业自动重新拉起', async () => {
  const ui = bridge(800)
  try {
    await assert.rejects(ui.run({ op: 'hang' }), /秒没有结果，已结束界面脚本进程/)
    const after = await ui.run({ op: 'send' })
    assert.equal(after.echo, 'send')
  } finally {
    ui.close()
  }
})

test('启动失败（找不到可执行文件）：显式报错，不吞', async () => {
  const ui = createUiBridge({
    psPath: join('/nonexistent-dir', 'no-such-powershell'),
    scriptPath: fixture,
    timeoutMs: 1000,
    buildArgs: (script) => [script],
  })
  await assert.rejects(ui.run({ op: 'send' }), /界面脚本(启动失败|进程退出)/)
})
