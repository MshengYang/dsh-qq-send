import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { ToolError } from './errors.js'

/**
 * 与 win/ui.ps1 的常驻进程通信：每行一个 JSON 作业（带 id），脚本逐行回一个 JSON 结果。
 * 作业串行执行（同一时间只有一个界面操作），超时则结束进程，下次作业重新拉起。
 *
 * @param {object} opts
 * @param {string} opts.psPath        PowerShell 可执行文件
 * @param {string} opts.scriptPath    ui.ps1 绝对路径
 * @param {number} opts.timeoutMs     单个作业超时
 * @param {(script: string) => string[]} [opts.buildArgs]  启动参数（测试时可换成别的脚本）
 * @param {typeof spawn} [opts.spawnFn]  进程启动函数（测试注入）
 * @param {(event: string, detail: object) => void} [opts.log]
 */
export function createUiBridge({
  psPath,
  scriptPath,
  timeoutMs,
  buildArgs = (script) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
  spawnFn = spawn,
  log = () => {},
}) {
  let child
  let pending
  let nextId = 0
  let queue = Promise.resolve()
  let stderrTail = ''

  /** 只拒绝「属于这个进程」的待处理作业：旧进程的 close 事件可能晚于新作业登记 */
  function failPending(proc, error) {
    if (pending === undefined || pending.proc !== proc) return
    const current = pending
    pending = undefined
    current.reject(error)
  }

  function start() {
    const proc = spawnFn(psPath, buildArgs(scriptPath), { windowsHide: true })
    child = proc
    proc.stdout.setEncoding('utf8')
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk).slice(-2000)
    })
    proc.on('error', (error) => {
      if (child === proc) child = undefined
      failPending(proc, new Error(`界面脚本启动失败：${error.message}`))
    })
    proc.stdin.on('error', (error) => log('ui.stdin_failed', { message: error.message }))
    createInterface({ input: proc.stdout }).on('line', (line) => onLine(proc, line))
    proc.on('close', (code, signal) => {
      if (child === proc) child = undefined
      failPending(proc, new Error(`界面脚本进程退出（exit ${code}${signal ? `, ${signal}` : ''}）：${stderrTail.slice(-300)}`.trim()))
    })
    return proc
  }

  function onLine(proc, line) {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      log('ui.stray_output', { line: line.slice(0, 200) })
      return
    }
    if (message.ready === true) {
      log('ui.started', {})
      return
    }
    if (pending !== undefined && pending.proc === proc && message.id === pending.id) {
      const current = pending
      pending = undefined
      current.resolve(message)
      return
    }
    log('ui.unexpected_result', { id: message.id, pending: pending?.id })
  }

  function once(job) {
    const proc = child ?? start()
    const id = ++nextId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pending === undefined || pending.id !== id) return
        pending = undefined
        // 立即断开引用：否则下一个作业会拿到已被杀掉的进程，写进去后才收到 close 事件
        if (child === proc) child = undefined
        proc.kill()
        reject(new Error(`界面操作 ${timeoutMs / 1000} 秒没有结果，已结束界面脚本进程`))
      }, timeoutMs)
      pending = {
        id,
        proc,
        resolve: (result) => {
          clearTimeout(timer)
          resolve(result)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      }
      proc.stdin.write(JSON.stringify({ ...job, id }) + '\n')
    }).then((result) => {
      if (result.ok !== true) {
        throw new ToolError(`操作 QQ 界面失败：${result.error ?? '未知原因'}`)
      }
      return result
    })
  }

  return {
    /** @param {{ op: string } & Record<string, unknown>} job */
    run(job) {
      const next = queue.then(() => once(job))
      queue = next.catch(() => {})
      return next
    },
    /** 结束常驻进程（卸载插件时调用） */
    close() {
      if (child !== undefined) child.kill()
      child = undefined
    },
  }
}
