import { defineAddonPage, type RendererHandle } from 'vsidian-addon-sdk'
import { name, publisher } from '../package.json'
import { resolveAliases, type Type } from './renderers'
import { watch } from './watch'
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
  const tikz = createTikz(sdk)
  const providers = { wavedrom: waveDrom, tikz: () => tikz.renderer }
  return watch(sdk, ({ effective, runtime }) => {
    tikz.update(effective.tikz.enabled ? runtime : undefined, effective.tikz.portablePreamble)
    for (const [key, create] of Object.entries(providers)) {
      const id = key as Type
      const current = handles.get(id)
      if (!effective[id].enabled || (id === 'tikz' && !runtime)) {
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
      const handle = registry.register({ ...create(sdk), aliases, caseInsensitive: true })
      handles.set(id, { handle, aliases })
    }
  })
})
