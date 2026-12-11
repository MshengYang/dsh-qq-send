// 测试用假界面脚本：协议与 win/ui.ps1 相同（启动发 ready，每行一个作业，逐行回结果）
import { createInterface } from 'node:readline'

process.stdout.write(JSON.stringify({ ready: true }) + '\n')

createInterface({ input: process.stdin }).on('line', (line) => {
  const job = JSON.parse(line)
  if (job.op === 'hang') return // 不回结果，用来测超时
  if (job.op === 'fail') {
    process.stdout.write(JSON.stringify({ id: job.id, ok: false, error: 'boom' }) + '\n')
    return
  }
  process.stdout.write(JSON.stringify({ id: job.id, ok: true, echo: job.op, chat: job.chat?.name ?? null }) + '\n')
})
