import type { EditorSdk, ExecutionInput, ExecutionJob, ExecutionResult, Source } from 'vsidian-addon-sdk'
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
  const subscription = references.onDidInvalidate(source, invalidate)
  signal.addEventListener('abort', () => subscription.dispose(), { once: true })
  const document = systemDocument(input)
  const job = systemJob(document)
  return async (event?: Event) => {
    const result = await execution.run(source, job, { signal, event })
    return { document, result }
  }
}

export function systemOutput(result: Extract<ExecutionResult, { status: 'ok' }>, palette: Palette) {
  const file = result.outputs.find(output => output.name === 'out.svg')
  if (!file) throw Error()
  return systemImage(new TextDecoder('utf-8', { fatal: true }).decode(file.bytes), palette)
}
