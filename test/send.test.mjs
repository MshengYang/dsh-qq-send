import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSender, parseTarget, MAX_TEXT_CHARS } from '../lib/send.js'
import { ToolError } from '../lib/errors.js'

function fakeBridge() {
  const jobs = []
  return {
    jobs,
    async run(job) {
      jobs.push(job)
      return { ok: true, chat: job.chat?.name ?? null }
    },
  }
}

function fakeStickers(items = []) {
  return {
    pick(query) {
      return items.find((item) => item.id === query || item.description.includes(query))
    },
  }
}

function fakeTts() {
  const calls = []
  return {
    calls,
    async synthesize(text, lang) {
      calls.push({ text, lang })
      return { path: '/tmp/voice-fake.wav', bytes: 2048, cached: false }
    },
  }
}

let dir
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qq-send-test-'))
})
test.afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function makeFile(name, content = 'x') {
  const path = join(dir, name)
  writeFileSync(path, content)
  return path
}

test('parseTarget：kind 只认 group / private；name 不能为空', () => {
  assert.deepEqual(parseTarget('group', ' 测试群 '), { kind: 'group', name: '测试群' })
  assert.throws(() => parseTarget('channel', '某人'), ToolError)
  assert.throws(() => parseTarget('private', '   '), /chat_name 不能为空/)
})

test('sendMessage：多个气泡，图片只附在最后一个气泡', async () => {
  const bridge = fakeBridge()
  const sender = createSender({ bridge, stickers: fakeStickers(), tts: fakeTts() })
  const img = makeFile('a.png', 'png')
  const result = await sender.sendMessage({ chat: { kind: 'group', name: '群A' }, texts: ['第一句', '第二句'], images: [img] })
  assert.equal(bridge.jobs.length, 2)
  assert.deepEqual(bridge.jobs[0], { op: 'send', chat: { kind: 'group', name: '群A' }, text: '第一句' })
  assert.deepEqual(bridge.jobs[1], { op: 'send', chat: { kind: 'group', name: '群A' }, text: '第二句', images: [img] })
  assert.equal(result.verified, false)
  assert.match(result.note, /无法核对/)
})

test('sendMessage：只有图片时发一个纯图片作业', async () => {
  const bridge = fakeBridge()
  const sender = createSender({ bridge, stickers: fakeStickers(), tts: fakeTts() })
  const img = makeFile('b.jpg', 'jpg')
  await sender.sendMessage({ chat: { kind: 'private', name: '好友甲' }, images: [img] })
  assert.deepEqual(bridge.jobs, [{ op: 'send', chat: { kind: 'private', name: '好友甲' }, images: [img] }])
})

test('sendMessage：什么都没给，显式报错且不碰界面', async () => {
  const bridge = fakeBridge()
  const sender = createSender({ bridge, stickers: fakeStickers(), tts: fakeTts() })
  await assert.rejects(sender.sendMessage({ chat: { kind: 'group', name: 'g' } }), /至少要有一项/)
  assert.equal(bridge.jobs.length, 0)
})

test('sendMessage：空白气泡、超长文字、超过 5 个气泡都显式拒绝', async () => {
  const bridge = fakeBridge()
  const sender = createSender({ bridge, stickers: fakeStickers(), tts: fakeTts() })
  const chat = { kind: 'group', name: 'g' }
  await assert.rejects(sender.sendMessage({ chat, texts: ['好', '  '] }), /第 2 条文字为空/)
  await assert.rejects(sender.sendMessage({ chat, text: 'x'.repeat(MAX_TEXT_CHARS + 1) }), /超过 2000 字/)
  await assert.rejects(sender.sendMessage({ chat, texts: ['1', '2', '3', '4', '5', '6'] }), /一次最多 5 个气泡/)
  assert.equal(bridge.jobs.length, 0)
})

test('images：URL 和不认识的格式都拒绝，不发', async () => {
  const bridge = fakeBridge()
  const sender = createSender({ bridge, stickers: fakeStickers(), tts: fakeTts() })
  const chat = { kind: 'group', name: 'g' }
  await assert.rejects(sender.sendMessage({ chat, images: ['https://example.com/a.png'] }), /不接受 URL/)
  const txt = makeFile('c.txt', 'hi')
  await assert.rejects(sender.sendMessage({ chat, images: [txt] }), /图片格式不支持/)
  await assert.rejects(sender.sendMessage({ chat, images: [join(dir, 'missing.png')] }), /图片不存在/)
  assert.equal(bridge.jobs.length, 0)
})

test('sendFile：必须是存在的本机绝对路径', async () => {
  const bridge = fakeBridge()
  const sender = createSender({ bridge, stickers: fakeStickers(), tts: fakeTts() })
  const file = makeFile('doc.txt', 'hello')
  const result = await sender.sendFile({ chat: { kind: 'private', name: '好友' }, path: file })
  assert.deepEqual(bridge.jobs[0], { op: 'send_file', chat: { kind: 'private', name: '好友' }, path: file })
  assert.equal(result.verified, false)
  await assert.rejects(sender.sendFile({ chat: { kind: 'private', name: '好友' }, path: 'relative.txt' }), /必须是绝对路径/)
})

test('sendVoice：先经 TTS 合成，再发语音作业', async () => {
  const bridge = fakeBridge()
  const tts = fakeTts()
  const sender = createSender({ bridge, stickers: fakeStickers(), tts })
  await sender.sendVoice({ chat: { kind: 'group', name: '群A' }, text: '你好', lang: 'zh' })
  assert.deepEqual(tts.calls, [{ text: '你好', lang: 'zh' }])
  assert.deepEqual(bridge.jobs[0], { op: 'voice', chat: { kind: 'group', name: '群A' }, path: '/tmp/voice-fake.wav' })
})

test('sendSticker：找不到表情包显式报错；找到了发出去', async () => {
  const bridge = fakeBridge()
  const stickers = fakeStickers([{ id: 's1', file: '/tmp/s1.png', description: '狗头' }])
  const sender = createSender({ bridge, stickers, tts: fakeTts() })
  await assert.rejects(sender.sendSticker({ chat: { kind: 'group', name: 'g' }, sticker: '不存在' }), /没有匹配/)
  const result = await sender.sendSticker({ chat: { kind: 'group', name: 'g' }, sticker: '狗头' })
  assert.deepEqual(bridge.jobs[0], { op: 'send', chat: { kind: 'group', name: 'g' }, images: ['/tmp/s1.png'] })
  assert.equal(result.sticker, 's1')
})
