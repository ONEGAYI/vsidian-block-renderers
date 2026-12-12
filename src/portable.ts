import type { Engine } from './runtime'
import { inputOrigin, type TikzInput, type Origin } from './tikzInput.mjs'

export interface TexFailure {
  message: string
  log: string[]
  origin?: Origin
}

// 每个 Worker 独占一个 WASM 堆。由页面串行调度，单图完成、取消或超时即销毁。
export function compile(engine: Engine, input: TikzInput, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted || input.kind === 'document') return reject()
    const url = URL.createObjectURL(new Blob([engine.worker], { type: 'text/javascript' }))
    let worker: Worker
    try {
      worker = new Worker(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    const abort = () => finish()
    const timer = setTimeout(() => finish(undefined, 'timeout'), 12000)
    function finish(svg?: string, reason?: 'timeout' | TexFailure) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
      if (svg) resolve(svg)
      else reject(reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = e => { e.preventDefault(); finish() }
    worker.onmessageerror = abort
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        worker.postMessage({ type: 'render', id: 1, source: input.source, options: { wrap: 'never', captureLog: true } })
      } else if (data.type === 'error' || data.type === 'ok' && data.firstError) {
        // nonstopmode 可能带着宏包错误给出缺了一部分的 SVG，不能当作成功。
        finish(undefined, {
          message: data.firstError ?? data.message,
          log: data.log,
          origin: data.bodyLine ? inputOrigin(input, data.line, data.bodyLine) : undefined,
        })
      } else if (data.type === 'ok' && data.id === 1) finish(data.svg)
    }
    try {
      worker.postMessage({ type: 'boot', assets: engine.assets })
    } catch {
      finish()
    }
  })
}
