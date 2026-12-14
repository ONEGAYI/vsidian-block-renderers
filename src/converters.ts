import type { ExecutionJob, ExecutionResult, ReferenceRead } from 'vsidian-addon-sdk'
import { resolveAppearance, withTikzAppearance, type Palette } from './appearance.mjs'
import { externalFiles, prepareFiles } from './dependencies'
import { hostWorker } from './hostWorker'
import { messages } from './messages'
import { compile } from './portable'
import { ids, programs, resolveAliases, types, type Preferences, type Snapshot, type Type } from './renderers'
import { readEngine, type Reader, type Runtime } from './runtime'
import { portableImage, SvgFailure } from './svg'
import { snapshotInputs, systemJob, systemOutput } from './system'
import { dependencyError, type DependencyLookup } from './tikzDiagnostics'
import { prepareTikz, sourceLimit, systemDocument } from './tikzInput.mjs'
import { describeError, renderWaveDrom } from './wavedrom'

// 只消费 export-converters 的围栏预检、转换和释放；不从 notePath 反查任何文件。
interface Output {
  read(reference: string): Promise<ReferenceRead>
  run(job: ExecutionJob): Promise<ExecutionResult>
}
interface Request {
  target: { kind: 'code-fence'; source: string }
  theme: 'light' | 'dark'
  format: 'svg'
  output?: Output
}
type Result = { ok: true; format: 'svg'; bytes: Uint8Array; alt: string } | { ok: false; reason: string }
interface Declaration {
  id: Type
  title: string
  kind: 'code-fence'
  languages: string[]
  formats: ['svg']
  preflight(request: Request, signal: AbortSignal): { reads?: string[]; tools?: readonly string[] }
  createSession(signal: AbortSignal): {
    convert(request: Request, signal: AbortSignal): Promise<Result>
    dispose(): void
  }
}
export interface ExportConverters {
  supportsPreflight?: true
  register(declaration: Declaration): { dispose(): void }
}

function runtimeStatusKey(status?: Runtime['status']): keyof typeof messages {
  switch (status) {
    case 'invalid': return 'invalidPack'
    case 'incompatible': return 'incompatible'
    case 'inaccessible': return 'inaccessible'
    case 'checking': return 'checking'
    default: return 'missing'
  }
}

function systemPlan(code: string, preamble: string, palette: Palette) {
  const input = prepareTikz(code, preamble)
  return externalFiles(systemDocument(withTikzAppearance(input, palette)))
}

function converter(
  id: Type, languages: string[], prefs: Preferences, snapshot: () => Snapshot, reader: Reader | undefined, zh: boolean,
  dependency?: DependencyLookup,
): Declaration {
  const { name } = types[id]
  const { tikz } = prefs
  const palette = (request: Request) => resolveAppearance(prefs[id].appearance, request.theme)
  const fail = (key: keyof typeof messages) => ({ ok: false as const, reason: messages[key][zh ? 'zh-cn' : 'en'] })
  const ok = (svg: string): Result => ({ ok: true, format: 'svg', bytes: new TextEncoder().encode(svg), alt: name })

  async function render(request: Request, signal: AbortSignal): Promise<Result> {
    const { target, output } = request
    if (target.kind !== 'code-fence' || !output || request.format !== 'svg') return fail('updateHost')
    const code = target.source
    const colors = palette(request)
    if (id === 'wavedrom') return ok(renderWaveDrom(code, colors))
    if (code.length > sourceLimit) return fail('sourceTooLong')
    if (tikz.engine === 'system') {
      const { files, document } = systemPlan(code, tikz.systemPreamble, colors)
      const result = await prepareFiles(files, new Map(), ref => output.read(ref), signal)
      if (!('inputs' in result)) return fail(result.status === 'not-found' ? 'readMissing' :
        result.status === 'denied' || result.status === 'permission-required' ? 'readDenied' :
        result.status === 'too-large' ? 'readLarge' : 'readFailed')
      signal.throwIfAborted()
      const job = systemJob(document, snapshotInputs(result.inputs, result.files))
      const run = await output.run(job)
      signal.throwIfAborted()
      switch (run.status) {
        case 'ok': return ok(systemOutput(run, colors).svg)
        case 'permission-required':
        case 'denied': return fail('denied')
        case 'timeout':
        case 'restricted': return fail(run.status)
        case 'too-large': return fail('readLarge')
        case 'unavailable':
        case 'unconfigured': return fail('toolUnavailable')
        default: {
          const message = await dependencyError(run, dependency)
          return message ? { ok: false, reason: message(zh) } : fail('failed')
        }
      }
    }
    const input = withTikzAppearance(prepareTikz(code, tikz.portablePreamble), colors)
    if (input.kind === 'document') return fail('document')
    const runtime = snapshot().runtime
    if (!reader || runtime?.status !== 'ready' || !runtime.version) return fail(runtimeStatusKey(runtime?.status))
    const engine = await readEngine(reader, runtime.version)
    if (!engine) return fail('inaccessible')
    const svg = await compile(engine, input, signal, hostWorker)
    return ok(portableImage(svg, engine.fonts, colors))
  }

  return {
    id, title: name, kind: 'code-fence', languages, formats: ['svg'],
    preflight(request, signal) {
      const code = request.target.source
      if (signal.aborted || id !== 'tikz' || tikz.engine !== 'system' || code.length > sourceLimit) return {}
      const { files } = systemPlan(code, tikz.systemPreamble, palette(request))
      return { reads: [...files.keys()], tools: programs }
    },
    createSession(session) {
      const running = new Set<AbortController>()
      let closed = false
      function dispose() {
        closed = true
        for (const task of running) task.abort()
        session.removeEventListener('abort', dispose)
      }
      session.addEventListener('abort', dispose, { once: true })
      return {
        dispose,
        async convert(request, signal) {
          if (closed || session.aborted || signal.aborted) return fail('cancelled')
          // Node 18.15 没有 AbortSignal.any。单图超时不应终止整批，整批取消应停止所有 Worker。
          const task = new AbortController()
          running.add(task)
          const stop = () => task.abort()
          signal.addEventListener('abort', stop, { once: true })
          try {
            const result = await render(request, task.signal)
            return task.signal.aborted ? fail('cancelled') : result
          } catch (error) {
            if (task.signal.aborted) return fail('cancelled')
            if (id === 'wavedrom') return { ok: false, reason: describeError(error, zh) }
            if (error instanceof SvgFailure) return { ok: false, reason: error.describe(tikz.engine, zh) }
            return fail(error === 'timeout' ? 'timeout' : 'failed')
          } finally {
            signal.removeEventListener('abort', stop)
            running.delete(task)
          }
        },
      }
    },
  }
}

export function registerConverters(api: ExportConverters, snapshot: () => Snapshot, reader: Reader | undefined,
  zh: boolean, dependency?: DependencyLookup) {
  const active = new Map<Type, { options: string; handle: { dispose(): void } }>()
  function update() {
    const { effective } = snapshot()
    const { engine, systemPreamble, portablePreamble } = effective.tikz
    const tikz = [engine, engine === 'system' ? systemPreamble : portablePreamble]
    for (const id of ids) {
      const before = active.get(id)
      const { aliases } = resolveAliases(id, effective)
      const languages = [id, ...aliases.map(alias => alias.toLowerCase())]
      const { enabled, appearance } = effective[id]
      // 注销会使已有的预检失效。正文宽度、另一条引擎的导言区不参与出图。
      const options = JSON.stringify([languages, appearance, id === 'tikz' && tikz])
      if (enabled && before?.options === options) continue
      before?.handle.dispose()
      active.delete(id)
      if (!enabled) continue
      // 每个注册固定本代的引擎、导言区和有效别名，避免预检后换一套编译参数。
      const handle = api.register(converter(id, languages, effective, snapshot, reader, zh, dependency))
      active.set(id, { options, handle })
    }
  }
  update()
  return {
    update,
    dispose() {
      for (const { handle } of active.values()) handle.dispose()
      active.clear()
    },
  }
}
