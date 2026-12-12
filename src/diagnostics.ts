import type { EditorSdk, MountContext, Text } from 'vsidian-addon-sdk'
import type { Origin } from './tikzInput.mjs'

type Label = Text | ((zh: boolean) => string)

// 只有正在显示的提示持有翻译回调。切换语言只改文字，保留日志展开、滚动和授权手势。
export function editorLabels(sdk: EditorSdk) {
  const panels = new Map<HTMLElement, (() => void)[]>()
  const stop = sdk.locale?.onChange?.(() => {
    for (const updates of panels.values()) for (const update of updates) update()
  })
  sdk.onDispose(() => { stop?.(); panels.clear() })
  return {
    set(container: HTMLElement, element: HTMLElement, label: Label) {
      if (typeof label === 'string') {
        element.textContent = label
        return
      }
      const update = () => {
        const zh = sdk.locale?.get().startsWith('zh') ?? false
        element.textContent = typeof label === 'function' ? label(zh) : label[zh ? 'zh-cn' : 'en']
      }
      update()
      const updates = panels.get(container)
      if (updates) updates.push(update)
      else panels.set(container, [update])
    },
    clear(container: HTMLElement) { panels.delete(container) },
  }
}
export type EditorLabels = ReturnType<typeof editorLabels>

interface Failure {
  message: Label
  log: Label
  file?: HTMLElement
  origin?: Origin
  highlight?: string
}

// 只重绘本次挂载。阅读、旧宿主和无可信正文行号的错误都不提供定位。
export function showFailure(container: HTMLElement, ctx: MountContext, code: string, labels: EditorLabels,
  { message, log, origin, highlight, file }: Failure, retry: () => void) {
  labels.clear(container)
  const panel = document.createElement('div')
  panel.style.cssText = 'contain:inline-size;text-align:start;white-space:normal;overflow-wrap:anywhere;' +
    'color:var(--vscode-editor-foreground);font:13px/1.5 var(--vscode-font-family);padding:8px 12px'
  const title = document.createElement('strong')
  title.style.color = 'var(--vscode-errorForeground)'
  labels.set(container, title, message)
  panel.append(title)
  if (file) panel.append(file)

  const where = document.createElement('span')
  const line = origin?.kind === 'block' ? origin.line : undefined
  if (origin) {
    labels.set(container, where, zh => {
      if (origin.kind === 'generated') return zh ? '自动生成的文档框架' : 'Generated document wrapper'
      const prefix = origin.kind === 'settings' ? (zh ? '设置导言区 · ' : 'Settings preamble · ') : ''
      return prefix + (zh ? '第 ' + origin.line + ' 行' : 'Line ' + origin.line)
    })
    where.style.cssText = 'margin-inline-start:8px;color:var(--vscode-descriptionForeground)'
    panel.append(where)
  }

  const source = document.createElement('pre')
  source.textContent = code
  source.style.cssText = 'white-space:pre;overflow:auto;max-height:16em;user-select:text;margin:8px 0;' +
    'font:13px/1.5 var(--vscode-editor-font-family,monospace)'
  const actions = document.createElement('div')
  actions.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px'
  function action(label: Label, click: (event: Event) => void) {
    const button = document.createElement('button')
    button.type = 'button'
    labels.set(container, button, label)
    button.style.cssText = 'font:inherit;cursor:pointer;border-radius:6px;min-height:26px;padding:2px 10px;' +
      'background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);' +
      'border:1px solid var(--vscode-button-border,transparent)'
    button.onclick = event => { if (container.contains(panel)) click(event) }
    actions.append(button)
  }
  if (line && ctx.mode === 'live' && ctx.revealLine) {
    action(zh => zh ? '定位错误' : 'Locate error', event => ctx.revealLine?.(line, event))
  }
  action(zh => zh ? '重新渲染' : 'Render again', retry)
  panel.append(source, actions)

  if (log) {
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    labels.set(container, summary, zh => zh ? '详细日志' : 'Render log')
    summary.style.cssText = 'cursor:pointer;margin-top:8px'
    const body = document.createElement('div')
    body.style.cssText = 'position:relative;white-space:pre-wrap;user-select:text;max-height:12em;overflow:auto;' +
      'font:12px/1.5 var(--vscode-editor-font-family,monospace);margin-top:4px'
    const start = highlight && typeof log === 'string' ? log.indexOf(highlight) : -1
    if (highlight && typeof log === 'string' && start >= 0) {
      const error = document.createElement('span')
      error.textContent = highlight
      error.style.color = 'var(--vscode-errorForeground)'
      body.append(log.slice(0, start), error, log.slice(start + highlight.length))
      // 只在日志内部滚动，避免把整篇笔记带走。
      details.ontoggle = () => {
        if (details.open) body.scrollTop = error.offsetTop - body.clientHeight / 3
      }
    } else labels.set(container, body, log)
    details.append(summary, body)
    panel.append(details)

    const feedback = document.createElement('span')
    feedback.setAttribute('role', 'status')
    const copied = document.createElement('span')
    const failed = document.createElement('span')
    failed.style.color = 'var(--vscode-errorForeground)'
    labels.set(container, copied, zh => zh ? '已复制' : 'Copied')
    labels.set(container, failed, zh => zh ? '复制失败' : 'Copy failed')
    let copying = false
    let reset: number | undefined
    action(zh => zh ? '复制日志' : 'Copy log', async () => {
      if (copying) return
      copying = true
      window.clearTimeout(reset)
      feedback.replaceChildren()
      try {
        // 包括折叠、滚出视口和被高亮拆开的文字，按当前语言原样复制。
        await navigator.clipboard.writeText(body.textContent ?? '')
        feedback.append(copied)
      } catch {
        feedback.append(failed)
      }
      copying = false
      reset = window.setTimeout(() => feedback.replaceChildren(), 1800)
    })
    actions.append(feedback)
  }
  container.replaceChildren(panel)
}
