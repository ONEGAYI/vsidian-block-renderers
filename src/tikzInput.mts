// 两种引擎共用的片段语义。行号均从 1 开始，映射只覆盖实际写入的行。
export const sourceLimit = 65536
export type Origin = { kind: 'block' | 'settings'; line: number } | { kind: 'generated' }
export interface TikzInput {
  kind: 'commands' | 'picture' | 'preamble' | 'document'
  source: string
  origins: Origin[]
}

const declarations = new Set([
  'usepackage', 'RequirePackage', 'usetikzlibrary', 'usepgflibrary', 'usepgfplotslibrary',
  'tikzset', 'tikzstyle', 'pgfkeys', 'pgfplotsset', 'definecolor', 'colorlet', 'DeclareMathOperator',
])
const macros = new Set(['def', 'gdef', 'edef', 'xdef', 'newcommand', 'renewcommand', 'providecommand'])

// 只看顶层控制序列，不展开宏。先消费转义字符，避免把 \% 或 \\ 当作注释或命令。
// 这只是文档分型，不用作文件访问或程序执行的安全边界。
function classify(code: string) {
  let depth = 0
  let naming = false
  let declarationsSeen = false
  let body: number | undefined
  let picture = false
  let documentBody = false
  const tokens = /%[^\n]*|\\begin\s*\{(tikzpicture|document)\}|\\([a-zA-Z@]+|.)|[{}]/g
  for (const match of code.matchAll(tokens)) {
    const [token, env, command] = match
    if (token.startsWith('%')) continue
    if (token === '{') { depth++; naming = false; continue }
    if (token === '}') { depth = Math.max(0, depth - 1); continue }
    if (depth) continue
    if (naming) { naming = false; continue }
    if (command === 'documentclass') return { kind: 'document' as const }
    if (env === 'document') documentBody = true
    if (env === 'tikzpicture') picture = true
    if (body !== undefined) continue
    if (declarations.has(command) || macros.has(command)) {
      declarationsSeen = true
      naming = macros.has(command)
    } else body = match.index
  }
  let cut = declarationsSeen ? body ?? code.length : 0
  const start = code.lastIndexOf('\n', cut - 1) + 1
  if (cut && !code.slice(start, cut).trim()) cut = start
  const kind = declarationsSeen ? 'preamble' : picture ? 'picture' : 'commands'
  return { kind, cut, picture, documentBody } as const
}

export function prepareTikz(code: string, preamble = ''): TikzInput {
  const block = code.replace(/\r\n?/g, '\n')
  const shape = classify(block)
  const origins: Origin[] = []
  const parts: string[] = []
  function add(text: string, kind: Origin['kind'] = 'generated', first = 1) {
    parts.push(text)
    const lines = text.split('\n').length
    for (let i = 0; i < lines; i++) {
      origins.push(kind === 'generated' ? { kind } : { kind, line: first + i })
    }
  }
  if (shape.kind === 'document') {
    add(block, 'block')
  } else {
    if (preamble) add(preamble.replace(/\r\n?/g, '\n'), 'settings')
    if (shape.documentBody) add(block, 'block')
    else {
      const prefix = block.slice(0, shape.cut)
      if (prefix) add(prefix.replace(/\n$/, ''), 'block')
      add('\\begin{document}')
      if (!shape.picture) add('\\begin{tikzpicture}')
      add(block.slice(shape.cut), 'block', prefix.split('\n').length)
      if (!shape.picture) add('\\end{tikzpicture}')
      add('\\end{document}')
    }
  }
  return { kind: shape.kind, source: parts.join('\n'), origins }
}

// bodyLine 是引擎在自动前缀之后写入 source 的起始行，不能假设总是 2。
export function inputOrigin(input: TikzInput, line?: number, bodyLine = 1): Origin | undefined {
  if (!line || !Number.isInteger(line) || !Number.isInteger(bodyLine) || bodyLine < 1) return
  return input.origins[line - bodyLine]
}

// R01：XeTeX 默认驱动生成的 XDV 在 dvisvgm 中会丢曲线；单独补位图 special。
// 完整文档自带类和导言区，不叠加片段的默认字体或用户宏。
export function systemDocument(input: TikzInput): TikzInput {
  const prefix = [
    '\\def\\pgfsysdriver{pgfsys-dvisvgm.def}',
    '\\makeatletter',
    '\\AddToHook{begindocument/end}{\\def\\Ginclude@bmp#1{\\special{dvisvgm:img ' +
      '\\the\\Gin@req@width\\space \\the\\Gin@req@height\\space #1}}}',
    '\\makeatother',
  ]
  if (input.kind !== 'document') prefix.push(
    '\\documentclass[tikz,border=2pt]{standalone}',
    '\\usepackage{fontspec}',
    '\\IfFontExistsTF{FandolSong-Regular.otf}{\\setmainfont{FandolSong-Regular.otf}}{}',
  )
  return {
    kind: input.kind, source: [...prefix, input.source].join('\n'),
    origins: [...prefix.map(() => ({ kind: 'generated' as const })), ...input.origins],
  }
}
