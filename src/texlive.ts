import { open, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { Program } from './renderers'

// 只发现安装根下的 TeX 数据，绝不从文档、环境变量或搜索路径决定文件位置。
const seed = ['pgf', 'pgfplots', 'circuitikz', 'standalone', 'preview', 'fontspec', 'amsmath', 'amsfonts',
  'latex', 'base', 'tools', 'iftex', 'graphics', 'graphics-cfg', 'graphics-def', 'l3kernel', 'l3backend',
  'l3packages', 'xkeyval', 'xcolor', 'cm', 'lm', 'lm-math', 'fandol', 'tex-gyre', 'tex-gyre-math']
const macro = /^texmf-dist\/tex\/(?:generic|latex|xelatex)\/[^/]+\/.+\.(?:sty|tex|ltx|cls|cfg|def|fd|clo|ldf|enc|code)$/
const font = /^texmf-dist\/fonts\/(?:tfm|type1|opentype|truetype)\/[^/]+\/.+\.(?:otf|ttf|tfm|pfb)$/i
const library = /\/(?:tikz|pgf)library[^/]+\.code\.tex$/
const safe = (file: string) => file.length <= 378 && file.split('/').every(part =>
  /^[a-zA-Z0-9_+@.-]+$/.test(part) && !part.endsWith('.') && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))

interface Package { files: string[]; dependencies: string[] }
function packages(text: string, database: boolean) {
  const entries = new Map<string, Package>()
  function entry(name: string) {
    if (!entries.has(name)) entries.set(name, { files: [], dependencies: [] })
    return entries.get(name)!
  }
  let pkg: Package | undefined, folder = '', run = false
  for (const line of text.split(/\r?\n/)) {
    let file: string
    if (database) {
      if (!line.startsWith(' ')) {
        if (line.startsWith('name ')) pkg = entry(line.slice(5))
        if (line.startsWith('depend ')) pkg?.dependencies.push(line.slice(7))
        run = line.startsWith('runfiles ')
        continue
      }
      if (!run || !pkg) continue
      file = line.slice(1)
    } else {
      // 精简安装或只带 kpathsea 文件索引的离线副本，按实际包目录分组。
      if (line.startsWith('./') && line.endsWith(':')) { folder = line.slice(2, -1); continue }
      if (!line || !/^(tex|fonts)\//.test(folder)) continue
      file = 'texmf-dist/' + folder + '/' + line
      const parts = folder.split('/')
      pkg = entry(parts[0] === 'fonts' ? parts[3] : parts[2])
    }
    if (macro.test(file) || font.test(file)) pkg.files.push(file)
  }
  return entries
}

function selected(text: string, database: boolean) {
  const entries = packages(text, database)
  const names = new Set(seed)
  const files = new Set<string>()
  for (const [name, pkg] of entries) {
    if (pkg.files.some(file => library.test(file))) names.add(name)
  }
  // Set 迭代覆盖新加入的依赖（包括纯字体包），排除平台二进制和文档集合。
  for (const name of names) {
    const pkg = entries.get(name)
    if (!pkg) continue
    for (const file of pkg.files) files.add(file)
    for (const dep of pkg.dependencies) if (entries.get(dep)?.files.length) names.add(dep)
  }
  return [...files].filter(safe).sort()
}

async function regular(path: string) {
  if (relative(path, await realpath(path))) return false
  const info = await stat(path)
  return info.isFile() && info.nlink === 1
}

async function readIndex(index: string) {
  if (!await regular(index)) throw Error('Unsafe TeX Live index')
  const handle = await open(index, 'r')
  let text: string
  try {
    if ((await handle.stat()).size > 64_000_000) throw Error('TeX Live index too large')
    text = await handle.readFile('utf8')
  } finally { await handle.close() }
  return text
}

async function inventory(root: string, index: string) {
  const files = selected(await readIndex(index), index.endsWith('.tlpdb'))
  const available: string[] = []
  // 安装数据库可能滞后于磁盘。单个已卸载或重定向的可选项不妨碍其他包。
  for (let i = 0; i < files.length; i += 32) {
    const group = files.slice(i, i + 32)
    const valid = await Promise.all(group.map(file => regular(join(root, file)).catch(() => false)))
    available.push(...group.filter((_, j) => valid[j]))
  }
  return available
}

// 只用受信安装树的文件索引反查同名候选，不拼接页面提供的路径。
// 先确认磁盘实物再判断白名单，避免把卸载后残留的索引项误报为已安装。
export async function checkDependency(program: string, runtime: readonly string[], file: string) {
  if (!/^[\w@+.-]{1,180}\.(?:code\.tex|tex|sty|cls|cfg|def|fd|ltx|tfm|pfb|otf|ttf)$/i.test(file)) return 'unknown'
  const root = resolve(dirname(program), '../..')
  if (basename(dirname(dirname(program))).toLowerCase() !== 'bin' || dirname(root) === root) return 'unknown'
  const text = await readIndex(join(root, 'texmf-dist', 'ls-R'))
  if (!/^\.\/(?:tex|fonts)\//m.test(text)) return 'unknown'
  let folder = '', found = false
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('./') && line.endsWith(':')) { folder = line.slice(2, -1); continue }
    if (line.toLowerCase() !== file.toLowerCase() || !/^(?:tex|fonts)\//.test(folder)) continue
    const relative = 'texmf-dist/' + folder + '/' + line
    if (!safe(relative)) return 'unknown'
    try {
      if (!await regular(join(root, relative))) return 'unknown'
      if (runtime.includes('../../' + relative)) return 'included'
      found = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return 'unknown'
    }
  }
  return found ? 'excluded' : 'absent'
}

export function texLive() {
  const cache = new Map<string, { key: string; pending: Promise<string[]> }>()
  return async (tool: Program, path: string, refresh: boolean) => {
    const bin = dirname(path)
    const root = resolve(bin, '../..')
    if (basename(dirname(bin)).toLowerCase() !== 'bin' || dirname(root) === root) throw Error('Expected TeX Live bin')
    let index = join(root, 'tlpkg', 'texlive.tlpdb')
    const info = await stat(index).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e
      index = join(root, 'texmf-dist', 'ls-R')
      return stat(index)
    })
    const key = [index, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':')
    let cached = cache.get(root)
    if (refresh || !cached || cached.key !== key) {
      if (cache.size >= 2 && !cached) cache.clear()
      cached = { key, pending: inventory(root, index) }
      cache.set(root, cached)
      cached.pending.catch(() => { if (cache.get(root) === cached) cache.delete(root) })
    }
    const files = await cached.pending
    return files.filter(file => tool === 'xelatex' ? !file.endsWith('.pfb') : font.test(file))
      .map(file => '../../' + file)
  }
}
