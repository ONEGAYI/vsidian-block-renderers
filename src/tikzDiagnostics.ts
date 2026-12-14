import type { ExecutionResult } from 'vsidian-addon-sdk'
import { messages } from './messages'
import { inputOrigin, type Origin, type TikzInput } from './tikzInput.mjs'

export class TexFailure extends Error {
  constructor(message: string, readonly log: string[], readonly origin?: Origin,
    readonly summary?: (zh: boolean) => string) {
    super(message)
  }
}

export function toolLog(diagnostics: ExecutionResult['diagnostics']) {
  return diagnostics.flatMap(step => [
    step.tool + (step.exitCode === undefined ? '' : ' (' + step.exitCode + ')'),
    step.stdout, step.stderr,
  ].filter(Boolean))
}

export type DependencyLookup = (query: { tool: string; file: string }) => Promise<unknown>

// 仅解析工具明确报告的依赖，不把一般语法错误、笔记路径或系统字体族当成文件。
function missingFile(log: string) {
  const text = log.replace(/\r?\n(?:\(fontspec\)\s*)?/g, '')
  const library = /I did not find the (tikz|pgf) library ['\x60]([\w+.-]+)'/i.exec(text)
  if (library) return library[1].toLowerCase() + 'library' + library[2] + '.code.tex'
  // fontspec 常在错误标题中去掉扩展名；只从同一错误的源码行恢复明确指名的文件。
  const font = /The font "([^"\r\n]+)" cannot be found/i.exec(text)
  if (font) {
    const source = /^l\.\d+\s+.*?\{([\w@+.-]+\.(?:otf|ttf))\}/im.exec(log)?.[1]
    if (source && source.slice(0, -4) === font[1]) return source
  }
  const metric = /Font [^:\r\n]*?=([\w+.-]+)(?: at [\d.]+pt)? not loadable: Metric \(TFM\) file/i.exec(text)
  if (metric) return metric[1] + '.tfm'
  return /(?:LaTeX Error: File|I can't find file)\s*['"\x60]([\w@+.-]+)['"](?: not found)?/i.exec(text)?.[1]
    ?? /(?:The font|font file)\s*["'\x60]([\w@+.-]+\.(?:otf|ttf|pfb|tfm))["']\s+(?:cannot be found|not found)/i.exec(text)?.[1]
    ?? /(?:can't find|cannot find|failed to open) (?:the )?font (?:file )?['"\x60]?([\w@+.-]+\.(?:otf|ttf|pfb|tfm))\b/i.exec(text)?.[1]
}

export async function dependencyError(result: ExecutionResult, lookup?: DependencyLookup) {
  const step = result.diagnostics.at(-1)
  if (result.status !== 'error' || !step || step.exitCode === 0 ||
      (result.tool && step.tool !== result.tool)) return
  const { tool, stdout, stderr } = step
  let file = missingFile(stdout + '\n' + stderr)
  if (!file) {
    if (/Package fontspec Error:[\s\S]*?cannot be found/i.test(stdout + stderr)) {
      return (zh: boolean) => zh ? '字体加载失败。没有明确的字体文件名，无法核实 TeX Live 安装或白名单状态。'
        : 'Font load failed. No exact file name to verify against TeX Live or the rendering allowlist.'
    }
    return
  }
  let status = await lookup?.({ tool, file }).catch(() => 'unknown')
  // \usetikzlibrary 先找 tikzlibrary，再找同名 pgflibrary。不能只查第一个就报未装。
  if (status === 'absent' && file.startsWith('tikzlibrary')) {
    const alternate = file.replace(/^tikzlibrary/, 'pgflibrary')
    status = await lookup?.({ tool, file: alternate }).catch(() => 'unknown')
    if (status === 'included' || status === 'excluded') file = alternate
  }
  return (zh: boolean) => {
    switch (status) {
      case 'absent': return zh ? '当前 TeX Live 安装中未找到 ' + file + '，请检查拼写或补装所属宏包。'
        : file + ' was not found in this TeX Live installation. Check the name or install the package.'
      case 'excluded': return zh ? file + ' 已安装，但不在渲染白名单中。' + tool + ' 的隔离环境无法读取它。'
        : file + ' is installed but not on the rendering allowlist for ' + tool + '.'
      case 'included': return zh ? file + ' 已在渲染白名单中，但 ' + tool + ' 加载失败。请查看详细日志。'
        : file + ' is on the rendering allowlist, but ' + tool + ' could not load it. See the render log.'
      default: return zh ? '无法核实 ' + file + ' 的安装或白名单状态。请检查 TeX Live 文件索引。'
        : 'Could not verify ' + file + ' in the TeX Live installation or rendering allowlist.'
    }
  }
}

export async function systemFailure(document: TikzInput, result: Exclude<ExecutionResult, { status: 'ok' }>, lookup: DependencyLookup) {
  const { status, diagnostics, tool } = result
  const log = [status, ...toolLog(diagnostics)]
  const dependency = await dependencyError(result, lookup)

  // -file-line-error + -halt-on-error：只认失败编译步骤的唯一文件诊断。
  // l.N 没有文件身份，可能来自输入的子图或宏包；转换器也不提供源文件行号。
  const step = diagnostics.at(-1)
  const failure = () => new TexFailure('', log, undefined, dependency ?? (zh => {
    const locale = zh ? 'zh-cn' : 'en'
    const description = status === 'missing-output' ? messages.missingOutput : status === 'limit' ? messages.executionLimit
      : status === 'expired' ? messages.executionExpired : messages.executionFailed
    return ['TikZ', messages.system[locale], tool ?? step?.tool, description[locale]].filter(Boolean).join(' · ')
  }))
  if (status !== 'error' || step?.tool !== 'xelatex' || step.exitCode === 0 || (tool && tool !== step.tool)) {
    return failure()
  }
  const [error, conflict] = (step.stdout + '\n' + step.stderr).matchAll(/^([^\r\n]+?):(\d+):[ \t]*(.+)$/gm)
  if (!error || conflict) return failure()
  const [, file, line, message] = error
  const origin = /^(?:\.[\\/])?main\.tex$/.test(file) ? inputOrigin(document, Number(line)) : undefined
  return new TexFailure(message, log, origin, dependency)
}
