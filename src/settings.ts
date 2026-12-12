import { defineAddonPage, type Expandable, type SettingsSdk } from 'vsidian-addon-sdk'
import { name, publisher } from '../package.json'
import { messages } from './messages'
import { aliasProblem, displayOptions, ids, resolveAliases, types, type Scope, type Snapshot, type Type } from './renderers'
import { watch } from './watch'
import { resourcePanel } from './resourcePanel'
import { engineControl, engineStatus } from './engines'

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string) {
  const element = document.createElement(tag)
  element.className = className
  return element
}

defineAddonPage<SettingsSdk>(publisher + '.' + name, sdk => {
  const root = sdk.mountRoot()
  if (!root) return
  const context = sdk.settingsContext
  const ui = sdk.settingsControls
  const t = (key: keyof typeof messages) => messages[key][sdk.locale?.get().startsWith('zh') ? 'zh-cn' : 'en']
  if (!context || !ui) {
    root.textContent = t('basic')
    return
  }

  const group = node('section', 'br-types')
  const header = node('div', 'br-heading')
  const heading = node('h3', '')
  header.append(heading)
  group.append(header)
  let active = true
  sdk.onDispose(() => { active = false })
  let scope = context.scopeState().scope
  let state: Snapshot
  const prefs = () => scope === 'user' ? state.user : state.effective
  const refresh: (() => void)[] = []
  const targets = new Map<string, HTMLElement>()
  if (ui.managePermissions) {
    const manage = node('button', 'br-button')
    manage.type = 'button'
    manage.onclick = () => { if (active) ui.managePermissions?.() }
    header.append(manage)
    refresh.push(() => { manage.textContent = t('permissions') })
  }
  let files: ReturnType<typeof resourcePanel> | undefined

  const render = () => {
    heading.textContent = t('types')
    for (const update of refresh) update()
    files?.refresh(prefs().tikz.enabled && prefs().tikz.engine === 'portable')
  }

  function mount(id: Type) {
    const label = types[id].name
    const enabledKey = id + '.enabled'
    const aliasesKey = id + '.aliases'
    let failed = false
    const options = (): Expandable => {
      const checked = prefs()[id].enabled
      const invalid = resolveAliases(id, prefs()).errors.some(Boolean)
      return {
        label,
        toggle: {
          checked, label: { en: 'Enable ' + label, 'zh-cn': '启用 ' + label + ' 渲染' },
          onChange: value => { void save(enabledKey, value) },
        },
        status: failed ? { tone: 'warning', text: messages.saveFailedStatus }
          : invalid ? { tone: 'warning', text: messages.invalid }
          : !checked ? { tone: 'neutral', text: messages.disabled }
          : id === 'wavedrom' ? { tone: 'ready', text: messages.builtIn }
          : engineStatus(state, prefs().tikz),
      }
    }
    const row = ui!.expandable(options())
    group.append(row.element)
    if (id === 'wavedrom') {
      const engine = ui!.resource({ kind: 'bundled', label: messages.engine })
      row.content.append(engine.element)
    } else {
      const control = engineControl(ui!, t, files?.pack, save, targets)
      row.content.append(control.element)
      refresh.push(() => control.update(scope, prefs().tikz, state))
    }

    const display = node('div', 'br-display')
    row.content.append(display)
    for (const field of ['appearance', 'width'] as const) {
      const key = id + '.' + field
      const area = node('label', 'br-choice')
      const caption = node('span', 'br-title')
      const select = node('select', 'br-input')
      area.append(caption, select)
      display.append(area)
      targets.set(key, select)
      select.onchange = async () => {
        select.disabled = true
        await save(key, select.value || undefined)
        select.disabled = false
      }
      refresh.push(() => {
        const workspace = scope === 'workspace'
        const overridden = state.overrides.includes(key)
        caption.textContent = t(field) + (!workspace && overridden ? ' · ' + t('overridden') : '')
        select.setAttribute('aria-label', label + ' · ' + t(field))
        const choices = displayOptions[field].map(value => new Option(t(value), value))
        if (workspace) choices.unshift(new Option(t('inherit') + ' · ' + t(state.user[id][field]), ''))
        select.replaceChildren(...choices)
        select.value = workspace && !overridden ? '' : prefs()[id][field]
      })
    }

    const tags = node('div', 'br-tags')
    const title = node('span', 'br-title')
    const primary = node('code', 'br-primary')
    primary.textContent = id
    const list = node('div', 'br-list')
    const form = node('form', 'br-form')
    const input = node('input', 'br-input')
    input.type = 'text'
    input.spellcheck = false
    const add = node('button', 'br-button')
    add.type = 'submit'
    const error = node('span', 'br-error')
    error.setAttribute('role', 'alert')
    const overrides = node('div', 'br-overrides')
    form.append(input, add)
    tags.append(list, form, error, overrides)
    row.content.append(tags)
    targets.set(id, id === 'tikz' && files ? files.pack : row.element)
    targets.set(enabledKey, row.element)
    targets.set(aliasesKey, tags)

    // 草稿跟随语言重绘但不跨作用域；保存回包只更新对应作用域的草稿。
    const drafts: Record<Scope, string> = { user: '', workspace: '' }
    let issue: ReturnType<typeof aliasProblem>
    let layer = scope
    let editing = false
    async function save(key: string, value?: boolean | string[] | string) {
      const target = scope
      if (key === aliasesKey) {
        if (editing) return false
        editing = true
        add.disabled = true
      }
      const patch = value === undefined ? { clear: true } : { value }
      const response = await sdk.channel.request('renderers.save', { key, scope: target, ...patch })
      if (!active) return false
      if (key === aliasesKey) {
        editing = false
        add.disabled = false
      }
      const result = response.ok ? response.result as { ok: boolean; snapshot?: Snapshot } : undefined
      if (result?.snapshot && result.snapshot.revision >= state.revision) state = result.snapshot
      failed = !result?.ok && scope === target
      render()
      return result?.ok
    }

    input.oninput = () => {
      drafts[scope] = input.value
      issue = undefined
      showError()
    }
    function showError() {
      const invalid = issue ?? resolveAliases(id, prefs()).errors.find(Boolean)
      error.textContent = invalid ? t(invalid) : ''
      input.setAttribute('aria-invalid', String(!!issue))
    }
    form.onsubmit = async event => {
      event.preventDefault()
      const raw = input.value
      const target = scope
      issue = aliasProblem(id, raw, prefs())
      showError()
      if (issue) return input.focus()
      if (await save(aliasesKey, [...prefs()[id].aliases, raw.trim()]) && drafts[target] === raw) {
        drafts[target] = ''
        if (scope === target) {
          input.value = ''
          input.focus()
        }
      }
    }
    refresh.push(() => {
      if (layer !== scope) {
        layer = scope
        issue = undefined
        failed = false
        input.value = drafts[scope]
      }
      row.update(options())
      title.textContent = t('aliasTitle')
      input.placeholder = t('newAlias')
      input.setAttribute('aria-label', label + ' · ' + t('newAlias'))
      add.textContent = t('add')
      list.replaceChildren(title, primary)
      const { aliases } = prefs()[id]
      const { errors } = resolveAliases(id, prefs())
      aliases.forEach((alias, index) => {
        const remove = node('button', 'br-alias')
        const code = node('code', 'br-code')
        code.textContent = alias
        remove.append(code, '×')
        remove.setAttribute('aria-label', t('remove') + ' ' + alias)
        if (errors[index]) remove.setAttribute('aria-invalid', 'true')
        remove.onclick = () => { void save(aliasesKey, aliases.filter((_, i) => i !== index)) }
        list.append(remove)
      })
      showError()
      overrides.replaceChildren()
      for (const key of [enabledKey, aliasesKey]) {
        if (!state.overrides.includes(key)) continue
        if (scope === 'workspace') {
          const clear = node('button', 'br-button')
          clear.textContent = t(key === enabledKey ? 'toggleReset' : 'aliasesReset')
          clear.onclick = () => { void save(key) }
          overrides.append(clear)
        } else {
          const note = node('span', 'br-note')
          note.textContent = t(key === enabledKey ? 'toggleOverride' : 'aliasesOverride')
          overrides.append(note)
        }
      }
    })
  }

  return watch(sdk, latest => {
    if (state) {
      if (state.revision >= latest.revision) return
      state = latest
      render()
      return
    }
    state = latest
    scope = context.scopeState().scope
    if (state.runtime) files = resourcePanel(sdk, ui)
    ids.forEach(mount)
    root.append(group)
    if (files) root.append(files.section)
    render()
    sdk.locale?.onChange(render)
    context.onScopeChange(() => {
      scope = context.scopeState().scope
      render()
    })
    context.onLocateTarget(target => {
      if (!target) return
      const element = targets.get(target.key)
      if (!element) return
      if (target.kind === 'group' && element instanceof HTMLDetailsElement) element.open = true
      context.revealTarget?.(target, element)
    })
    // 先交付设置与定位目标；资源目录的执行机查询不占用设置页装载期。
    void files?.load()
  })
})
