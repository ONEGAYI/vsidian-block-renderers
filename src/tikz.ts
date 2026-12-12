import type { EditorSdk, MountContext, Renderer } from 'vsidian-addon-sdk'
import { showFailure } from './diagnostics'
import { messages } from './messages'
import { compile } from './portable'
import { lookup } from './renderCache'
import { portableImage } from './svg'
import { prepareTikz, type TikzInput } from './tikzInput.mjs'
import { systemFailure, TexFailure } from './tikzDiagnostics'
import { systemOutput, systemRunner } from './system'
import { programs, type Snapshot } from './renderers'
import type { Engine } from './runtime'

const sourceLimit = 65536

export function createTikz(sdk: EditorSdk) {
  type Key = keyof typeof messages
  type Job = { code: string; ctx: MountContext; abort: AbortController }
  const chinese = () => sdk.locale?.get().startsWith('zh') ?? false
  const text = (key: Key) => messages[key][chinese() ? 'zh-cn' : 'en']
  const mounted = new Map<HTMLElement, Job>()
  let state: Snapshot
  let engine: Promise<Engine | null> | undefined
  let queue = Promise.resolve()

  function action(container: HTMLElement, key: Key, click: (event: Event) => void) {
    const button = document.createElement('button')
    button.textContent = text(key)
    button.style.cssText = 'margin:4px 10px;padding:4px 10px;background:var(--vscode-button-background);' +
      'color:var(--vscode-button-foreground);border:none;border-radius:4px;cursor:pointer;font:inherit'
    button.onclick = click
    container.append(button)
  }

  function fallback(container: HTMLElement, code: string, key: Key, configure?: 'runtime' | 'system' | 'tool') {
    const source = document.createElement('pre')
    source.textContent = code
    source.style.cssText = 'text-align:left;max-width:100%;width:fit-content;margin-inline:auto;overflow-x:auto'
    const label = document.createElement('strong')
    label.textContent = text(key)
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

  function failed(container: HTMLElement, { code, ctx, abort }: Job, reason?: unknown, timeout = false) {
    if (abort.signal.aborted) return
    const error = reason instanceof TexFailure ? reason : undefined
    const detail = error?.message.trim().replace(/\s+/g, ' ')
    const message = timeout ? text('timeout') : detail
      ? 'TikZ: ' + (detail.length > 120 ? detail.slice(0, 119) + '…' : detail)
      : text('failed')
    const log = error?.log.join('\n') || error?.message || (timeout ? 'TikZJax Next · 12 s' :
      chinese() ? '未生成有效的 SVG。' : 'No valid SVG was produced.')
    showFailure(container, ctx, code, chinese(), { message, log, origin: error?.origin, highlight: error?.message },
      () => mount(container, code, ctx))
  }

  function show(container: HTMLElement, job: Job, svg: string) {
    const image = document.createElement('img')
    image.alt = 'TikZ'
    image.style.cssText = 'display:block;background:white;max-width:100%;height:auto;margin-inline:auto'
    image.onerror = () => { if (container.contains(image)) failed(container, job) }
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    container.replaceChildren(image)
  }

  async function paint(container: HTMLElement, job: Job, version: string, input: TikzInput) {
    const { code, abort: { signal } } = job
    if (signal.aborted) return
    try {
      engine ??= sdk.channel.request('tikz.runtime', version, { timeoutMs: 25000 })
        .then(response => response.ok ? response.result as Engine | null : null)
      const bundle = await engine
      if (signal.aborted) return
      if (!bundle) {
        engine = undefined
        fallback(container, code, 'inaccessible', 'runtime')
        return
      }
      const entry = await lookup(sdk, job.ctx.source, signal, {
        code, input: input.source, engine: 'portable', engineVersion: version, palette: 'original',
      })
      if (signal.aborted) return
      const raw = entry?.svg ?? await compile(bundle, input, signal)
      if (signal.aborted) return
      const svg = portableImage(raw, bundle.fonts)
      entry?.save(raw)
      show(container, job, svg)
    } catch (reason) {
      failed(container, job, reason, reason === 'timeout')
    }
  }

  function system(container: HTMLElement, job: Job, input: TikzInput) {
    const { code, ctx: { source }, abort } = job
    const { signal } = abort
    const tools = state.tools
    if (!tools) return fallback(container, code, 'updateHost')
    const missing = programs.find(name => tools[name] !== 'available')
    if (missing) return tools[missing] === 'checking' ? fallback(container, code, 'checking')
      : fallback(container, code, missing, 'tool')
    if (!source) return fallback(container, code, 'noSource')
    const fileFailure = (key: Key, path: string) => {
      fallback(container, code, key)
      const file = container.ownerDocument.createElement('bdi')
      file.style.cssText = 'margin-inline:8px;overflow-wrap:anywhere'
      file.textContent = path
      container.append(file)
    }
    const execute = systemRunner(sdk.renderers, source, input, signal, () => {
      if (signal.aborted) return
      abort.abort()
      fallback(container, code, 'execution')
    }, (path, { visible, kind }) => {
      if (!visible) container.textContent = code
      else if (kind === 'changed') void run()
      else fileFailure(kind === 'deleted' ? 'readMissing' : 'readFailed', path)
    }, (request, engineVersion, files) => lookup(sdk, source, request, {
      code, input: input.source, engine: 'system', engineVersion, palette: 'original', files,
    }))
    if (!execute) return fallback(container, code, 'updateHost')
    const run = async (event?: Event) => {
      if (signal.aborted) return
      try {
        // 先同步交出本次真实手势，再替换按钮；初次装载和设置变更只走静默请求。
        const pending = execute(event)
        container.textContent = text('compiling')
        const { result, document, request } = await pending
        if (request.aborted) return
        if ('reference' in result && result.reference && result.status !== 'no-source') {
          const retry = result.status === 'permission-required' || result.status === 'denied'
          fileFailure(result.status === 'permission-required' ? 'readRequired' :
            result.status === 'denied' ? 'readDenied' : result.status === 'not-found' ? 'readMissing' :
              result.status === 'too-large' ? 'readLarge' : 'readFailed', result.reference)
          if (retry) action(container, 'approveRead', run)
          return
        }
        switch (result.status) {
          case 'ok': return show(container, job, systemOutput(result))
          case 'too-large': return fallback(container, code, 'readLarge')
          case 'permission-required':
          case 'denied':
          case 'cancelled':
            fallback(container, code, result.status === 'permission-required' ? 'execution' : 'denied')
            return action(container, 'approve', run)
          case 'restricted': return fallback(container, code, result.status)
          case 'unconfigured':
            return fallback(container, code, programs.find(name => name === result.tool) ?? 'toolUnavailable', 'tool')
          case 'unavailable': return fallback(container, code, 'toolUnavailable', 'tool')
          case 'no-source': return fallback(container, code, 'noSource')
          default: return failed(container, job, systemFailure(document, result), result.status === 'timeout')
        }
      } catch (reason) {
        failed(container, job, reason)
      }
    }
    void run()
  }

  function mount(container: HTMLElement, code: string, ctx: MountContext) {
    mounted.get(container)?.abort.abort()
    const job = { code, ctx, abort: new AbortController() }
    mounted.set(container, job)
    if (code.length > sourceLimit) return failed(container, job, new TexFailure(
      chinese() ? '源码过长，请拆分为多个围栏。' : 'Source too long. Split it into several blocks.',
      [code.length + ' / ' + sourceLimit + ' (UTF-16)'],
    ))
    const { runtime, effective: { tikz } } = state
    if (tikz.engine === 'system') return system(container, job, prepareTikz(code, tikz.systemPreamble))
    const input = prepareTikz(code, tikz.portablePreamble)
    if (input.kind === 'document') return fallback(container, code, 'document', 'system')
    const version = runtime?.version
    if (runtime?.status !== 'ready' || !version) {
      const status = runtime?.status ?? 'checking'
      fallback(container, code, status === 'invalid' ? 'invalidPack' : status, status === 'checking' ? undefined : 'runtime')
      return
    }
    container.textContent = text('compiling')
    const refs = sdk.renderers?.references
    if (ctx.source && refs?.cachePartition) {
      const sub = refs.onDidInvalidate(ctx.source, () => {
        if (job.abort.signal.aborted) return
        job.abort.abort()
        container.replaceChildren()
      })
      job.abort.signal.addEventListener('abort', () => sub.dispose(), { once: true })
    }
    queue = queue.then(() => paint(container, job, version, input))
  }

  function release(container: HTMLElement) {
    mounted.get(container)?.abort.abort()
    mounted.delete(container)
    container.replaceChildren()
  }
  sdk.onDispose(() => {
    mounted.forEach((_, container) => release(container))
    engine = undefined
  })

  const renderer: Renderer = {
    rendererId: 'tikz', label: 'TikZ', languages: ['tikz'], modes: ['live', 'reading'],
    usesSource: true, exportFormats: [], mount, release,
  }

  return {
    renderer,
    update(next: Snapshot) {
      const previous = state
      state = next
      const current = next.effective.tikz
      const before = previous?.effective.tikz
      const changed = previous?.runtime?.version !== next.runtime?.version ||
        previous?.runtime?.status !== next.runtime?.status
      if (changed || !current.enabled || current.engine === 'system') engine = undefined
      if (before?.enabled === current.enabled && before.engine === current.engine) {
        if (current.engine === 'system') {
          if (before.systemPreamble === current.systemPreamble && previous.toolsRevision === next.toolsRevision &&
            programs.every(name => previous.tools?.[name] === next.tools?.[name])) return
        } else if (!changed && before.portablePreamble === current.portablePreamble) return
      }
      // 只重画仍由平台挂载的围栏。已释放、编辑中及屏外实例等待下次 mount。
      mounted.forEach(({ code, ctx }, container) => current.enabled ? mount(container, code, ctx) : release(container))
    },
  }
}
