import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, name, inject } from '../index.js'

function fakeCtx({ home = null, logs = [] } = {}) {
  const tools = new Map()
  return {
    tools,
    logs,
    ctx: {
      get(key) {
        if (key !== 'dshHomePath') return undefined
        return home === null ? undefined : () => home
      },
      tools: {
        register(spec) {
          tools.set(spec.name, spec)
        },
      },
      logger: { info: (line) => logs.push(line) },
    },
  }
}

let home
test.beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'qq-send-index-'))
})
test.afterEach(() => {
  rmSync(home, { recursive: true, force: true })
})

test('模块导出：name 与 patch 里的 loader id 一致，只注入 tools', () => {
  assert.equal(name, 'qq-send')
  assert.deepEqual(inject, ['tools'])
})

test('注册全部 9 个工具，名字都带 qq_ 前缀', () => {
  const { ctx, tools } = fakeCtx({ home })
  apply(ctx, {})
  assert.deepEqual(
    [...tools.keys()].sort(),
    [
      'qq_add_sticker',
      'qq_current_chat',
      'qq_list_stickers',
      'qq_note_sticker',
      'qq_remove_sticker',
      'qq_send_file',
      'qq_send_message',
      'qq_send_sticker',
      'qq_send_voice',
    ],
  )
  for (const spec of tools.values()) assert.ok(spec.name.startsWith('qq_'))
})

test('缺 dshHomePath：显式报错，不猜路径', () => {
  const { ctx } = fakeCtx({ home: null })
  assert.throws(() => apply(ctx, {}), /没有提供 dshHomePath/)
})

test('配置缺失：apply 显式报错', () => {
  const { ctx } = fakeCtx({ home })
  assert.throws(() => apply(ctx, undefined), /插件配置缺失或不是对象/)
})

test('预期内的参数错误：工具返回 ok:false，不抛出，也不碰界面', async () => {
  const { ctx, tools } = fakeCtx({ home })
  apply(ctx, { psPath: join(home, 'no-such-ps') })
  const result = await tools.get('qq_send_message').execute({ chat_kind: 'channel', chat_name: 'x', text: 'hi' })
  assert.equal(result.ok, false)
  assert.match(result.error, /chat_kind 只能是 group/)
})

test('未配置 TTS：qq_send_voice 返回 ok:false 并说明原因', async () => {
  const { ctx, tools } = fakeCtx({ home })
  apply(ctx, { ttsUrl: '' })
  const result = await tools.get('qq_send_voice').execute({ chat_kind: 'group', chat_name: 'g', text: '你好' })
  assert.equal(result.ok, false)
  assert.match(result.error, /未配置 TTS 服务/)
})

test('表情包：空库时列表为空', async () => {
  const { ctx, tools } = fakeCtx({ home })
  apply(ctx, {})
  const empty = await tools.get('qq_list_stickers').execute({})
  assert.deepEqual(empty, { ok: true, items: [] })
})

test('表情包索引损坏：apply 直接抛出，不当成空库继续跑', () => {
  // dshHomePath 为函数时，返回值即插件家目录，数据在 <家>/data/stickers
  const dir = join(home, 'data', 'stickers')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.json'), '{ broken')
  const { ctx } = fakeCtx({ home })
  assert.throws(() => apply(ctx, {}), /表情包索引损坏/)
})
