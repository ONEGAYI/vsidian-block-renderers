import type { Package, SettingsSdk } from 'vsidian-addon-sdk'
import { messages } from './messages'
import type { Action, Response } from './migration'
import { resource, type State } from './runtime'

type Controls = NonNullable<SettingsSdk['settingsControls']>
type Key = keyof typeof messages

function node<K extends keyof HTMLElementTagNameMap>(tag: K, css: string) {
  const element = document.createElement(tag)
  element.className = css
  return element
}

function failure(reason?: string): Key {
  switch (reason) {
    case 'source': return 'sourceError'
    case 'invalid-package': return 'badZip'
    case 'cancelled': return 'cancelled'
    case 'download-failed': return 'downloadFailed'
    case 'io': return 'io'
    default: return 'operationFailed'
  }
}

export async function resourcePanel(sdk: SettingsSdk, ui: Controls) {
  let active = true
  sdk.onDispose(() => { active = false })
  async function request(data: object): Promise<Response> {
    const response = await sdk.channel.request('resources.manage', data, { timeoutMs: 300000 })
    return response.ok ? response.result as Response : { ok: false, reason: response.reason }
  }
  const info = await request({ action: 'info' })
  if (!active || !info.ok) return
  let state = info.state
  let source = info.source
  let required = true
  let busy = false
  let feedback: Key | undefined = source ? undefined : 'sourceError'
  const text = (key: Key) => messages[key][sdk.locale?.get().startsWith('zh') ? 'zh-cn' : 'en']
  const host = () => state?.remote ? text('remote') + ' · ' + state.host : text('local')
  const selected = () => state?.versions.find(v => v.resource === resource && v.selected)
  const summary = () => ({ label: messages.migration, status: { tone: 'neutral' as const, text: host() } })
  const section = node('section', 'br-migration')
  const row = ui.expandable(summary())
  section.append(row.element)
  const area = node('div', 'br-migrate')
  row.content.append(area)
  const select = node('select', 'br-input')
  const url = node('input', 'br-input')
  url.type = 'url'
  url.spellcheck = false
  const labels: [HTMLElement, Key][] = []
  function label(el: HTMLElement, key: Key) {
    labels.push([el, key])
    return el
  }
  for (const mode of ['auto', 'upstream', 'custom'] as const) {
    if (mode === 'custom' && !info.customSupported) continue
    const option = node('option', '')
    option.value = mode
    select.append(label(option, mode))
  }
  select.value = source?.mode ?? ''
  url.value = source?.mode === 'custom' ? source.baseUrl : ''
  const sourceRow = node('label', 'br-list')
  sourceRow.append(label(node('span', 'br-title'), 'downloadSource'), select)
  const form = node('form', 'br-form')
  const apply = node('button', 'br-button')
  apply.type = 'submit'
  form.append(url, label(apply, 'save'))
  const directory = node('div', 'br-directory')
  const folders = node('div', 'br-list')
  const transfers = node('div', 'br-list')
  const cancel = node('button', 'br-button')
  const status = node('div', 'br-feedback')
  status.setAttribute('role', 'status')
  const buttons = new Map<Action, HTMLButtonElement>()
  function button(action: Action & Key) {
    const element = node('button', action === 'download' ? 'br-button br-accent' : 'br-button')
    element.type = 'button'
    element.onclick = () => { void run(action) }
    buttons.set(action, element)
    return label(element, action)
  }
  folders.append(label(node('span', 'br-title'), 'directory'), button('open'), button('pick'), button('default'))
  transfers.append(button('check'), button('download'), button('import'), button('export'), button('exportAll'),
    label(cancel, 'cancel'))
  area.append(sourceRow, form, folders, directory, transfers, status)

  // 公共资源行保留版本选择、进度、下载、导入与移除确认。来源草稿不能
  // 使它误用旧地址；只有宿主保存成功的来源才可用于下载。
  const pack = node('fieldset', 'br-pack')
  const options = (): Package => ({
    kind: 'package', resource, label: messages.pack, description: messages.components, required,
    source: source?.mode === 'auto' ? undefined : source?.mode,
    onState(value) {
      state = value
      render()
    },
  })
  const control = ui.resource(options())
  pack.append(control.element)

  function render() {
    if (!active) return
    const pending = !source || source.mode !== select.value || source.mode === 'custom' && source.baseUrl !== url.value
    pack.disabled = !!pending || busy
    row.update(summary())
    directory.textContent = state?.directory ?? '—'
    for (const [el, key] of labels) el.textContent = text(key)
    form.hidden = select.value !== 'custom'
    url.placeholder = text('customHint')
    url.setAttribute('aria-label', text('custom'))
    select.disabled = url.disabled = busy
    apply.disabled = busy || !pending
    for (const [action, el] of buttons) {
      el.disabled = busy || action === 'download' && !!pending
      if (action === 'export' || action === 'exportAll') el.hidden = !selected()
    }
    status.textContent = feedback ? text(feedback) : ''
    status.classList.toggle('br-error', !!feedback && !['done', 'cancelled', 'busy'].includes(feedback))
  }

  async function run(action: Action) {
    if (busy) return
    busy = true
    feedback = 'busy'
    cancel.hidden = !['download', 'import', 'export', 'exportAll'].includes(action)
    render()
    const poll = cancel.hidden ? undefined : setInterval(async () => {
      const { progress } = await request({ action: 'progress' })
      if (active && busy && progress && progress.total > 0) {
        status.textContent = text('busy') + ' ' + Math.floor(100 * progress.completed / progress.total) + '%'
      }
    }, 400)
    const result = await request(action === 'source'
      ? { action, mode: select.value, baseUrl: url.value.trim() }
      : { action, version: selected()?.version })
    clearInterval(poll)
    if (!active) return
    if (result.state) state = result.state
    if (result.source) {
      source = result.source
      if (source.mode === 'custom') url.value = source.baseUrl
      control.update(options())
    }
    feedback = result.ok ? 'done' : failure(result.reason)
    busy = false
    cancel.hidden = true
    render()
  }
  cancel.hidden = true
  cancel.onclick = () => { void request({ action: 'cancel' }) }
  select.onchange = () => {
    feedback = undefined
    if (select.value === 'custom') { render(); url.focus() }
    else void run('source')
  }
  url.oninput = () => { feedback = undefined; render() }
  form.onsubmit = event => { event.preventDefault(); void run('source') }
  return {
    section, pack,
    refresh(enabled: boolean) {
      if (enabled !== required) {
        required = enabled
        control.update(options())
      }
      render()
    },
  }
}
