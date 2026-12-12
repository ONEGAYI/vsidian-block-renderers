import type { messages } from './messages'
import { maxPreamble, type Preamble, type Scope } from './renderers'

export function preambleControl(
  field: Preamble,
  t: (key: keyof typeof messages) => string,
  save: (key: string, value?: string) => Promise<boolean | undefined>,
) {
  const key = 'tikz.' + field
  const portable = field === 'portablePreamble'
  const element = document.createElement('details')
  element.className = 'br-preamble'
  const heading = document.createElement('summary')
  const description = document.createElement('p')
  description.className = 'br-note'
  const input = document.createElement('textarea')
  input.className = 'br-input'
  input.maxLength = maxPreamble
  input.spellcheck = false
  input.placeholder = '\\usetikzlibrary{positioning}\n\\newcommand{\\Gain}{G(s)}'
  const apply = document.createElement('button')
  apply.className = 'br-button br-accent'
  const inherit = document.createElement('button')
  inherit.className = 'br-button'
  const status = document.createElement('span')
  status.className = 'br-note'
  status.setAttribute('role', 'status')
  const actions = document.createElement('div')
  actions.className = 'br-list'
  actions.append(apply, inherit, status)
  element.append(heading, description, input, actions)

  // 切作用域或收到运行包状态时保留未保存的草稿。空串也是合法的工作区覆盖。
  const drafts: Partial<Record<Scope, string>> = {}
  let scope: Scope
  let stored: string
  let overridden: boolean
  let saving = false
  let feedback: 'saved' | 'saveFailed' | undefined
  function render() {
    heading.textContent = t(field)
    input.setAttribute('aria-label', t(field))
    description.textContent = t(portable ? 'portableInfo' : 'systemInfo')
    const value = drafts[scope] ?? stored
    if (input.value !== value) input.value = value
    input.disabled = saving
    apply.textContent = t('save')
    apply.setAttribute('aria-label', t(portable ? 'savePortable' : 'saveSystem'))
    apply.disabled = saving || stored === value
    inherit.textContent = t(portable ? 'inheritPortable' : 'inheritSystem')
    inherit.hidden = scope !== 'workspace' || !overridden
    inherit.disabled = saving
    status.textContent = feedback ? t(feedback) : scope === 'workspace' && !overridden ? t('inherited')
      : scope === 'user' && overridden ? t('overridden') : ''
  }
  async function commit(value?: string) {
    const target = scope
    saving = true
    render()
    const ok = await save(key, value)
    if (ok) delete drafts[target]
    if (scope === target) feedback = ok ? 'saved' : 'saveFailed'
    saving = false
    render()
  }
  input.oninput = () => {
    drafts[scope] = input.value
    feedback = undefined
    render()
  }
  apply.onclick = () => { void commit(input.value) }
  inherit.onclick = () => { void commit() }
  return {
    key, element, input,
    update(layer: Scope, value: string, hasOverride: boolean) {
      if (scope !== layer || stored !== value || overridden !== hasOverride) feedback = undefined
      scope = layer
      stored = value
      overridden = hasOverride
      render()
    },
  }
}
