import { createHash } from 'node:crypto'
import type { Storage } from './migration'

const directory = 'render-cache'
const diskLimit = 64 * 1024 * 1024
const memoryLimit = 16 * 1024 * 1024
const refused = { ok: false }

interface Entry { path: string; bytes: number; key: string }

// 公开 storage.list 没有元数据。文件名记录写入时间与字节数，统计和淘汰不必读所有图。
// 完整性校验绑定键和内容，防止截断、同步工具写坏或交换两个来源的文件后仍命中。
function checksum(key: string, svg: string) {
  return createHash('sha256').update(key).update(svg).digest('base64url')
}

export function cacheStore(storage: Storage) {
  const memory = new Map<string, { svg: string; bytes: number }>()
  let memoryBytes = 0
  let epoch = 0
  let diskHits = 0
  function remember(key: string, svg: string) {
    const bytes = Buffer.byteLength(svg)
    memoryBytes += bytes - (memory.get(key)?.bytes ?? 0)
    memory.delete(key)
    memory.set(key, { svg, bytes })
    for (const [old, entry] of memory) {
      if (memoryBytes <= memoryLimit && memory.size <= 128) break
      memory.delete(old)
      memoryBytes -= entry.bytes
    }
  }
  async function list() {
    const result = await storage.list(directory)
    if (!result.ok) return
    const entries: Entry[] = []
    let bytes = 0
    for (const { path, kind } of result.entries) {
      if (kind !== 'file') continue
      const match = /^render-cache\/\d{13}-(\d{1,7})-([\w-]{43})\.brc$/.exec(path)
      if (!match) continue
      bytes += Number(match[1])
      entries.push({ path, bytes: Number(match[1]), key: match[2] })
    }
    return { entries, bytes }
  }

  async function handle(data: unknown) {
    if (!data || typeof data !== 'object') return refused
    const { action, key, svg, epoch: token } = data as Record<string, unknown>
    if (action === 'clear' || action === 'info') {
      if (action === 'clear') {
        epoch++
        memory.clear()
        memoryBytes = diskHits = 0
        const files = await list()
        if (!files) return refused
        for (const { path } of files.entries) await storage.deleteFile(path)
      }
      const files = await list()
      return files ? {
        ok: action === 'info' || !files.entries.length, bytes: files.bytes, count: files.entries.length,
        memoryBytes, diskHits,
      } : refused
    }
    if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return refused
    const id = Buffer.from(key, 'hex').toString('base64url')
    if (action === 'get') {
      const cached = memory.get(id)
      if (cached) {
        remember(id, cached.svg)
        return { ok: true, epoch, hit: 'memory', svg: cached.svg }
      }
      const file = (await list())?.entries.find(entry => entry.key === id)
      if (file) {
        const read = await storage.readFile(file.path)
        if (read.ok && Buffer.byteLength(read.value) === file.bytes) {
          const svg = read.value.slice(44)
          if (read.value.startsWith(checksum(id, svg) + '\n')) {
            remember(id, svg)
            diskHits++
            return { ok: true, epoch, hit: 'disk', svg }
          }
        }
      }
      return { ok: true, epoch }
    }
    if (action !== 'put' || token !== epoch || typeof svg !== 'string' || !svg || svg.length > 8 * 1024 * 1024) {
      return refused
    }
    const dataFile = checksum(id, svg) + '\n' + svg
    const size = Buffer.byteLength(dataFile)
    if (size > 8 * 1024 * 1024) return refused
    remember(id, svg)
    const files = await list()
    if (!files) return refused
    let count = files.entries.length
    for (const file of files.entries.sort((a, b) => a.path.localeCompare(b.path))) {
      if (file.key !== id && count < 256 && files.bytes + size <= diskLimit) continue
      if (!(await storage.deleteFile(file.path)).ok) return refused
      files.bytes -= file.bytes
      count--
    }
    return storage.writeFile(directory + '/' + Date.now() + '-' + size + '-' + id + '.brc', dataFile)
  }

  // 同一设置页与多个编辑器共用一条写入顺序；清理后不接受老请求补写。
  let queue = Promise.resolve()
  return (data: unknown) => {
    const task = queue.then(() => handle(data)).catch(() => refused)
    queue = task.then(() => {})
    return task
  }
}
