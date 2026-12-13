import type { EditorSdk, Source } from 'vsidian-addon-sdk'
import { version } from '../package.json'

type Files = ReadonlyMap<string, Uint8Array>
interface Recipe {
  engine: 'wavedrom' | 'portable' | 'system'
  engineVersion: string
  code: string
  palette: string
  /** 经包装、导言区与外观设置处理的实际编译输入，尚未改写外部路径。 */
  input?: string
  files?: Files
}
export interface CacheEntry {
  svg?: string
  save(svg: string): void
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

// 只把不透明的内容地址和产物交给宿主。来源句柄、配置、源码、文件名与字节均不落盘。
// 宽度只改变容器布局，不改变 SVG；配色使用已解析的调色板。
export async function lookup(
  sdk: EditorSdk, source: Source | undefined, signal: AbortSignal, recipe: Recipe, refresh = false,
): Promise<CacheEntry | undefined> {
  if (!source || signal.aborted || !crypto.subtle) return
  try {
    const partition = await sdk.renderers?.references?.cachePartition?.(source)
    if (!partition || signal.aborted) return
    const files = []
    for (const [path, bytes] of recipe.files ?? []) {
      files.push([path, await digest(new Uint8Array(bytes))])
      if (signal.aborted) return
    }
    const key = await digest(new TextEncoder().encode(JSON.stringify([
      1, version, partition, recipe.engine, recipe.engineVersion, recipe.code, recipe.palette, recipe.input, files,
    ])))
    if (signal.aborted) return
    const response = await sdk.channel.request('renderers.cache', { action: 'get', key })
    if (signal.aborted || !response.ok) return
    const result = response.result as { ok: boolean; epoch: number; svg?: string }
    if (!result?.ok) return
    return {
      svg: refresh ? undefined : result.svg,
      save(svg) {
        if (signal.aborted || (!refresh && result.svg)) return
        void sdk.channel.request('renderers.cache', { action: 'put', key, svg, epoch: result.epoch }).catch(() => {})
      },
    }
  } catch {
    // 缓存不可用时照常渲染；权限查询与实际编译不在此异常边界内。
    return
  }
}
