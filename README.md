# dsh-qq-send

DSH 插件：通过本机 **QQ（NTQQ）客户端界面**给群或好友发消息、文件、语音和表情包，以 MCP 工具的形式提供给 AI 使用。

- **只发送，不读取**：不读取聊天记录、不解密数据库、不提权。因此发送结果一律标注 `verified: false`，表示没有核对消息是否真的发出。
- **仅 Windows**：发送靠 UI Automation 脚本 `win/ui.ps1` 操作 QQ 窗口。
- **语音可选**：语音只走远程 TTS 服务（`ttsUrl`），不配置就不能发语音，并明确报错。

## 风险提示

发送是通过模拟鼠标键盘操作 QQ 客户端完成的：

- 发送期间会抢占前台窗口、移动鼠标、敲键盘，**发送时请不要同时操作电脑**。
- 这类 UI 自动化可能违反腾讯 QQ 的服务条款，存在账号风险。使用由你自行负责。

## 要求

- Windows 10/11，已登录的 NTQQ 客户端，主窗口可见（不要最小化）。
- Node.js ≥ 20（DSH 宿主自带即可）。
- 可选：一个兼容 `POST {ttsUrl}/tts`（请求 `{ text, lang }`，返回 WAV）的 TTS 服务。

## 安装

```bash
dsh plugin --profile <你的 profile> add dsh-qq-send
```

然后在 profile 的 `dsh.profile.bundles` 里列出 `dsh-qq-send`。

## 配置

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `psPath` | `powershell.exe` | 运行 `ui.ps1` 的 PowerShell |
| `uiTimeoutMs` | `30000` | 单个界面操作的超时（1000~300000） |
| `ttsUrl` | `""` | 远程 TTS 服务地址；留空则不能发语音 |
| `ttsLang` | `ja` | 默认语言代码 |
| `ttsTimeoutMs` | `30000` | 语音合成超时 |
| `ttsMaxChars` | `300` | 单次语音最多字数（1~2000） |
| `stickerLimit` | `30` | 表情包库容量（1~500） |
| `dataDir` | `""` | 数据目录；留空则用插件家目录下的 `data` |

字段未写时使用上表默认值；字段写了但类型或范围不对，插件启动时直接报错，不会悄悄换成默认值。

## 工具

聊天由 `chat_kind`（`group` 群 / `private` 好友）和 `chat_name`（QQ 界面上显示的群名或好友昵称，**不是 QQ 号**）指定。

| 工具 | 作用 |
| --- | --- |
| `qq_send_message` | 发文字（`text` 或 `texts`，多个气泡）和/或图片（本机绝对路径，最多 9 张） |
| `qq_send_file` | 通过 QQ 的「文件」按钮发本机文件 |
| `qq_send_voice` | 文字经 TTS 合成后以语音消息发出（需要 `ttsUrl`） |
| `qq_send_sticker` | 发一个已收藏的表情包 |
| `qq_list_stickers` | 列出表情包（编号 + 描述） |
| `qq_add_sticker` | 把本机图片收藏为表情包并写描述 |
| `qq_note_sticker` | 修改表情包描述 |
| `qq_remove_sticker` | 删除表情包（连同文件） |
| `qq_current_chat` | 看 QQ 当前打开的聊天，发消息前用来核对目标 |

参数错误、界面找不到、服务未配置等预期内的失败，返回 `{ ok: false, error }`；其它异常原样抛出。

## 限制

- 不支持 `@` 某人、引用回复、查历史消息、查 QQ 号、从聊天里收藏表情包，这些都需要读取消息，本插件不做。
- 图片只接受本机文件，不接受 URL。
- 文字每条最多 2000 字，一次最多 5 个气泡。

## 开发

```bash
npm test
```

测试不依赖 QQ 或 PowerShell：界面桥用假进程验证协议，TTS 用假 fetch，表情包库用临时目录。

## 许可

MIT
