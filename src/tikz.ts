import type { EditorSdk, Renderer } from 'vsidian-addon-sdk'
import { messages } from './messages'
import { compile, portableImage } from './portable'
import type { Engine, Runtime } from './runtime'

export function createTikz(sdk: EditorSdk) {
  type Key = keyof typeof messages
  type Job = { code: string; abort: AbortController }
  const text = (key: Key) => messages[key][sdk.locale?.get().startsWith('zh') ? 'zh-cn' : 'en']
  const mounted = new Map<HTMLElement, Job>()
  let runtime: Runtime | undefined
  let engine: Promise<Engine | null> | undefined
  let queue = Promise.resolve()

  function fallback(container: HTMLElement, code: string, key: Key, configure = false) {
    const source = document.createElement('pre')
    source.textContent = code
    source.style.cssText = 'text-align:left;max-width:100%;width:fit-content;margin-inline:auto;overflow-x:auto'
    const label = document.createElement('strong')
    label.textContent = text(key)
    container.replaceChildren(source, label)
    const nav = sdk.settingsNavigation
    if (!configure || !nav) return
    const go = document.createElement('button')
    go.textContent = text('openTikz')
    go.style.cssText = 'margin:4px 10px;padding:4px 10px;background:var(--vscode-button-background);' +
      'color:var(--vscode-button-foreground);border:none;border-radius:4px;cursor:pointer;font:inherit'
    go.onclick = () => nav.open({ kind: 'group', key: 'tikz' }, { severity: 'warning', text: messages.install })
    container.append(go)
  }

  async function paint(container: HTMLElement, { code, abort: { signal } }: Job, version: string) {
    if (signal.aborted) return
    try {
      engine ??= sdk.channel.request('tikz.runtime', version, { timeoutMs: 25000 })
        .then(response => response.ok ? response.result as Engine | null : null)
      const bundle = await engine
      if (signal.aborted) return
      if (!bundle) {
        engine = undefined
        fallback(container, code, 'inaccessible', true)
        return
      }
      const raw = await compile(bundle, code, signal)
      if (signal.aborted) return
      const svg = portableImage(raw, bundle.fonts)
      const image = document.createElement('img')
      image.alt = 'TikZ'
      image.style.cssText = 'display:block;background:white;max-width:100%;height:auto;margin-inline:auto'
      image.onerror = () => { if (!signal.aborted) fallback(container, code, 'failed') }
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      container.replaceChildren(image)
    } catch (reason) {
      if (!signal.aborted) fallback(container, code, reason === 'timeout' ? 'timeout' : 'failed')
    }
  }

  function mount(container: HTMLElement, code: string) {
    mounted.get(container)?.abort.abort()
    const job = { code, abort: new AbortController() }
    mounted.set(container, job)
    const version = runtime?.version
    if (runtime?.status !== 'ready' || !version) {
      const status = runtime?.status ?? 'checking'
      fallback(container, code, status === 'invalid' ? 'invalidPack' : status, status !== 'checking')
      return
    }
    container.textContent = text('compiling')
    queue = queue.then(() => paint(container, job, version))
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
    exportFormats: [], mount, release,
  }

  return {
    renderer,
    update(next?: Runtime) {
      if (runtime?.version === next?.version && runtime?.status === next?.status) return
      engine = undefined
      runtime = next
      // 只重画仍由平台挂载的围栏。已释放、编辑中及屏外实例等待下次 mount。
      mounted.forEach(({ code }, container) => next ? mount(container, code) : release(container))
    },
  }
}
