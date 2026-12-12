import { defineAddonPage, type RendererHandle } from 'vsidian-addon-sdk'
import { name, publisher } from '../package.json'
import { resolveAliases, type Snapshot, type Type } from './renderers'
import { watch } from './watch'
import { editorLabels } from './diagnostics'
import { waveDrom } from './wavedrom'
import { createTikz } from './tikz'

defineAddonPage(publisher + '.' + name, sdk => {
  const registry = sdk.renderers
  if (!registry) return
  const handles = new Map<Type, { handle: RendererHandle; aliases: string[] }>()
  sdk.onDispose(() => {
    for (const { handle } of handles.values()) handle.dispose()
    handles.clear()
  })
  const labels = editorLabels(sdk)
  const providers = { wavedrom: waveDrom(sdk, labels), tikz: createTikz(sdk, labels) }
  let latest: Snapshot | undefined
  function update(snapshot: Snapshot) {
    providers.wavedrom.update(snapshot)
    providers.tikz.update(snapshot)
  }
  const stop = sdk.themeEnvironment?.onChange(() => { if (latest) update(latest) })
  if (stop) sdk.onDispose(stop)
  return watch(sdk, snapshot => {
    const { effective, runtime } = snapshot
    latest = snapshot
    update(snapshot)
    for (const [key, { renderer }] of Object.entries(providers)) {
      const id = key as Type
      const current = handles.get(id)
      if (!effective[id].enabled || (id === 'tikz' && !runtime && effective.tikz.engine !== 'system')) {
        current?.handle.dispose()
        handles.delete(id)
        continue
      }
      const { aliases } = resolveAliases(id, effective)
      if (current) {
        const before = current.aliases
        if (before.length === aliases.length && aliases.every((alias, i) => alias === before[i])) continue
        if (current.handle.updateAliases?.(aliases)) {
          current.aliases = aliases
          continue
        }
        current.handle.dispose()
      }
      const handle = registry.register({ ...renderer, aliases, caseInsensitive: true })
      handles.set(id, { handle, aliases })
    }
  })
})
