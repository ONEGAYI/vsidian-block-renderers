import { resource, type Manager, type Outcome, type State } from './runtime'

export interface Storage {
  list(directory?: string): Promise<{ ok: true; entries: { path: string; kind: 'file' | 'directory' }[] } | { ok: false }>
  deleteFile(name: string): Promise<Outcome<null>>
  readFile(name: string): Promise<Outcome<string>>
  writeFile(name: string, content: string): Promise<Outcome<null>>
}

type Source = { mode: 'auto' | 'upstream' } | { mode: 'custom'; baseUrl: string }
export type Action = 'info' | 'source' | 'check' | 'open' | 'pick' | 'default' | 'download' | 'export' | 'exportAll' | 'import'
export interface Response {
  ok: boolean
  reason?: string
  customSupported?: boolean
  source?: Source
  state?: State
  progress?: Progress
}
interface Progress { completed: number; total: number }
interface Task { signal: AbortSignal; onProgress(progress: Progress): void }
export interface Migration extends Manager {
  setCustomSource?(source: { id: string; baseUrl: string } | undefined): Promise<Outcome<State>>
  download(target: undefined, options: Task & { source?: string }): Promise<Outcome<State>>
  chooseDirectory(mode: 'pick' | 'default'): Promise<Outcome<State>>
  openDirectory(): Promise<Outcome<State>>
  exportZip(target: { resource: string; version: string } | undefined, task: Task): Promise<Outcome<State>>
  importZip(task: Task): Promise<Outcome<State>>
}

const file = 'runtime-source.json'
const invalid = { ok: false, reason: 'source' }

function parseSource(value: unknown): Source | undefined {
  if (!value || typeof value !== 'object') return
  const { mode, baseUrl } = value as Record<string, unknown>
  if (mode === 'auto' || mode === 'upstream') return { mode }
  if (mode !== 'custom' || typeof baseUrl !== 'string' || baseUrl.length > 2048 ||
    !/^https:\/\//i.test(baseUrl) || /[\s\\?#]/.test(baseUrl)) return
  try {
    const url = new URL(baseUrl)
    if (!url.hostname || url.username || url.password) return
    if (!url.pathname.endsWith('/')) url.pathname += '/'
    return { mode, baseUrl: url.href }
  } catch {
    return
  }
}

// 来源偏好只经 setup.storage 保存在执行机。单包行只收到来源 ID，下载与
// ZIP 验证、目录选择、移除确认仍由平台负责；设置页没有传入路径的接口。
export function migration(manager: Migration, storage: Storage) {
  let source: Source | undefined
  let transfer: AbortController | undefined
  let progress: Progress | undefined
  const customSupported = !!manager.setCustomSource

  async function apply(next?: Source, previous = source) {
    if (next?.mode === 'custom') {
      return (await manager.setCustomSource?.({ id: 'custom', baseUrl: next.baseUrl }))?.ok
    }
    if (previous?.mode === 'custom') return (await manager.setCustomSource?.(undefined))?.ok
    return true
  }

  const loaded = storage.readFile(file).then(async result => {
    if (!result.ok) {
      // readFile 对「不存在」和「无法读取」都返回 error。只对首次使用设默认值。
      const list = await storage.list()
      if (list.ok && !list.entries.some(entry => entry.path === file)) source = { mode: 'auto' }
      return
    }
    try {
      const saved = parseSource(JSON.parse(result.value))
      if (saved && await apply(saved)) source = saved
    } catch {
      // 受损或旧宿主无法恢复自定义源时，等待用户重选，不尝试其它地址。
    }
  })

  return async (value: unknown): Promise<Response> => {
    if (!value || typeof value !== 'object' || 'scope' in value) return invalid
    await loaded
    const { action, version } = value as Record<string, unknown>
    if (action === 'progress') return { ok: true, progress }
    if (action === 'cancel') {
      transfer?.abort()
      return { ok: true }
    }
    if (action === 'info') {
      const result = await manager.check()
      return { ok: true, customSupported, source, state: result.ok ? result.value : undefined }
    }
    if (transfer) return { ok: false, reason: 'busy' }
    transfer = new AbortController()
    const task = { signal: transfer.signal, onProgress: (value: Progress) => { progress = value } }
    try {
      let result: Outcome<State>
      switch (action) {
        case 'source': {
          const next = parseSource(value)
          if (!next || !await apply(next)) return invalid
          if (!(await storage.writeFile(file, JSON.stringify(next))).ok) {
            if (!await apply(source, next)) source = undefined
            return { ok: false, reason: 'io' }
          }
          source = next
          return { ok: true, source }
        }
        case 'check': result = await manager.check(); break
        case 'open': result = await manager.openDirectory(); break
        case 'pick':
        case 'default': result = await manager.chooseDirectory(action); break
        case 'download':
          if (!source) return invalid
          result = await manager.download(undefined, { ...task, source: source.mode === 'auto' ? undefined : source.mode })
          break
        case 'export':
          if (typeof version !== 'string') return invalid
          result = await manager.exportZip({ resource, version }, task)
          break
        case 'exportAll': result = await manager.exportZip(undefined, task); break
        case 'import': result = await manager.importZip(task); break
        default: return invalid
      }
      return result.ok ? { ok: true, state: result.value } : result
    } finally {
      transfer = undefined
      progress = undefined
    }
  }
}
