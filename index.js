/**
 * dsh-qq-send —— 通过本机 QQ 客户端界面发送消息 / 文件 / 语音（远程 TTS）/ 表情包的工具集。
 *
 * 只发送，不读取聊天记录：没有收消息通道，因此发送结果一律标注 verified: false。
 * 仅 Windows（依赖 UI Automation 脚本 win/ui.ps1）。
 */
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { ToolError } from './lib/errors.js'
import { resolveConfig } from './lib/config.js'
import { createUiBridge } from './lib/ui-bridge.js'
import { createSender, parseTarget } from './lib/send.js'
import { createStickers } from './lib/stickers.js'
import { createTts } from './lib/tts.js'

export const name = 'qq-send'
// 只要 tools：这个插件不碰宿主的消息、记忆或 UI
export const inject = ['tools']

// 宿主的 defineTool（可选 peer）。宿主没装这个包时直接用裸对象注册；其它导入错误一律抛出。
const hostTools = await import('@deepseek-ai/dsh-tools').catch((error) => {
  if (error?.code === 'ERR_MODULE_NOT_FOUND') return undefined
  throw error
})
const defineTool = hostTools?.defineTool ?? ((spec) => spec)

const pluginDir = dirname(fileURLToPath(import.meta.url))

/** 插件的家目录：优先宿主给的 dshHomePath（可能是函数，也可能是字符串），缺失则报错 */
function homeOf(ctx) {
  const value = ctx?.get?.('dshHomePath')
  let base
  if (typeof value === 'function') base = value('qq-send')
  else if (typeof value === 'string' && value !== '') base = join(value, 'qq-send')
  if (typeof base !== 'string' || base === '') {
    throw new Error('宿主没有提供 dshHomePath，无法确定插件数据目录（qq-send）')
  }
  mkdirSync(base, { recursive: true })
  return base
}

const textOutput = {
  schema: { type: 'object', properties: {}, additionalProperties: true },
  render: (_args, value) => [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    },
  ],
}

/** 宿主只吃无损 JSON：函数、循环引用会报错，这里统一转一遍 */
function plain(value) {
  if (value === undefined || value === null || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value))
}

const chatParams = {
  chat_kind: { type: 'string', description: '聊天类型：group（群）或 private（好友）' },
  chat_name: { type: 'string', description: 'QQ 界面上显示的群名或好友昵称（不是 QQ 号）' },
}

export function apply(ctx, config) {
  const home = homeOf(ctx)
  const cfg = resolveConfig(config, home)

  const log = (event, detail) => ctx.logger?.info?.(`qq-send ${event} ${JSON.stringify(detail)}`)

  const bridge = createUiBridge({
    psPath: cfg.psPath,
    scriptPath: join(pluginDir, 'win', 'ui.ps1'),
    timeoutMs: cfg.uiTimeoutMs,
    log,
  })
  const stickers = createStickers({ dir: join(cfg.dataDir, 'stickers'), limit: cfg.stickerLimit })
  const tts = createTts({
    url: cfg.ttsUrl,
    lang: cfg.ttsLang,
    timeoutMs: cfg.ttsTimeoutMs,
    maxChars: cfg.ttsMaxChars,
    dir: join(cfg.dataDir, 'voice'),
  })
  const sender = createSender({ bridge, stickers, tts })

  const specs = [
    {
      name: 'qq_send_message',
      description:
        '在 QQ 界面里给指定群或好友发文字和/或图片（仅本机绝对路径）。texts 每项一个气泡；图片附在最后一个气泡。返回 verified:false，表示没有核对是否真的发出。',
      parameters: {
        ...chatParams,
        text: { type: 'string', description: '一条文字' },
        texts: { type: 'array', description: '多条短句，每项一个气泡（最多 5 条，每条 ≤2000 字）' },
        images: { type: 'array', description: '本机图片绝对路径数组（最多 9 张，不接受 URL）' },
      },
      run: (args) => sender.sendMessage({ chat: parseTarget(args.chat_kind, args.chat_name), text: args.text, texts: args.texts, images: args.images }),
    },
    {
      name: 'qq_send_file',
      description: '通过 QQ 的「文件」按钮发送一个本机文件。',
      parameters: { ...chatParams, path: { type: 'string', description: '本机文件绝对路径' } },
      run: (args) => sender.sendFile({ chat: parseTarget(args.chat_kind, args.chat_name), path: args.path }),
    },
    {
      name: 'qq_send_voice',
      description: '把一段文字经远程 TTS 服务合成为语音，再以语音消息发出。需要先配置 ttsUrl，否则直接报错。',
      parameters: {
        ...chatParams,
        text: { type: 'string', description: '要念出来的文字（建议一句话）' },
        lang: { type: 'string', description: '语言代码，省略则用配置里的 ttsLang' },
      },
      run: (args) => sender.sendVoice({ chat: parseTarget(args.chat_kind, args.chat_name), text: args.text, lang: args.lang }),
    },
    {
      name: 'qq_send_sticker',
      description: '发一个已收藏的表情包（独占一个气泡）。sticker 填编号、id 或描述关键词。',
      parameters: { ...chatParams, sticker: { type: 'string', description: '编号、id 或描述关键词' } },
      run: (args) => sender.sendSticker({ chat: parseTarget(args.chat_kind, args.chat_name), sticker: args.sticker }),
    },
    {
      name: 'qq_list_stickers',
      description: '列出已收藏的表情包（编号 + 描述）。',
      parameters: {},
      run: () => ({ ok: true, items: stickers.list().map((item, index) => ({ no: index + 1, id: item.id, description: item.description })) }),
    },
    {
      name: 'qq_add_sticker',
      description: '把一个本机图片收藏为表情包，并写上描述（画面、情绪、场景、文字）。',
      parameters: {
        path: { type: 'string', description: '本机图片绝对路径' },
        description: { type: 'string', description: '画面、情绪、场景、文字（无则填无）' },
      },
      run: (args) => {
        const file = checkStickerFile(args.path)
        return { ok: true, ...stickers.add(file, args.description) }
      },
    },
    {
      name: 'qq_note_sticker',
      description: '修改已收藏表情包的描述。',
      parameters: {
        sticker: { type: 'string', description: '编号、id 或描述关键词' },
        description: { type: 'string', description: '新的描述' },
      },
      run: (args) => ({ ok: true, ...stickers.note(args.sticker, args.description) }),
    },
    {
      name: 'qq_remove_sticker',
      description: '删除一个已收藏的表情包（连同文件一起删）。',
      parameters: { sticker: { type: 'string', description: '编号、id 或描述关键词' } },
      run: (args) => ({ ok: true, ...stickers.remove(args.sticker) }),
    },
    {
      name: 'qq_current_chat',
      description: '看 QQ 当前打开的聊天（界面上显示的名字），发消息前可用来核对目标。',
      parameters: {},
      run: () => sender.currentChat(),
    },
  ]

  for (const spec of specs) {
    ctx.tools.register(
      defineTool({
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters,
        output: textOutput,
        async execute(args) {
          try {
            return plain(await spec.run(args ?? {}))
          } catch (error) {
            // 预期内的失败返回给模型；其它异常原样抛出，绝不吞掉
            if (error instanceof ToolError) return { ok: false, error: error.message }
            throw error
          }
        },
      }),
    )
  }
  log('registered', { tools: specs.map((spec) => spec.name) })
}

function checkStickerFile(path) {
  if (typeof path !== 'string' || path.trim() === '') throw new ToolError('path 不能为空')
  return path
}
