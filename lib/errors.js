/**
 * 预期内的失败（参数不对、界面找不到、服务未配置等）。
 * 工具层把它转成 { ok: false, error } 返回给模型；其它异常一律原样抛出，不吞。
 */
export class ToolError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ToolError'
  }
}
