import type { EditorSdk, ExecutionInput, ReferenceFailure, Source } from 'vsidian-addon-sdk'
import type { TikzInput } from './tikzInput.mjs'

type File = { name: string; reference: string }
type References = NonNullable<NonNullable<EditorSdk['renderers']>['references']>
const maxFiles = 127 // 另留一个位置给 main.tex

export function externalFiles(input: TikzInput) {
  const files = new Map<string, File>()
  const source = rewrite(input.source, files)
  return { document: { ...input, source }, files }
}

// 先解决读取，避免用户已允许程序「仅本次」后才发现需要另一次手势。
// Map 迭代会访问子图新引入的文件；相同路径只处理一次，不递归展开 TeX。
export async function prepareFiles(
  originals: ReadonlyMap<string, File>, snapshots: ReadonlyMap<string, Uint8Array>,
  references: References, source: Source, signal: AbortSignal,
): Promise<{ inputs: ExecutionInput[] } | { status: ReferenceFailure; reference?: string }> {
  const files = new Map(originals)
  const inputs: ExecutionInput[] = []
  let size = 0
  for (const file of files.values()) {
    const { reference, name } = file
    if (files.size > maxFiles || reference.length > 32768) return { status: 'too-large' }
    const bytes = snapshots.get(reference)
    const fragment = /\.(tex|tikz)$/.test(name)
    // 表格和位图通常不经过页面：宿主在执行时按原引用再核验并复制。
    const read = bytes ? { status: 'allowed' as const, bytes } : fragment
      ? await references.read(source, reference) : await references.query(source, reference)
    if (signal.aborted) return { status: 'expired' }
    if (read.status !== 'allowed') return { status: read.status, reference }
    if (!('bytes' in read)) {
      inputs.push(file)
      continue
    }
    if ((size += read.bytes.length) > 12_000_000) return { status: 'too-large', reference }
    if (fragment) {
      let text
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(read.bytes) }
      catch { return { status: 'inaccessible', reference } }
      const rewritten = rewrite(text, files)
      if (rewritten !== text) {
        inputs.push({ name, text: rewritten })
        continue
      }
    }
    inputs.push(bytes ? { name, bytes } : file)
  }
  return { inputs }
}

// 只收集围栏和导言区中的字面文件参数，不展开宏、不猜绝对路径。
// 未识别的 TeX 保持原文；是否允许读文件始终由来源服务和执行隔离决定。
function rewrite(source: string, files: Map<string, File>) {
  let last = 0
  const parts: string[] = []
  const controls = /%[^\n]*|\\([a-zA-Z@]+|.)/g
  const argument = /\{([^{}\\\n]*)\}/y
  for (let token; (token = controls.exec(source));) {
    const command = token[1]
    const start = token.index + token[0].length
    let index: number
    let extensions: RegExp
    switch (command) {
      case 'input':
        index = skip(source, start)
        extensions = /\.(tex|tikz)$/i
        break
      case 'includegraphics':
        index = options(source, source[start] === '*' ? start + 1 : start)
        extensions = /\.(png)$/i
        break
      case 'addplot':
      case 'pgfplotstableread':
        index = start
        if (command === 'addplot') {
          if (source[index] === '3') index++
          if (source[index] === '+') index++
          index = options(source, index)
          if (!source.startsWith('table', index)) {
            controls.lastIndex = index
            continue
          }
          index += 'table'.length
        }
        index = options(source, index)
        extensions = /\.(csv|tsv|dat|txt)$/i
        break
      default: continue
    }
    // 不重复扫描已消费的选项；未闭合括号也不会让长子图反复扫描到末尾。
    controls.lastIndex = index
    argument.lastIndex = index
    const reference = argument.exec(source)?.[1]
    if (!reference) continue
    const extension = extensions.exec(reference)?.[1]
    if (!extension || reference.trim() !== reference || reference.startsWith('//') ||
      !/^(?:[a-z]:\/)?[^\x00-\x1f\x7f\\{}%$#~^:*?"<>|]+$/i.test(reference)) continue
    let file = files.get(reference)
    if (!file) {
      file = { name: 'br' + (files.size + 1) + '.' + extension.toLowerCase(), reference }
      files.set(reference, file)
      if (files.size > maxFiles) return source
    }
    // 参数只占一行；替换不改变编译器诊断到原始行的映射。
    parts.push(source.slice(last, index + 1), file.name)
    last = argument.lastIndex - 1
    controls.lastIndex = argument.lastIndex
  }
  return last ? parts.join('') + source.slice(last) : source
}

function skip(text: string, i: number) {
  while (i < text.length) {
    if (/\s/.test(text[i])) i++
    else if (text[i] === '%') {
      i = text.indexOf('\n', i)
      if (i < 0) return text.length
    } else break
  }
  return i
}

// 花括号中的方括号是选项内容，例如 nodes near coords={x[y]}。
function options(text: string, i: number) {
  i = skip(text, i)
  if (text[i] !== '[') return i
  let depth = 0
  while (++i < text.length) {
    if (text[i] === '\\') i++
    else if (text[i] === '%') i = skip(text, i) - 1
    else if (text[i] === '{') depth++
    else if (text[i] === '}') depth--
    else if (text[i] === ']' && !depth) return skip(text, i + 1)
  }
  return text.length
}
