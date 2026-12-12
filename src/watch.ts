import type { PageSdk } from 'vsidian-addon-sdk'
import type { Snapshot } from './renderers'

// 工厂只需等待首个快照。后续始终串行续订；宿主 20 秒无变化时回送相同版本。
export function watch(sdk: PageSdk, apply: (state: Snapshot) => void) {
  let active = true
  let revision: number | null = null
  sdk.onDispose(() => { active = false })
  async function next(): Promise<void> {
    const response = await sdk.channel.request('renderers.watch', revision, { timeoutMs: 25000 })
    if (!active) return
    if (response.ok) {
      const state = response.result as Snapshot
      if (state.revision !== revision) apply(state)
      revision = state.revision
    } else if (response.reason !== 'timeout') {
      return
    }
    void next()
  }
  return next()
}
