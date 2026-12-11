import { existsSync, statSync } from 'node:fs'
import { extname, isAbsolute } from 'node:path'
import { ToolError } from './errors.js'

export const MAX_TEXT_CHARS = 2000
export const MAX_PIECES = 5
export const MAX_IMAGES = 9
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

const KINDS = ['group', 'private']
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'])

/** 发送结果统一带上这一段：插件没有收消息通道，不能核对消息是否真的出现在聊天里 */
const UNVERIFIED = '已在 QQ 界面执行发送；本插件没有收消息通道，无法核对消息是否真的发出。'

export function parseTarget(kind, name) {
  if (!KINDS.includes(kind)) {
    throw new ToolError(`chat_kind 只能是 group（群）或 private（好友），收到 ${String(kind)}`)
  }
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (trimmed === '') {
    throw new ToolError('chat_name 不能为空：填 QQ 界面上显示的群名或好友昵称')
  }
  return { kind, name: trimmed }
}

export function checkLocalFile(path, what) {
  if (typeof path !== 'string' || path.trim() === '') throw new ToolError(`${what}路径不能为空`)
  if (/^https?:\/\//i.test(path)) throw new ToolError(`${what}只接受本机绝对路径，不接受 URL：${path}`)
  if (!isAbsolute(path)) throw new ToolError(`${what}必须是绝对路径：${path}`)
  if (!existsSync(path)) throw new ToolError(`${what}不存在：${path}`)
  if (!statSync(path).isFile()) throw new ToolError(`${what}不是文件：${path}`)
  return path
}

export function checkImage(path) {
  const file = checkLocalFile(path, '图片')
  if (!IMAGE_EXT.has(extname(file).toLowerCase())) {
    throw new ToolError(`图片格式不支持（只认 png/jpg/jpeg/gif/webp/bmp）：${file}`)
  }
  const size = statSync(file).size
  if (size > MAX_IMAGE_BYTES) throw new ToolError(`图片超过 ${MAX_IMAGE_BYTES / 1024 / 1024} MB：${file}`)
  return file
}

/** 把 texts / text 归一成要发的气泡列表；空白项直接报错，不悄悄丢掉 */
export function normalizePieces(text, texts) {
  let pieces
  if (texts !== undefined && texts !== null) {
    if (!Array.isArray(texts)) throw new ToolError('texts 必须是字符串数组')
    pieces = texts
  } else if (text !== undefined && text !== null) {
    pieces = [text]
  } else {
    pieces = []
  }
  for (const [index, piece] of pieces.entries()) {
    if (typeof piece !== 'string' || piece.trim() === '') throw new ToolError(`第 ${index + 1} 条文字为空`)
    if (piece.length > MAX_TEXT_CHARS) throw new ToolError(`第 ${index + 1} 条文字超过 ${MAX_TEXT_CHARS} 字（收到 ${piece.length}）`)
  }
  if (pieces.length > MAX_PIECES) throw new ToolError(`一次最多 ${MAX_PIECES} 个气泡，收到 ${pieces.length}`)
  return pieces
}

export function normalizeImages(images) {
  if (images === undefined || images === null) return []
  if (!Array.isArray(images)) throw new ToolError('images 必须是本机图片路径数组')
  if (images.length > MAX_IMAGES) throw new ToolError(`一次最多 ${MAX_IMAGES} 张图，收到 ${images.length}`)
  return images.map((item) => checkImage(item))
}

/**
 * @param {object} deps
 * @param {{ run(job: object): Promise<object> }} deps.bridge
 * @param {{ pick(q: string): { id: string; file: string; description: string } | undefined }} deps.stickers
 * @param {{ synthesize(text: string, lang?: string): Promise<{ path: string; bytes: number; cached: boolean }> }} deps.tts
 */
export function createSender({ bridge, stickers, tts }) {
  async function sendMessage({ chat, text, texts, images }) {
    const pieces = normalizePieces(text, texts)
    const files = normalizeImages(images)
    if (pieces.length === 0 && files.length === 0) {
      throw new ToolError('text、texts、images 至少要有一项')
    }
    if (pieces.length === 0) {
      await bridge.run({ op: 'send', chat, images: files })
    } else {
      for (const [index, piece] of pieces.entries()) {
        const last = index === pieces.length - 1
        await bridge.run({ op: 'send', chat, text: piece, ...(last && files.length > 0 ? { images: files } : {}) })
      }
    }
    return { ok: true, chat, bubbles: pieces.length, images: files.length, verified: false, note: UNVERIFIED }
  }

  async function sendFile({ chat, path }) {
    const file = checkLocalFile(path, '文件')
    await bridge.run({ op: 'send_file', chat, path: file })
    return { ok: true, chat, file, verified: false, note: UNVERIFIED }
  }

  async function sendVoice({ chat, text, lang }) {
    const audio = await tts.synthesize(text, lang)
    await bridge.run({ op: 'voice', chat, path: audio.path })
    return { ok: true, chat, bytes: audio.bytes, cached: audio.cached, verified: false, note: UNVERIFIED }
  }

  async function sendSticker({ chat, sticker }) {
    const hit = stickers.pick(sticker)
    if (hit === undefined) throw new ToolError(`没有匹配「${sticker}」的表情包，先 qq_list_stickers 看看`)
    await bridge.run({ op: 'send', chat, images: [hit.file] })
    return { ok: true, chat, sticker: hit.id, description: hit.description, verified: false, note: UNVERIFIED }
  }

  async function currentChat() {
    const result = await bridge.run({ op: 'current' })
    return { ok: true, chat: result.chat ?? null }
  }

  return { sendMessage, sendFile, sendVoice, sendSticker, currentChat }
}
