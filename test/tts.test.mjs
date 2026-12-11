import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTts } from '../lib/tts.js'
import { ToolError } from '../lib/errors.js'

function wavBytes(size = 4096) {
  const bytes = new Uint8Array(size)
  bytes.set(Buffer.from('RIFF'), 0)
  return bytes
}

function fakeFetch(handler) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    return handler(url, init)
  }
  return { fn, calls }
}

let dir
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qq-tts-'))
})
test.afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

test('未配置 ttsUrl：显式报错，不合成、不发', async () => {
  const tts = createTts({ url: '', lang: 'ja', timeoutMs: 1000, maxChars: 300, dir })
  await assert.rejects(tts.synthesize('你好'), (error) => error instanceof ToolError && /未配置 TTS 服务/.test(error.message))
})

test('正常合成：POST {ttsUrl}/tts，请求体带 text 和 lang，返回 WAV 路径', async () => {
  const { fn, calls } = fakeFetch(async () => new Response(wavBytes(), { status: 200 }))
  const tts = createTts({ url: 'http://127.0.0.1:9000/', lang: 'ja', timeoutMs: 1000, maxChars: 300, dir, fetchFn: fn })
  const out = await tts.synthesize('  こんにちは  ', 'zh')
  assert.equal(calls[0].url, 'http://127.0.0.1:9000/tts')
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].init.body), { text: 'こんにちは', lang: 'zh' })
  assert.equal(out.cached, false)
  assert.ok(existsSync(out.path))
})

test('缓存：同样的文字和语言第二次不再请求服务', async () => {
  const { fn, calls } = fakeFetch(async () => new Response(wavBytes(), { status: 200 }))
  const tts = createTts({ url: 'http://tts.local', lang: 'ja', timeoutMs: 1000, maxChars: 300, dir, fetchFn: fn })
  await tts.synthesize('同一句')
  const again = await tts.synthesize('同一句')
  assert.equal(again.cached, true)
  assert.equal(calls.length, 1)
})

test('服务返回非 2xx：显式报错并带上状态码', async () => {
  const { fn } = fakeFetch(async () => new Response('bad', { status: 500 }))
  const tts = createTts({ url: 'http://tts.local', lang: 'ja', timeoutMs: 1000, maxChars: 300, dir, fetchFn: fn })
  await assert.rejects(tts.synthesize('x'), /HTTP 500/)
})

test('服务返回的不是 WAV：显式报错，不落盘', async () => {
  const bogus = new Uint8Array(4096)
  bogus.set(Buffer.from('ID3 '), 0)
  const { fn } = fakeFetch(async () => new Response(bogus, { status: 200 }))
  const tts = createTts({ url: 'http://tts.local', lang: 'ja', timeoutMs: 1000, maxChars: 300, dir, fetchFn: fn })
  await assert.rejects(tts.synthesize('x'), /不是 WAV/)
})

test('网络错误：显式报错', async () => {
  const { fn } = fakeFetch(async () => {
    throw new TypeError('fetch failed')
  })
  const tts = createTts({ url: 'http://tts.local', lang: 'ja', timeoutMs: 1000, maxChars: 300, dir, fetchFn: fn })
  await assert.rejects(tts.synthesize('x'), /远程语音合成服务不可用/)
})

test('文字为空或超过 maxChars：显式拒绝', async () => {
  const { fn } = fakeFetch(async () => new Response(wavBytes(), { status: 200 }))
  const tts = createTts({ url: 'http://tts.local', lang: 'ja', timeoutMs: 1000, maxChars: 5, dir, fetchFn: fn })
  await assert.rejects(tts.synthesize('   '), /不能为空/)
  await assert.rejects(tts.synthesize('123456'), /最多 5 字/)
})
