import type { DependencyChange, EditorSdk, ExecutionInput, ExecutionJob, ExecutionResult, Source } from 'vsidian-addon-sdk'
import { externalFiles, prepareFiles, trackFiles } from './dependencies'
import type { CacheEntry } from './renderCache'
import { programs } from './renderers'
import { SvgFailure, systemImage } from './svg'
import type { Palette } from './appearance.mjs'
import { systemDocument, type TikzInput } from './tikzInput.mjs'

export type GetCache = (signal: AbortSignal, engineKey: string, files: ReadonlyMap<string, Uint8Array>) =>
  Promise<CacheEntry | undefined>
type Result = (ExecutionResult & { cache?: CacheEntry }) | { status: 'ok'; cached: string }

// 只有主文件和经平台授权的输入进入作业。工具路径、参数和安装清单均由宿主掌握。
export function systemJob(document: TikzInput, inputs: readonly ExecutionInput[] = []): ExecutionJob {
  return {
    inputs: [{ name: 'main.tex', text: document.source }, ...inputs],
    steps: [{ tool: 'xelatex', outputs: ['main.xdv'] }, { tool: 'dvisvgm', outputs: ['out.svg'] }],
  }
}

// 缓存和批量导出均以本次获准的快照为准，避免核验之后按路径再读出新内容。
export function snapshotInputs(inputs: readonly ExecutionInput[], contents: ReadonlyMap<string, Uint8Array>) {
  return inputs.map(item => 'reference' in item
    ? { name: item.name, bytes: contents.get(item.reference)! } : item)
}

// 每次挂载持有原始来源和取消信号。手势不能跨 await；运行结果与实际写入的文档
// 一起交给调用方，以便将 main.tex 的诊断定位回围栏、导言区或自动插入的行。
export function systemRunner(
  registry: EditorSdk['renderers'], source: Source, input: TikzInput, signal: AbortSignal, invalidate: () => void,
  changed?: (path: string, event: DependencyChange) => void,
  lookup?: GetCache,
) {
  const { execution, references } = registry ?? {}
  if (!execution || !references) return
  const { document, files } = externalFiles(systemDocument(input))
  // 仅在这一轮授权尚未完成时保留 request 返回的快照。
  const snapshots = new Map<string, Uint8Array>()
  const subscription = references.onDidInvalidate(source, invalidate)
  let pending: string | undefined
  let job = files.size ? undefined : systemJob(document)
  let contents = new Map<string, Uint8Array>()
  let reusable = true
  function clear() {
    if (files.size) job = undefined
    contents.clear()
    snapshots.clear()
  }
  let attempt = new AbortController()
  const tracking = changed && trackFiles(references, source, signal, (path, change) => {
    attempt.abort()
    clear()
    pending = undefined
    attempt = new AbortController()
    changed(path, change)
  })
  signal.addEventListener('abort', () => {
    attempt.abort()
    subscription.dispose()
    clear()
  }, { once: true })

  const run = async (signal: AbortSignal, event?: Event): Promise<Result> => {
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
      const prepared = await prepareFiles(files, snapshots, path => references.read(source, path), signal, tracking)
      if (!('inputs' in prepared)) return { ...prepared, diagnostics: [] }
      if (signal.aborted) return { status: 'expired', diagnostics: [] }
      job = systemJob(document, prepared.inputs)
      contents = prepared.files
      reusable = prepared.reusable
      event = undefined // 手势不跨 await；读取和执行必须分别获准
    }
    if (!lookup || !reusable || !references.cachePartition) return execution.run(source, job, { signal, event })

    // 无手势时才可先 await。仅查询成功且能识别当前整条工具链才查缓存。
    let entry: CacheEntry | undefined
    let engineKey: string | undefined
    if (!event) {
      const query = await execution.query(source, programs)
      if (signal.aborted) return { status: 'expired', diagnostics: [] }
      if (query.status !== 'allowed') return { ...query, diagnostics: [] }
      engineKey = query.engineKey
      if (engineKey) entry = await lookup(signal, engineKey, contents)
      if (signal.aborted) return { status: 'expired', diagnostics: [] }
      if (entry?.svg) return { status: 'ok', cached: entry.svg }
    }
    const inputs = snapshotInputs(job.inputs, contents)
    const result = await execution.run(source, { ...job, inputs }, { signal, event })
    if (signal.aborted || result.status !== 'ok' || !result.engineKey) return result
    // 本轮主动确认了持久执行权时，真实的程序身份直到成功执行后才可得。
    if (result.engineKey !== engineKey) entry = await lookup(signal, result.engineKey, contents)
    return { ...result, cache: entry }
  }

  return async (event?: Event) => {
    const { signal: request } = attempt
    try {
      const result = await run(request, event)
      if (request.aborted) return { document, result, request }
      pending = 'reference' in result ? result.reference : undefined
      // 程序确认取消后允许再次点击，但绝不沿用上一次的临时读取授权。
      const retryProgram = (result.status === 'denied' || result.status === 'cancelled') && !pending && !snapshots.size
      if (result.status !== 'permission-required' && !retryProgram) clear()
      return { document, result, request }
    } catch (error) {
      if (request.aborted) return { document, result: { status: 'expired' as const, diagnostics: [] }, request }
      clear()
      throw error
    }
  }
}

export function systemOutput(result: Extract<Result, { status: 'ok' }>, palette: Palette): { svg: string; save?: () => void } {
  if ('cached' in result) return { svg: systemImage(result.cached, palette) }
  const file = result.outputs.find(output => output.name === 'out.svg')
  if (!file) throw new SvgFailure('output')
  let raw: string
  try { raw = new TextDecoder('utf-8', { fatal: true }).decode(file.bytes) }
  catch { throw new SvgFailure('encoding') }
  const svg = systemImage(raw, palette)
  // 正文在图片实际解码后才提交缓存。只捕获原始 SVG，不保留 XDV 或编译日志。
  const { cache } = result
  return { svg, save: cache && (() => cache.save(raw)) }
}
