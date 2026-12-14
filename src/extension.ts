import * as vscode from 'vscode'
import { cacheStore } from './cacheStore'
import { registerConverters, type ExportConverters } from './converters'
import { observe, readEngine, type Reader } from './runtime'
import { migration, type Migration, type Storage } from './migration'
import { observeTools, type ToolManager } from './tools'
import { messages } from './messages'
import { displayOptions, engines, ids, maxAliases, maxLength, maxPreamble, preambles, resolveAliases, types,
  type Preamble, type Preferences, type Scope, type Snapshot, type Type } from './renderers'

interface Settings {
  registerPage(page: { entry: string; css: string[] }): void
  registerDefinitions(defs: unknown[], groups: unknown[]): void
  get(): {
    values: Record<string, unknown>
    sources: Record<string, string>
    userValues?: Record<string, unknown>
  }
  update(scope: Scope, patch: Record<string, unknown>): Promise<{ ok: boolean }>
  clearWorkspaceOverride(key: string): Promise<{ ok: boolean }>
  onChanged(listener: () => void): { dispose(): void }
}

interface Setup {
  settings: Settings
  channel: { handle(topic: string, handler: (data: unknown) => unknown): void }
  runtimeResources?: Migration
  tools?: ToolManager
  storage: Storage
}

// 开发期仅声明当前消费的公开宿主契约（ONEGAYI/vsidian@a73cc00b）。
interface Vsidian {
  registerAddon(owner: { id: string }, definition: {
    setup(context: Setup): void
    enable(context: {
      pages: { registerEditor(page: { entry: string }): void }
      channel: Setup['channel']
      runtimeResources?: Reader
      exportConverters?: ExportConverters
      onDispose(callback: () => void): void
    }): void
  }): { ok: true; dispose(): void } | { ok: false; reason: string }
}

function preferences(values: Record<string, unknown> = {}): Preferences {
  function read(id: Type) {
    const enabled = values[id + '.enabled']
    const aliases = values[id + '.aliases']
    return {
      enabled: typeof enabled === 'boolean' ? enabled : true,
      appearance: displayOptions.appearance.find(v => v === values[id + '.appearance']) ?? types[id].appearance,
      width: displayOptions.width.find(v => v === values[id + '.width']) ?? types[id].width,
      aliases: Array.isArray(aliases) && aliases.length <= maxAliases &&
        aliases.every(value => typeof value === 'string' && value.length <= maxLength)
        ? aliases : [types[id].alias],
    }
  }
  function preamble(key: Preamble) {
    const text = values['tikz.' + key]
    return typeof text === 'string' && text.length <= maxPreamble ? text : ''
  }
  return {
    tikz: {
      ...read('tikz'), engine: values['tikz.engine'] === 'system' ? 'system' : 'portable',
      portablePreamble: preamble('portablePreamble'), systemPreamble: preamble('systemPreamble'),
    },
    wavedrom: read('wavedrom'),
  }
}

function setup({ settings, channel, runtimeResources, storage, tools }: Setup) {
  const perType = ids.flatMap(group => {
    const { name, alias } = types[group]
    return [
      {
        group, key: group + '.enabled', title: '启用 ' + name + ' · Enable ' + name,
        description: '开启或关闭 ' + name + ' 代码块渲染 · Enable or disable ' + name + ' diagram rendering',
        type: 'boolean', default: true,
      },
      {
        group, key: group + '.aliases', title: name + ' 别名 · Aliases',
        description: '额外识别的代码块语言标识（不区分大小写） · Additional code block language tags (case-insensitive)',
        type: 'array',
        items: { kind: 'string', maxLength }, maxItems: maxAliases, default: [alias],
      },
      ...(['appearance', 'width'] as const).map(field => ({
        group, key: group + '.' + field, type: 'string', default: types[group][field],
        title: name + ' ' + messages[field]['zh-cn'] + ' · ' + messages[field].en,
        description: field === 'appearance'
          ? '控制图形的浅色、深色或原始配色 · Choose light, dark, editor-matched, or original colors'
          : '超宽图形采用等比缩小还是横向滚动 · Scale wide diagrams to fit or scroll horizontally',
        enum: displayOptions[field],
        enumLabels: Object.fromEntries(displayOptions[field].map(key => [key, messages[key]])),
      })),
    ]
  })
  const definitions = [...perType, {
    group: 'tikz' as const, key: 'tikz.engine', title: 'TikZ 渲染引擎 · TikZ rendering engine',
    description: '选择免安装便携引擎或系统 LaTeX · Choose between the portable engine and system LaTeX',
    type: 'string',
    default: 'portable', enum: engines, enumLabels: {
      portable: messages.portable, system: messages.system,
    },
  }, ...preambles.map(field => ({
    group: 'tikz' as const, key: 'tikz.' + field, type: 'string', default: '', multiline: true, maxLength: maxPreamble,
    title: field === 'portablePreamble'
      ? 'TikZ 便携导言区 · TikZ portable preamble'
      : 'TikZ 系统 LaTeX 导言区 · TikZ system LaTeX preamble',
    description: field === 'portablePreamble'
      ? messages.portableInfo['zh-cn'] + ' · ' + messages.portableInfo.en
      : messages.systemInfo['zh-cn'] + ' · ' + messages.systemInfo.en,
  }))]
  settings.registerDefinitions(definitions, ids.map(key => ({ key, title: types[key].name })))
  settings.registerPage({ entry: 'dist/settings.js', css: ['dist/settings.css'] })

  let revision = 0
  let runtime: Snapshot['runtime']
  let states: Snapshot['tools']
  let toolsRevision = 0
  function snapshot(): Snapshot {
    const { values, userValues, sources } = settings.get()
    return {
      revision, runtime, tools: states, toolsRevision, user: preferences(userValues), effective: preferences(values),
      overrides: Object.keys(sources).filter(key => sources[key] === 'workspace'),
    }
  }

  // 公开通道为页面发起的请求/响应。用版本号补齐两次请求间的变化；
  // 每页至多挂一条请求，无变化时限时释放，已关页不会积累订阅。
  const waiting = new Set<() => void>()
  function changed() {
    revision++
    for (const finish of waiting) finish()
  }
  if (storage) channel.handle('renderers.cache', cacheStore(storage))
  const system = tools && observeTools(tools, value => {
    states = value
    toolsRevision++
    changed()
  })
  function checkSystem() {
    if (!system) return
    const { tikz } = preferences(settings.get().values)
    if (tikz.enabled && tikz.engine === 'system') system.start()
  }
  checkSystem()
  settings.onChanged(() => { checkSystem(); changed() })
  const dependency = system?.dependency
  if (dependency) channel.handle('tikz.dependency', dependency)
  if (runtimeResources) {
    const registered = observe(runtimeResources, value => {
      runtime = value
      changed()
    })
    if (registered && storage) channel.handle('resources.manage', migration(runtimeResources, storage))
  }
  channel.handle('renderers.watch', known => {
    if (known !== revision) return snapshot()
    return new Promise<Snapshot>(resolve => {
      const finish = () => {
        clearTimeout(timer)
        waiting.delete(finish)
        resolve(snapshot())
      }
      const timer = setTimeout(finish, 20000)
      waiting.add(finish)
    })
  })
  channel.handle('renderers.save', async data => {
    if (!data || typeof data !== 'object') return { ok: false }
    const { scope, key, value, clear } = data as Record<string, unknown>
    const def = definitions.find(d => d.key === key)
    if (!def || (scope !== 'user' && scope !== 'workspace')) return { ok: false }
    if (clear === true) {
      if (scope !== 'workspace') return { ok: false }
      const { ok } = await settings.clearWorkspaceOverride(def.key)
      return { ok, snapshot: snapshot() }
    }
    let next = value
    if (def.type === 'array') {
      if (!Array.isArray(value) || value.some(alias => typeof alias !== 'string')) return { ok: false }
      const prefs = scope === 'user' ? snapshot().user : snapshot().effective
      const { aliases, errors } = resolveAliases(def.group, {
        ...prefs, [def.group]: { ...prefs[def.group], aliases: value },
      })
      if (errors.some(Boolean)) return { ok: false }
      next = aliases
    } else if ('enum' in def && def.enum) {
      if (!def.enum.some(option => option === value)) return { ok: false }
    } else if (def.type === 'string') {
      if (typeof value !== 'string' || value.length > maxPreamble) return { ok: false }
    } else if (typeof value !== 'boolean') return { ok: false }
    const { ok } = await settings.update(scope, { [def.key]: next })
    return { ok, snapshot: snapshot() }
  })
  return { snapshot, settings, dependency }
}

export function activate(context: vscode.ExtensionContext) {
  const host = vscode.extensions.getExtension<Vsidian>('onegayi.vsidian')?.exports
  if (!host) return
  let state: ReturnType<typeof setup>
  const registration = host.registerAddon(context.extension, {
    setup(ctx) { state = setup(ctx) },
    enable(ctx) {
      const reader = ctx.runtimeResources
      if (reader) ctx.channel.handle('tikz.runtime', version => readEngine(reader, version))
      ctx.pages.registerEditor({ entry: 'dist/editor.js' })
      if (ctx.exportConverters?.supportsPreflight) {
        const converters = registerConverters(ctx.exportConverters, state.snapshot, reader,
          vscode.env.language.startsWith('zh'), state.dependency)
        const settings = state.settings.onChanged(converters.update)
        ctx.onDispose(() => {
          settings.dispose()
          converters.dispose()
        })
      }
    },
  })
  if (registration.ok) context.subscriptions.push(registration)
}
