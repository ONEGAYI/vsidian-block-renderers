import type { DependencyChange, EditorSdk, ExecutionInput, ReferenceFailure, ReferenceRead, Source } from 'vsidian-addon-sdk'
import type { TikzInput } from './tikzInput.mjs'

type File = { name: string; reference: string }
type References = NonNullable<NonNullable<EditorSdk['renderers']>['references']>
const maxFiles = 127 // 另留一个位置给 main.tex

// 订阅随挂载而非单次编译存活。文件删除后保留订阅，才能收到恢复通知。
export function trackFiles(
  refs: References, source: Source, signal: AbortSignal,
  change: (path: string, event: DependencyChange) => void,
) {
  const watching = new Map<string, { dispose(): void }>()
  function retain(files: ReadonlyMap<string, File>) {
    for (const [path, subscription] of watching) {
      if (files.has(path)) continue
      watching.delete(path)
      subscription.dispose()
    }
  }
  signal.addEventListener('abort', () => retain(new Map()), { once: true })
  return {
    retain,
    subscribe(path: string) {
      if (!refs.watch || watching.has(path) || signal.aborted) return
      const subscription = refs.watch(source, path, event => {
        if (!signal.aborted && watching.get(path) === subscription) change(path, event)
      })
      watching.set(path, subscription)
    },
  }
}

export function externalFiles(input: TikzInput) {
  const files = new Map<string, File>()
  const source = rewrite(input.source, files)
  return { document: { ...input, source }, files }
}

// 先解决读取，避免用户已允许程序「仅本次」后才发现需要另一次手势。
// Map 迭代会访问子图新引入的文件；相同路径只处理一次，不递归展开 TeX。
export async function prepareFiles(
  originals: ReadonlyMap<string, File>, snapshots: ReadonlyMap<string, Uint8Array>,
  readFile: (reference: string) => Promise<ReferenceRead>, signal: AbortSignal, tracking?: ReturnType<typeof trackFiles>,
): Promise<{ inputs: ExecutionInput[]; files: Map<string, Uint8Array>; reusable: boolean } |
  { status: ReferenceFailure; reference?: string }> {
  const files = new Map(originals)
  const contents = new Map<string, Uint8Array>()
  const inputs: ExecutionInput[] = []
  let reusable = true
  let size = 0
  function failed(status: ReferenceFailure, reference?: string) {
    // 父图已换掉子图，即使新引用缺权，也应停掉已移除的旧订阅。
    tracking?.retain(files)
    return { status, reference }
  }
  for (const file of files.values()) {
    const { reference, name } = file
    if (files.size > maxFiles || reference.length > 32768) return failed('too-large')
    const snapshot = snapshots.get(reference)
    const fragment = /\.(tex|tikz)$/.test(name)
    // query 不能建立订阅。主动申请后再静默读，区分仅本次快照和可持续访问的文件。
    const read = await readFile(reference)
    if (signal.aborted) return { status: 'expired' }
    let bytes: Uint8Array
    if (read.status === 'allowed') {
      tracking?.subscribe(reference)
      bytes = read.bytes
    } else {
      if (read.status !== 'permission-required' || !snapshot) return failed(read.status, reference)
      reusable = false
      bytes = snapshot
    }
    if ((size += bytes.length) > 12_000_000) return failed('too-large', reference)
    contents.set(reference, bytes)
    if (fragment) {
      let text
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      catch { return failed('inaccessible', reference) }
      const rewritten = rewrite(text, files)
      if (rewritten !== text) {
        inputs.push({ name, text: rewritten })
        continue
      }
    }
    inputs.push(snapshot ? { name, bytes } : file)
  }
  tracking?.retain(files)
  return { inputs, files: contents, reusable }
}

// 只收集围栏和导言区中的字面文件参数，不展开宏、不猜绝对路径。
// 未识别的 TeX 保持原文；是否允许读文件始终由来源服务和执行隔离决定。
function rewrite(source: string, files: Map<string, File>) {
  let last = 0
  let limit = Infinity
  let braces = 0
  let skipped = 0
  const parts: string[] = []
  const controls = /%[^\r\n]*|\\([a-zA-Z@]+|.)|[{}]/g
  const verbatim = /\*?(\S)[^\r\n]*?\1/y
  const argument = /\{([^{}\\\n]*)\}/y
  for (let token; (token = controls.exec(source));) {
    if (token.index >= limit) break
    const command = token[1]
    const start = controls.lastIndex
    // 顶层 \iffalse 常用作多行注释。跳过时只计嵌套，不执行条件或展开宏。
    if (skipped) {
      if (command?.startsWith('if')) skipped++
      else if (command === 'fi' || command === 'else' && skipped === 1) skipped--
      continue
    }
    if (command === 'verb') {
      verbatim.lastIndex = start
      if (verbatim.test(source)) controls.lastIndex = verbatim.lastIndex
      continue
    }
    if (token[0] === '{') { braces++; continue }
    if (token[0] === '}') { braces = Math.max(0, braces - 1); continue }
    // 宏定义和其他参数内的结束符不是当前文件的结束符。保留源码尾部和行映射；
    // \endinput 只在本文件行末生效，同行余下的命令仍会执行。
    if (!braces) {
      if (command === 'iffalse') { skipped = 1; continue }
      if (command === 'end' && source.startsWith('{document}', skip(source, start))) break
      if (command === 'endinput' && limit === Infinity) limit = lineEnd(source, start)
    }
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
    if (!reference || argument.lastIndex > limit) continue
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

function lineEnd(text: string, i: number) {
  const offset = text.slice(i).search(/[\r\n]/)
  return offset < 0 ? text.length : i + offset
}

function skip(text: string, i: number) {
  while (i < text.length) {
    if (/\s/.test(text[i])) i++
    else if (text[i] === '%') i = lineEnd(text, i)
    else break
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
