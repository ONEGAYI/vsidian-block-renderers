import type { Engine } from './runtime'
import { inputOrigin, type TikzInput } from './tikzInput.mjs'
import { TexFailure } from './tikzDiagnostics'

interface Reply {
  type: string; id: number; svg: string; firstError?: string; message: string
  line?: number; bodyLine?: number; log?: string[]
}

export type SpawnWorker = (code: string, message: (reply: Reply) => void, fail: () => void) => {
  postMessage(data: unknown): void
  terminate(): void
}

const browserWorker: SpawnWorker = (code, message, fail) => {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  try {
    const worker = new Worker(url)
    worker.onerror = e => { e.preventDefault(); fail() }
    worker.onmessageerror = fail
    worker.onmessage = ({ data }) => message(data)
    return worker
  } finally {
    URL.revokeObjectURL(url)
  }
}

// 每个 Worker 独占一个 WASM 堆。单图完成、取消或超时即销毁。
export function compile(
  engine: Engine, input: TikzInput, signal: AbortSignal, spawn: SpawnWorker = browserWorker,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted || input.kind === 'document') return reject()
    const abort = () => finish()
    const worker = spawn(engine.worker, receive, abort)
    const timer = setTimeout(() => finish(undefined, 'timeout'), 12000)
    function finish(svg?: string, reason?: 'timeout' | TexFailure) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
      if (svg) resolve(svg)
      else reject(reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    function receive(data: Reply) {
      if (data.type === 'ready') {
        worker.postMessage({ type: 'render', id: 1, source: input.source, options: { wrap: 'never', captureLog: true } })
      } else if (data.type === 'error' || data.type === 'ok' && data.firstError) {
        // nonstopmode 可能带着宏包错误给出缺了一部分的 SVG，不能当作成功。
        const origin = data.bodyLine ? inputOrigin(input, data.line, data.bodyLine) : undefined
        finish(undefined, new TexFailure(data.firstError ?? data.message, data.log ?? [], origin))
      } else if (data.type === 'ok' && data.id === 1) finish(data.svg)
    }
    try {
      worker.postMessage({ type: 'boot', assets: engine.assets })
    } catch {
      finish()
    }
  })
}
