import type { MountContext } from 'vsidian-addon-sdk'
import type { Origin } from './tikzInput.mjs'

interface Failure {
  message: string
  log: string
  origin?: Origin
  highlight?: string
}

// 只重绘本次挂载。阅读、旧宿主和无可信正文行号的错误都不提供定位。
export function showFailure(container: HTMLElement, ctx: MountContext, code: string, zh: boolean,
  { message, log, origin, highlight }: Failure, retry: () => void) {
  const panel = document.createElement('div')
  panel.style.cssText = 'contain:inline-size;text-align:start;white-space:normal;overflow-wrap:anywhere;' +
    'color:var(--vscode-editor-foreground);font:13px/1.5 var(--vscode-font-family);padding:8px 12px'
  const title = document.createElement('strong')
  title.style.color = 'var(--vscode-errorForeground)'
  title.textContent = message
  panel.append(title)

  const where = document.createElement('span')
  const line = origin?.kind === 'block' ? origin.line : undefined
  const lineText = (n: number) => zh ? '第 ' + n + ' 行' : 'Line ' + n
  if (line) where.textContent = lineText(line)
  if (origin?.kind === 'settings') where.textContent = (zh ? '导言区 · ' : 'Preamble · ') + lineText(origin.line)
  if (origin?.kind === 'generated') where.textContent = zh ? '自动包装' : 'Generated wrapper'
  if (where.textContent) {
    where.style.cssText = 'margin-inline-start:8px;color:var(--vscode-descriptionForeground)'
    panel.append(where)
  }

  const source = document.createElement('pre')
  source.textContent = code
  source.style.cssText = 'white-space:pre;overflow:auto;max-height:16em;user-select:text;margin:8px 0;' +
    'font:13px/1.5 var(--vscode-editor-font-family,monospace)'
  const actions = document.createElement('div')
  actions.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px'
  function action(label: string, click: (event: Event) => void) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.cssText = 'font:inherit;cursor:pointer;border-radius:6px;min-height:26px;padding:2px 10px;' +
      'background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);' +
      'border:1px solid var(--vscode-button-border,transparent)'
    button.onclick = event => { if (container.contains(panel)) click(event) }
    actions.append(button)
  }
  if (line && ctx.mode === 'live' && ctx.revealLine) {
    action(zh ? '定位错误' : 'Locate error', event => ctx.revealLine?.(line, event))
  }
  action(zh ? '重新渲染' : 'Render again', retry)
  panel.append(source, actions)

  if (log) {
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    summary.textContent = zh ? '详细日志' : 'Render log'
    summary.style.cssText = 'cursor:pointer;margin-top:8px'
    const body = document.createElement('div')
    body.style.cssText = 'position:relative;white-space:pre-wrap;user-select:text;max-height:12em;overflow:auto;' +
      'font:12px/1.5 var(--vscode-editor-font-family,monospace);margin-top:4px'
    const start = highlight ? log.indexOf(highlight) : -1
    if (highlight && start >= 0) {
      const error = document.createElement('span')
      error.textContent = highlight
      error.style.color = 'var(--vscode-errorForeground)'
      body.append(log.slice(0, start), error, log.slice(start + highlight.length))
      // 只在日志内部滚动，避免把整篇笔记带走。
      details.ontoggle = () => {
        if (details.open) body.scrollTop = error.offsetTop - body.clientHeight / 3
      }
    } else body.textContent = log
    details.append(summary, body)
    panel.append(details)
  }
  container.replaceChildren(panel)
}
