import type { Expandable, SettingsSdk, Tool } from 'vsidian-addon-sdk'
import { messages } from './messages'
import { preambleControl } from './preamble'
import { engines, programs, type Preferences, type Scope, type Snapshot } from './renderers'

type Controls = NonNullable<SettingsSdk['settingsControls']>
type Translate = (key: keyof typeof messages) => string

export function engineStatus(state: Snapshot, prefs: Preferences['tikz']): Expandable['status'] {
  if (prefs.engine === 'system') {
    const { tools } = state
    if (!tools) return { tone: 'neutral', text: messages.updateHostStatus }
    const tool = programs.find(name => tools[name] !== 'available')
    if (!tool) return { tone: 'ready', text: messages.toolsReady }
    if (tools[tool] === 'checking') return { tone: 'neutral', text: messages.checking }
    if (tools[tool] === 'unavailable') return { tone: 'warning', text: messages.systemUnavailable }
    if (tools[tool] === 'changed') {
      return { tone: 'warning', text: tool === 'xelatex' ? messages.xelatexChanged : messages.dvisvgmChanged }
    }
    return { tone: 'warning', text: tool === 'xelatex' ? messages.xelatexStatus : messages.dvisvgmStatus }
  }
  const status = state.runtime?.status
  if (!status) return { tone: 'neutral', text: messages.unavailable }
  return { tone: status === 'ready' ? 'ready' : status === 'checking' ? 'neutral' : 'warning',
    text: messages[status === 'invalid' ? 'invalidPack' : status] }
}

export function engineControl(
  ui: Controls, t: Translate, pack: HTMLElement | undefined,
  save: (key: string, value?: string) => Promise<boolean | undefined>,
  targets: Map<string, HTMLElement>,
) {
  const element = document.createElement('fieldset')
  element.className = 'br-engines'
  const legend = document.createElement('legend')
  const inherit = document.createElement('button')
  inherit.className = 'br-button'
  const note = document.createElement('span')
  note.className = 'br-note'
  element.append(legend)
  const key = 'tikz.engine'
  const tools = new Map<string, HTMLElement>()
  const rows = engines.map(engine => {
    const group = document.createElement('div')
    group.className = 'br-engine'
    const label = document.createElement('label')
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'br-engine'
    radio.value = engine
    const name = document.createElement('span')
    label.append(radio, name)
    const deps = document.createElement('div')
    deps.className = 'br-deps'
    const portable = engine === 'portable'
    const available = portable ? !!pack : !!ui.toolPicker
    const unavailable = document.createElement('span')
    unavailable.className = 'br-note'
    const controls: { update(required: boolean): void }[] = []
    if (!available) deps.append(unavailable)
    else if (portable && pack) deps.append(pack)
    else for (const tool of programs) {
      let required = false
      const options = (): Tool => ({
        kind: 'tool', tool, required, label: tool === 'xelatex' ? 'XeLaTeX' : 'dvisvgm',
        description: tool === 'xelatex' ? messages.compiler : messages.converter,
      })
      const row = ui.resource(options())
      deps.append(row.element)
      tools.set(tool, row.element)
      // 只在切换方案时更新 required；其他设置的热更新不能打断工具窗口的路径草稿。
      controls.push({ update(next) {
        if (required === next) return
        required = next
        row.update(options())
      } })
    }
    const field = portable ? 'portablePreamble' : 'systemPreamble'
    const preamble = preambleControl(field, t, save)
    targets.set(preamble.key, preamble.input)
    deps.append(preamble.element)
    group.append(label, deps)
    element.append(group)
    radio.onchange = () => { if (radio.checked) void choose(engine) }
    return {
      radio, available, group,
      update(scope: Scope, prefs: Preferences['tikz'], overrides: string[]) {
        name.textContent = t(engine)
        unavailable.textContent = t(portable ? 'unavailable' : 'updateHost')
        const selected = engine === prefs.engine
        radio.checked = selected
        radio.disabled = !available || saving
        group.dataset.picked = String(selected)
        for (const control of controls) control.update(selected && prefs.enabled)
        preamble.update(scope, prefs[field], overrides.includes(preamble.key))
      },
    }
  })
  const buttons = document.createElement('div')
  buttons.className = 'br-engine-inherit'
  buttons.append(inherit, note)
  element.append(buttons)
  let saving = false
  async function choose(engine?: string) {
    if (saving) return
    saving = true
    inherit.disabled = true
    for (const row of rows) row.radio.disabled = true
    await save(key, engine)
    saving = false
    inherit.disabled = false
    for (const row of rows) row.radio.disabled = !row.available
  }
  inherit.onclick = () => { void choose() }
  return {
    element,
    update(scope: Scope, prefs: Preferences['tikz'], state: Snapshot) {
      legend.textContent = t('engineChoice')
      inherit.textContent = t('inheritEngine')
      note.textContent = t('overridden')
      buttons.hidden = !state.overrides.includes(key)
      inherit.hidden = scope !== 'workspace'
      note.hidden = scope === 'workspace'
      for (const row of rows) row.update(scope, prefs, state.overrides)
      const missing = programs.find(name => state.tools?.[name] !== 'available')
      targets.set(key, (missing && tools.get(missing)) ?? rows[1].group)
    },
  }
}
