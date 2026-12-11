import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { ToolError } from './errors.js'

/**
 * 本地表情包库：收藏的是本机图片文件，编号 + 描述。
 * 不从聊天里自动收藏（那需要读消息，本插件不做）。
 */
export function createStickers({ dir, limit }) {
  mkdirSync(dir, { recursive: true })
  const indexFile = join(dir, 'index.json')
  const state = loadIndex(indexFile)

  function loadIndex(file) {
    if (!existsSync(file)) return { items: [] }
    let parsed
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      throw new Error(`表情包索引损坏（${file}）：${error.message}`)
    }
    if (!parsed || !Array.isArray(parsed.items)) throw new Error(`表情包索引格式错误（${file}）：缺 items 数组`)
    return parsed
  }

  function save() {
    // 先写临时文件再替换，避免写到一半断电留下坏索引
    const tmp = indexFile + '.tmp'
    writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    renameSync(tmp, indexFile)
  }

  /** 按加入顺序倒序（最新的在前）。不用时间戳排序：同一毫秒加入的会顺序不确定 */
  function list() {
    return [...state.items].reverse()
  }

  function pick(query) {
    const text = String(query ?? '').trim().toLowerCase()
    if (text === '') return undefined
    const items = list()
    if (/^\d+$/.test(text)) return items[Number(text) - 1]
    return items.find((item) => item.id.toLowerCase() === text) ?? items.find((item) => item.description.toLowerCase().includes(text))
  }

  function add(sourcePath, description) {
    if (state.items.length >= limit) {
      throw new ToolError(`表情包库已满（${state.items.length}/${limit}），先用 qq_remove_sticker 删掉一个`)
    }
    if (!existsSync(sourcePath)) throw new ToolError(`文件不存在：${sourcePath}`)
    const id = `s${Date.now().toString(36)}${Math.floor(Math.random() * 100).toString().padStart(2, '0')}`
    const extension = extname(sourcePath) === '' ? '.jpg' : extname(sourcePath)
    const file = join(dir, `${id}${extension}`)
    copyFileSync(sourcePath, file)
    const text = String(description ?? '').trim()
    state.items.push({ id, file, description: text === '' ? '没写描述' : text, createdAt: Date.now() })
    save()
    return { id, count: state.items.length, limit }
  }

  function note(query, description) {
    const hit = pick(query)
    if (hit === undefined) throw new ToolError(`没有匹配「${query}」的表情包`)
    const text = String(description ?? '').trim()
    if (text === '') throw new ToolError('备注不能为空')
    hit.description = text
    save()
    return { id: hit.id, description: hit.description }
  }

  function remove(query) {
    const hit = pick(query)
    if (hit === undefined) throw new ToolError(`没有匹配「${query}」的表情包`)
    state.items = state.items.filter((item) => item.id !== hit.id)
    save()
    rmSync(hit.file, { force: true })
    return { id: hit.id }
  }

  return { list, pick, add, note, remove }
}
