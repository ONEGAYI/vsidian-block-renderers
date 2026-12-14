import type { EditorSdk, ExecutionFailure, ExecutionResult, MountContext, Renderer, Source } from 'vsidian-addon-sdk'
import { showFailure, type EditorLabels } from './diagnostics'
import { messages } from './messages'
import { compile } from './portable'
import { lookup } from './renderCache'
import { portableImage, SvgFailure } from './svg'
import { prepareTikz, sourceLimit, type TikzInput } from './tikzInput.mjs'
import { dependencyError, systemFailure, TexFailure, toolLog, type DependencyLookup } from './tikzDiagnostics'
import { systemOutput, systemRunner, type GetCache } from './system'
import { programs, type Snapshot } from './renderers'
import type { Engine, Runtime } from './runtime'
import { resolveAppearance, withTikzAppearance, type Palette } from './appearance.mjs'
import { applyWidth, diagramUrl, showDiagram } from './diagram'

type Drawing = { svg: string; save?: () => void }

// 弹窗或复制可能是第一次取图，没有正文的 load 事件可用。命中缓存时无需再次预解码。
async function snapshotSvg(output: Drawing, signal: AbortSignal): Promise<string> {
  if (output.save) {
    const image = new Image()
    image.src = diagramUrl(output.svg)
    try { await image.decode() }
    catch { throw new SvgFailure('decode') }
    signal.throwIfAborted()
    output.save()
  }
  return output.svg
}

export function createTikz(sdk: EditorSdk, labels: EditorLabels) {
  type Key = keyof typeof messages
  type Job = { code: string; ctx: MountContext; abort: AbortController; image?: HTMLImageElement }
  const chinese = () => sdk.locale?.get().startsWith('zh') ?? false
  const check: DependencyLookup = async query => {
    const reply = await sdk.channel.request('tikz.dependency', query)
    return reply.ok ? reply.result : 'unknown'
  }
  const text = (key: Key) => messages[key][chinese() ? 'zh-cn' : 'en']
  const fileLabel = (key: Key) => (zh: boolean) =>
    messages[key][zh ? 'zh-cn' : 'en'].replace(/[。.]$/, '') + (zh ? '：' : ': ')
  const runtimeKey = (status?: Runtime['status']): Key => {
    switch (status) {
      case 'invalid': return 'invalidPack'
      case 'incompatible': return 'incompatible'
      case 'inaccessible': return 'inaccessible'
      case 'checking': return 'checking'
      default: return 'missing'
    }
  }
  const mounted = new Map<HTMLElement, Job>()
  const snapshots = new Set<AbortController>()
  let palette: Palette = 'original'
  let state: Snapshot
  let engine: Promise<Engine | null> | undefined
  let queue = Promise.resolve()

  function action(container: HTMLElement, key: Key, click: (event: Event) => void) {
    const button = document.createElement('button')
    labels.set(container, button, messages[key])
    button.style.cssText = 'margin:4px 10px;padding:4px 10px;background:var(--vscode-button-background);' +
      'color:var(--vscode-button-foreground);border:none;border-radius:4px;cursor:pointer;font:inherit'
    button.onclick = click
    container.append(button)
  }

  function fallback(container: HTMLElement, code: string, key: Key, configure?: 'runtime' | 'system' | 'tool', withFile = false) {
    labels.clear(container)
    const source = document.createElement('pre')
    source.textContent = code
    source.style.cssText = 'text-align:left;max-width:100%;width:fit-content;margin-inline:auto;overflow-x:auto'
    const label = document.createElement('strong')
    labels.set(container, label, withFile ? fileLabel(key) : messages[key])
    container.replaceChildren(source, label)
    const nav = sdk.settingsNavigation
    if (!configure || !nav) return
    action(container, configure === 'runtime' ? 'openTikz' : 'openSystem', () => {
      if (configure === 'runtime') nav.open({ kind: 'group', key: 'tikz' }, { severity: 'warning', text: messages.install })
      else if (configure === 'system') nav.open({ kind: 'def', key: 'tikz.systemPreamble' },
        { severity: 'neutral', text: messages.document })
      else nav.open({ kind: 'def', key: 'tikz.engine' }, { severity: 'warning', text: messages[key] })
    })
  }

  function failed(container: HTMLElement, { code, ctx, abort }: Job, reason: unknown, timeout = false,
    diagnostics: ExecutionResult['diagnostics'] = []) {
    if (abort.signal.aborted) return
    const retry = () => mount(container, code, ctx, true)
    const engine = state.effective.tikz.engine === 'system' ? 'system' : 'portable'
    if (reason instanceof SvgFailure) {
      const message = (zh: boolean) => reason.describe(engine, zh)
      const log = (zh: boolean) => [message(zh), ...toolLog(diagnostics)].join('\n')
      return showFailure(container, ctx, code, labels, { message, log }, retry)
    }
    const error = reason instanceof TexFailure ? reason : undefined
    const reasonText = error?.message.trim().replace(/\s+/g, ' ')
    const detail = reasonText && reasonText.length > 120 ? reasonText.slice(0, 119) + '…' : reasonText
    const message = timeout ? messages.timeout : detail
      ? { 'zh-cn': 'TikZ 绘制失败：' + detail, en: 'TikZ: ' + detail }
      : messages.failed
    const log = error?.log.join('\n') || error?.message || ((zh: boolean) => {
      if (timeout && engine === 'portable') return zh ? '便携引擎渲染超时（超过 12 秒）。' : 'Portable engine timed out (12 s).'
      const locale = zh ? 'zh-cn' : 'en'
      const detail = reason instanceof Error && reason.message ? reason.message : message[locale]
      return [messages[engine][locale] + ': ' + detail, ...toolLog(diagnostics)].join('\n')
    })
    const summary = error?.summary
    showFailure(container, ctx, code, labels, {
      message: timeout ? message : summary ?? message,
      log: summary && typeof log === 'string' ? zh => summary(zh) + '\n' + log : log,
      origin: error?.origin, highlight: error?.message,
    }, retry)
  }

  function compiling(container: HTMLElement) {
    labels.clear(container)
    labels.set(container, container, messages.compiling)
  }

  function show(container: HTMLElement, job: Job, output: Drawing,
    diagnostics?: ExecutionResult['diagnostics']) {
    labels.clear(container)
    job.image = showDiagram(container, 'TikZ', output.svg, state.effective.tikz.width,
      () => failed(container, job, new SvgFailure('decode'), false, diagnostics), output.save)
  }

  function prepare(code: string) {
    const prefs = state.effective.tikz
    const preamble = prefs.engine === 'system' ? prefs.systemPreamble : prefs.portablePreamble
    return withTikzAppearance(prepareTikz(code, preamble), palette)
  }

  function watchSource(source: Source | undefined, abort: AbortController, container?: HTMLElement) {
    const refs = sdk.renderers?.references
    if (!source || !refs?.cachePartition) return
    const sub = refs.onDidInvalidate(source, () => {
      if (abort.signal.aborted) return
      abort.abort()
      if (container) labels.clear(container)
      container?.replaceChildren()
    })
    abort.signal.addEventListener('abort', () => sub.dispose(), { once: true })
  }

  // 正文与单图取图串行使用同一条 Worker 队列，单次失败不阻塞后续绘制。
  function portableSvg(
    version: string, input: TikzInput, code: string, source: Source | undefined,
    signal: AbortSignal, target: 'image' | 'inline', refresh = false,
  ) {
    const task = queue.then(async () => {
      if (signal.aborted) return
      engine ??= sdk.channel.request('tikz.runtime', version, { timeoutMs: 25000 })
        .then(response => response.ok ? response.result as Engine | null : null)
      const bundle = await engine
      if (signal.aborted) return
      if (!bundle) {
        engine = undefined
        return
      }
      const entry = await lookup(sdk, source, signal, {
        code, input: input.source, engine: 'portable', engineVersion: version, palette,
      }, refresh)
      if (signal.aborted) return
      const raw = entry?.svg ?? await compile(bundle, input, signal)
      if (signal.aborted) return
      const svg = portableImage(raw, bundle.fonts, palette, target)
      return { svg, save: entry && !entry.svg ? () => entry.save(raw) : undefined }
    })
    queue = task.then(() => {}, () => {})
    return task
  }

  async function paint(container: HTMLElement, job: Job, version: string, input: TikzInput, refresh: boolean) {
    const { code, abort: { signal } } = job
    try {
      const output = await portableSvg(version, input, code, job.ctx.source, signal, 'image', refresh)
      if (signal.aborted) return
      if (!output) return fallback(container, code, 'inaccessible', 'runtime')
      show(container, job, output)
    } catch (reason) {
      failed(container, job, reason, reason === 'timeout')
    }
  }

  function systemCache(code: string, source: Source, input: TikzInput, refresh = false): GetCache {
    return (request, engineVersion, files) => lookup(sdk, source, request, {
      code, input: input.source, engine: 'system', engineVersion, palette, files,
    }, refresh)
  }

  function toolProblem(): Key | undefined {
    const tools = state.tools
    if (!tools) return 'updateHost'
    const tool = programs.find(name => tools[name] !== 'available')
    if (!tool) return
    if (tools[tool] === 'checking') return 'checking'
    if (tools[tool] === 'unavailable') return 'toolUnavailable'
    if (tools[tool] === 'changed') return tool === 'xelatex' ? 'xelatexChangedPrompt' : 'dvisvgmChangedPrompt'
    return tool
  }

  function system(container: HTMLElement, job: Job, input: TikzInput, refresh: boolean) {
    const { code, ctx: { source }, abort } = job
    const { signal } = abort
    const problem = toolProblem()
    if (problem) return fallback(container, code, problem,
      problem === 'checking' || problem === 'updateHost' ? undefined : 'tool')
    if (!source) return fallback(container, code, 'noSource')
    const fileFailure = (status: ExecutionFailure, path: string) => {
      const file = container.ownerDocument.createElement('bdi')
      file.style.cssText = 'margin-inline:0 8px;overflow-wrap:anywhere'
      file.textContent = path
      if (status === 'not-found' || status === 'inaccessible') {
        const missing = status === 'not-found'
        // 首次未能读取就没有订阅。手动重试和文件恢复通知一样，只做静默复查。
        return showFailure(container, job.ctx, code, labels, {
          file, message: fileLabel(missing ? 'readMissing' : 'readFailed'),
          log: messages[missing ? 'fileMissingLog' : 'fileInaccessibleLog'],
        }, () => void run())
      }
      fallback(container, code, status === 'permission-required' ? 'readRequired' :
        status === 'denied' ? 'readDenied' : status === 'too-large' ? 'readLarge' : 'readFailed', undefined, true)
      container.append(file)
      if (status === 'permission-required' || status === 'denied') action(container, 'approveRead', run)
    }
    const execute = systemRunner(sdk.renderers, source, input, signal, () => {
      if (signal.aborted) return
      abort.abort()
      fallback(container, code, 'execution')
    }, (path, { visible, kind }) => {
      if (!visible) {
        labels.clear(container)
        container.textContent = code
      } else if (kind === 'changed') void run()
      else fileFailure(kind === 'deleted' ? 'not-found' : 'inaccessible', path)
    }, systemCache(code, source, input, refresh))
    if (!execute) return fallback(container, code, 'updateHost')
    const run = async (event?: Event) => {
      if (signal.aborted) return
      let diagnostics: ExecutionResult['diagnostics'] = []
      try {
        // 先同步交出本次真实手势，再替换按钮；初次装载和设置变更只走静默请求。
        const pending = execute(event)
        compiling(container)
        const { result, document, request } = await pending
        if (request.aborted) return
        if ('diagnostics' in result) diagnostics = result.diagnostics
        if ('reference' in result && result.reference && result.status !== 'no-source') {
          return fileFailure(result.status, result.reference)
        }
        switch (result.status) {
          case 'ok': return show(container, job, systemOutput(result, palette), diagnostics)
          case 'too-large': return fallback(container, code, 'readLarge')
          case 'permission-required':
          case 'denied':
          case 'cancelled':
            fallback(container, code, result.status === 'permission-required' ? 'execution' : 'denied')
            return action(container, 'approve', run)
          case 'restricted': return fallback(container, code, result.status)
          // 进入执行前路径已经核验；此时不能把缺运行依赖误报成未配置路径。
          case 'unconfigured':
          case 'unavailable': return fallback(container, code, 'toolUnavailable', 'tool')
          case 'no-source': return fallback(container, code, 'noSource')
          default: {
            const error = await systemFailure(document, result, check)
            if (!request.aborted) failed(container, job, error, result.status === 'timeout')
            return
          }
        }
      } catch (reason) {
        failed(container, job, reason, false, diagnostics)
      }
    }
    void run()
  }

  function mount(container: HTMLElement, code: string, ctx: MountContext, refresh = false) {
    mounted.get(container)?.abort.abort()
    const job = { code, ctx, abort: new AbortController() }
    mounted.set(container, job)
    if (code.length > sourceLimit) return showFailure(container, ctx, code, labels, {
      message: messages.sourceTooLong,
      log: zh => zh ? '当前 ' + code.length + ' 字符，上限 ' + sourceLimit + ' 字符'
        : code.length + ' / ' + sourceLimit + ' characters',
    }, () => mount(container, code, ctx))
    const { runtime, effective: { tikz } } = state
    const input = prepare(code)
    if (tikz.engine === 'system') return system(container, job, input, refresh)
    if (input.kind === 'document') return fallback(container, code, 'document', 'system')
    const version = runtime?.version
    if (runtime?.status !== 'ready' || !version) {
      const status = runtime?.status ?? 'checking'
      fallback(container, code, runtimeKey(status), status === 'checking' ? undefined : 'runtime')
      return
    }
    compiling(container)
    watchSource(ctx.source, job.abort, container)
    void paint(container, job, version, input, refresh)
  }

  // 每次弹窗和刷新只用本次取图的来源。静默预检缺权时不弹窗，也不复用挂载授权。
  async function exportSvg(code: string, _language: string, ctx?: MountContext) {
    const { runtime, effective: { tikz } } = state
    if (!tikz.enabled) throw Error(text('disabled'))
    if (code.length > sourceLimit) throw Error(text('sourceTooLong'))
    const input = prepare(code)
    const abort = new AbortController()
    snapshots.add(abort)
    try {
      if (tikz.engine === 'system') {
        const problem = toolProblem()
        if (problem) throw Error(text(problem))
        if (!ctx?.source) throw Error(text('noSource'))
        const execute = systemRunner(sdk.renderers, ctx.source, input, abort.signal,
          () => abort.abort(), undefined, systemCache(code, ctx.source, input))
        if (!execute) throw Error(text('updateHost'))
        const { result } = await execute()
        if (abort.signal.aborted) throw Error(text('cancelled'))
        if (result.status !== 'ok') {
          if ('reference' in result && result.reference && result.status !== 'no-source') {
            const refKey: Key = result.status === 'not-found' ? 'readMissing'
              : result.status === 'permission-required' ? 'readRequired'
              : result.status === 'denied' ? 'readDenied'
              : result.status === 'too-large' ? 'readLarge' : 'readFailed'
            throw Error(text(refKey))
          }
          switch (result.status) {
            case 'permission-required': throw Error(text('execution'))
            case 'denied':
            case 'cancelled': throw Error(text('denied'))
            case 'restricted': throw Error(text('restricted'))
            case 'timeout': throw Error(text('timeout'))
            case 'too-large': throw Error(text('readLarge'))
            case 'no-source': throw Error(text('noSource'))
            case 'unavailable':
            case 'unconfigured': throw Error(text('toolUnavailable'))
            default: throw Error((await dependencyError(result, check))?.(chinese()) ?? text('failed'))
          }
        }
        return await snapshotSvg(systemOutput(result, palette), abort.signal)
      }
      if (input.kind === 'document') throw Error(text('document'))
      if (runtime?.status !== 'ready' || !runtime.version) throw Error(text(runtimeKey(runtime?.status)))
      watchSource(ctx?.source, abort)
      const output = await portableSvg(runtime.version, input, code, ctx?.source, abort.signal, 'inline')
      if (abort.signal.aborted || !output) throw Error(text('failed'))
      return await snapshotSvg(output, abort.signal)
    } catch (reason) {
      if (reason instanceof SvgFailure) throw Error(reason.describe(tikz.engine === 'system' ? 'system' : 'portable', chinese()))
      throw reason
    } finally {
      abort.abort()
      snapshots.delete(abort)
    }
  }

  function release(container: HTMLElement) {
    labels.clear(container)
    mounted.get(container)?.abort.abort()
    mounted.delete(container)
    container.replaceChildren()
  }
  sdk.onDispose(() => {
    snapshots.forEach(job => job.abort())
    mounted.forEach((_, container) => release(container))
    engine = undefined
  })

  const renderer: Renderer = {
    rendererId: 'tikz', label: 'TikZ', languages: ['tikz'], modes: ['live', 'reading'],
    usesSource: true, exportFormats: ['svg'], exportSvg, mount, release,
  }

  return {
    renderer,
    update(next: Snapshot) {
      const previous = state
      state = next
      const current = next.effective.tikz
      const before = previous?.effective.tikz
      const appearance = resolveAppearance(current.appearance, sdk.themeEnvironment?.get().dark ? 'dark' : 'light')
      const changed = previous?.runtime?.version !== next.runtime?.version ||
        previous?.runtime?.status !== next.runtime?.status
      if (changed || !current.enabled || current.engine === 'system') engine = undefined
      if (before?.enabled === current.enabled && before.engine === current.engine && appearance === palette) {
        if (before.width !== current.width) {
          mounted.forEach(({ image }) => { if (image) applyWidth(image, current.width) })
        }
        if (current.engine === 'system') {
          if (before.systemPreamble === current.systemPreamble && previous.toolsRevision === next.toolsRevision &&
            programs.every(name => previous.tools?.[name] === next.tools?.[name])) return
        } else if (!changed && before.portablePreamble === current.portablePreamble) return
      }
      palette = appearance
      snapshots.forEach(job => job.abort())
      // 只重画仍由平台挂载的围栏。已释放、编辑中及屏外实例等待下次 mount。
      mounted.forEach(({ code, ctx, abort }, container) => {
        if (!current.enabled) release(container)
        else if (!abort.signal.aborted) mount(container, code, ctx)
      })
    },
  }
}
