// V06（#797）公开宿主资源契约的最小消费面。版本和路径不取自工作区或围栏。
export const resource = 'tikz'
export type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string }
export interface State {
  host: string
  remote: boolean
  directory: string
  versions: readonly {
    resource: string
    version: string
    status: 'ready' | 'missing' | 'invalid' | 'incompatible' | 'inaccessible'
    selected: boolean
  }[]
}
export interface Manager {
  register(manifests: readonly Manifest[]): Outcome<void>
  check(): Promise<Outcome<State>>
  onChanged(listener: (state: State) => void): void
}
export interface Reader {
  read(resource: string, name: string): Promise<Outcome<{ version: string; bytes: Uint8Array }>>
}
export interface Runtime {
  status: State['versions'][number]['status'] | 'checking'
  version?: string
}
export interface Engine {
  worker: string
  assets: { wasm: string; dump: string; files: Record<string, string> }
  fonts: Record<string, string>
}

interface Manifest {
  resource: string
  version: string
  platform: string
  arch: string
  compatible: boolean
  files: { name: string; size: number; sha256: string }[]
  sources: { id: string; urls: Record<string, string> }[]
}

// 锁定完整附件。切片为 UTF-8 解码后的 JS 下标，右端不含。
// 仅从 V06 核验后的附件提取 Worker 字符串、纯数据及字体，绝不加载插件入口。
const releases = [
  {
    version: '0.4.0', assets: [514505, 4612928], fontCount: 155, texCount: 264,
    files: [
      { name: 'main.js', size: 4810141, sha256: '7e76908792cd881db9e53f9b4b153237de30233b3667a4ae1b77f864e6ef0c59' },
      { name: 'styles.css', size: 2110602, sha256: '4bcbbd081b5882db0f975cf6524fc55c5c3352ae9a918af8d33c8fa860a040be' },
    ],
  },
  {
    version: '0.3.0', assets: [514212, 4601795], fontCount: 152, texCount: 252,
    files: [
      { name: 'main.js', size: 4790926, sha256: '435fc5fc01d32663290b95cba6394da7a119e51e6b58738d7df478998153c545' },
      { name: 'styles.css', size: 2075149, sha256: 'f5248e90c3c03a144dda7f8fab5d35f9814645e4d93e43f685563d62f6df6461' },
    ],
  },
]

export function observe(manager: Manager, notify: (runtime: Runtime) => void) {
  const manifests = releases.map(({ version, files }) => {
    const base = 'https://github.com/JackVinati/tikzjax-next/releases/download/' + version + '/'
    const urls = Object.fromEntries(files.map(file => [file.name, base + file.name]))
    return { resource, version, files, platform: 'any', arch: 'any', compatible: true, sources: [{ id: 'upstream', urls }] }
  })
  if (!manager.register(manifests).ok) return false
  let current: Runtime = { status: 'checking' }
  notify(current)
  const update = (state: State) => {
    const versions = state.versions.filter(v => v.resource === resource)
    const selected = versions.find(v => v.selected && v.status === 'ready')
    const status = selected ? 'ready' : versions.find(v => v.status !== 'missing')?.status ?? 'missing'
    if (current.status === status && current.version === selected?.version) return
    current = { status, version: selected?.version }
    notify(current)
  }
  manager.onChanged(update)
  void manager.check().then(result => {
    if (current.status !== 'checking') return
    if (result.ok) update(result.value)
    else notify({ status: 'inaccessible' })
  })
  return true
}

export async function readEngine(reader: Reader, version: unknown): Promise<Engine | null> {
  const release = releases.find(item => item.version === version)
  if (!release) return null
  const decoded: string[] = []
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  try {
    for (const file of release.files) {
      const result = await reader.read(resource, file.name)
      // 用户可能在两次读取之间切换或移除版本。
      if (!result.ok || result.value.version !== version || result.value.bytes.length !== file.size) return null
      decoded.push(utf8.decode(result.value.bytes))
    }
    const [script, css] = decoded
    const [start, end] = release.assets
    // 两版 Worker 均为单引号字面量，只包含这三种转义。
    const worker = script.slice(9307, start - 5).replace(/\\([\\'n])/g, (_, c) => c === 'n' ? '\n' : c)
    const assets = JSON.parse(script.slice(start, end).replace(/([{,])(wasm|dump|files):/g, '$1"$2":'))
    const fonts: Record<string, string> = {}
    for (const [, family, data] of css.matchAll(/@font-face\{font-family:([\w-]+);src:url\(data:font\/woff2;base64,([\w+/=]+)\)/g)) {
      fonts[family] = data
    }
    if (Object.keys(fonts).length !== release.fontCount || Object.keys(assets.files).length !== release.texCount) return null
    return { worker, assets, fonts }
  } catch {
    return null
  }
}
