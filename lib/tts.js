import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ToolError } from './errors.js'

/**
 * 语音合成只走远程 TTS 服务：POST {ttsUrl}/tts，请求体 { text, lang }，返回 WAV 字节。
 * 没配 ttsUrl 时直接报错，不会退回到任何本机语音，也不会悄悄不发。
 *
 * @param {object} opts
 * @param {string} opts.url          ttsUrl（空串 = 未配置）
 * @param {string} opts.lang         默认语言
 * @param {number} opts.timeoutMs
 * @param {number} opts.maxChars
 * @param {string} opts.dir          缓存目录
 * @param {typeof fetch} [opts.fetchFn]
 */
export function createTts({ url, lang, timeoutMs, maxChars, dir, fetchFn = fetch }) {
  mkdirSync(dir, { recursive: true })

  async function synthesize(text, langOverride) {
    if (url === '') {
      throw new ToolError('未配置 TTS 服务（插件配置 ttsUrl 为空），没法发语音。发文字请用 qq_send_message。')
    }
    const trimmed = typeof text === 'string' ? text.trim() : ''
    if (trimmed === '') throw new ToolError('语音文字不能为空')
    if (trimmed.length > maxChars) throw new ToolError(`语音文字最多 ${maxChars} 字，收到 ${trimmed.length} 字`)

    const useLang = langOverride !== undefined && langOverride !== '' ? langOverride : lang
    const id = createHash('sha256').update(`${url}|${useLang}|${trimmed}`).digest('hex').slice(0, 16)
    const path = join(dir, `voice-${id}.wav`)
    if (existsSync(path) && statSync(path).size > 1024) {
      return { path, bytes: statSync(path).size, cached: true }
    }

    const endpoint = url.replace(/\/$/, '') + '/tts'
    let response
    try {
      response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed, lang: useLang }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new ToolError(`远程语音合成服务不可用（${endpoint}）：${detail}`)
    }
    if (!response.ok) {
      const detail = await response.text().catch((error) => `读取错误体失败：${error.message}`)
      throw new ToolError(`远程语音合成失败 HTTP ${response.status}：${detail.slice(0, 200)}`)
    }

    const data = new Uint8Array(await response.arrayBuffer())
    if (data.length < 1024) throw new ToolError(`远程语音合成产出过小：${data.length} 字节`)
    const head = Buffer.from(data.subarray(0, 4)).toString('latin1')
    if (head !== 'RIFF') throw new ToolError(`远程语音合成产出不是 WAV：文件头 ${head}`)
    writeFileSync(path, data)
    return { path, bytes: data.length, cached: false }
  }

  return { synthesize }
}
