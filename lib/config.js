import { join } from 'node:path'

/**
 * 默认值只用于「字段没写」的情况，且每个默认值都在 README 里有说明。
 * 字段写了但类型或范围不对，一律抛错，绝不悄悄换成默认值。
 */
export const DEFAULTS = Object.freeze({
  psPath: 'powershell.exe',
  uiTimeoutMs: 30_000,
  ttsUrl: '',
  ttsLang: 'ja',
  ttsTimeoutMs: 30_000,
  ttsMaxChars: 300,
  stickerLimit: 30,
  dataDir: '',
})

const TYPES = {
  psPath: 'string',
  uiTimeoutMs: 'number',
  ttsUrl: 'string',
  ttsLang: 'string',
  ttsTimeoutMs: 'number',
  ttsMaxChars: 'number',
  stickerLimit: 'number',
  dataDir: 'string',
}

function assertType(key, value) {
  const want = TYPES[key]
  if (typeof value !== want) {
    throw new Error(`插件配置 ${key} 应为 ${want}，收到 ${typeof value}：${String(value)}`)
  }
}

function assertRange(key, value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`插件配置 ${key} 应在 ${min}~${max} 之间，收到 ${value}`)
  }
}

/**
 * @param {unknown} raw  宿主传入的 config 对象
 * @param {string} homeDir  插件的家目录（宿主提供的 dshHomePath 下的 qq-send 子目录）
 */
export function resolveConfig(raw, homeDir) {
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`插件配置缺失或不是对象：${String(raw)}。检查 profile 里 qq-send 的 config 挂载是否生效。`)
  }
  const merged = { ...DEFAULTS }
  for (const key of Object.keys(TYPES)) {
    if (raw[key] === undefined) continue
    assertType(key, raw[key])
    merged[key] = raw[key]
  }

  assertRange('uiTimeoutMs', merged.uiTimeoutMs, 1_000, 300_000)
  assertRange('ttsTimeoutMs', merged.ttsTimeoutMs, 1_000, 300_000)
  assertRange('ttsMaxChars', merged.ttsMaxChars, 1, 2_000)
  assertRange('stickerLimit', merged.stickerLimit, 1, 500)

  if (merged.ttsUrl !== '') {
    let parsed
    try {
      parsed = new URL(merged.ttsUrl)
    } catch {
      throw new Error(`插件配置 ttsUrl 不是合法的 URL：${merged.ttsUrl}`)
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`插件配置 ttsUrl 只接受 http/https：${merged.ttsUrl}`)
    }
  }

  const dataDir = merged.dataDir !== '' ? merged.dataDir : join(homeDir, 'data')
  return { ...merged, dataDir }
}
