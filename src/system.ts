import type { EditorSdk, ExecutionInput, ExecutionJob, ExecutionResult, Source } from 'vsidian-addon-sdk'
import { externalFiles, prepareFiles } from './dependencies'
import { systemImage } from './svg'
import type { Palette } from './appearance.mjs'
import { systemDocument, type TikzInput } from './tikzInput.mjs'

// 只有主文件和经平台授权的输入进入作业。工具路径、参数和安装清单均由宿主掌握。
export function systemJob(document: TikzInput, inputs: readonly ExecutionInput[] = []): ExecutionJob {
  return {
    inputs: [{ name: 'main.tex', text: document.source }, ...inputs],
    steps: [{ tool: 'xelatex', outputs: ['main.xdv'] }, { tool: 'dvisvgm', outputs: ['out.svg'] }],
  }
}

// 每次挂载持有原始来源和取消信号。手势不能跨 await；运行结果与实际写入的文档
// 一起交给调用方，以便将 main.tex 的诊断定位回围栏、导言区或自动插入的行。
export function systemRunner(
  registry: EditorSdk['renderers'], source: Source, input: TikzInput, signal: AbortSignal, invalidate: () => void,
) {
  const { execution, references } = registry ?? {}
  if (!execution || !references) return
  const { document, files } = externalFiles(systemDocument(input))
  // 仅在这一轮授权尚未完成时保留 request 返回的快照。
  const snapshots = new Map<string, Uint8Array>()
  const subscription = references.onDidInvalidate(source, invalidate)
  let pending: string | undefined
  let job = files.size ? undefined : systemJob(document)
  function clear() {
    if (files.size) job = undefined
    snapshots.clear()
  }
  signal.addEventListener('abort', () => { subscription.dispose(); clear() }, { once: true })

  const run = async (event?: Event): Promise<ExecutionResult> => {
    if (signal.aborted) return { status: 'expired', diagnostics: [] }
    if (pending && event) {
      const reference = pending
      const read = await references.request(source, reference, event)
      if (signal.aborted) return { status: 'expired', diagnostics: [] }
      if (read.status !== 'allowed') return { status: read.status, reference, diagnostics: [] }
      snapshots.set(reference, read.bytes)
      pending = undefined
      job = undefined
    }
    if (!job) {
      const prepared = await prepareFiles(files, snapshots, references, source, signal)
      if (!('inputs' in prepared)) return { ...prepared, diagnostics: [] }
      if (signal.aborted) return { status: 'expired', diagnostics: [] }
      job = systemJob(document, prepared.inputs)
      event = undefined // 手势不跨 await；读取和执行必须分别获准
    }
    return execution.run(source, job, { signal, event })
  }

  return async (event?: Event) => {
    try {
      const result = await run(event)
      pending = 'reference' in result ? result.reference : undefined
      // 程序确认取消后允许再次点击，但绝不沿用上一次的临时读取授权。
      const retryProgram = (result.status === 'denied' || result.status === 'cancelled') && !pending && !snapshots.size
      if (result.status !== 'permission-required' && !retryProgram) clear()
      return { document, result }
    } catch (error) {
      clear()
      throw error
    }
  }
}

export function systemOutput(result: Extract<ExecutionResult, { status: 'ok' }>, palette: Palette) {
  const file = result.outputs.find(output => output.name === 'out.svg')
  if (!file) throw Error()
  return systemImage(new TextDecoder('utf-8', { fatal: true }).decode(file.bytes), palette)
}
