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

export function systemFailure(document: TikzInput, result: Exclude<ExecutionResult, { status: 'ok' }>) {
  const { status, diagnostics, tool } = result
  const log = [status, ...toolLog(diagnostics)]

  // -file-line-error + -halt-on-error：只认失败编译步骤的唯一文件诊断。
  // l.N 没有文件身份，可能来自输入的子图或宏包；转换器也不提供源文件行号。
  const step = diagnostics.at(-1)
  const failure = () => new TexFailure('', log, undefined, zh => {
    const locale = zh ? 'zh-cn' : 'en'
    const description = status === 'missing-output' ? messages.missingOutput : status === 'limit' ? messages.executionLimit
      : status === 'expired' ? messages.executionExpired : messages.executionFailed
    return ['TikZ', messages.system[locale], tool ?? step?.tool, description[locale]].filter(Boolean).join(' · ')
  })
  if (status !== 'error' || step?.tool !== 'xelatex' || step.exitCode === 0 || (tool && tool !== step.tool)) {
    return failure()
  }
  const [error, conflict] = (step.stdout + '\n' + step.stderr).matchAll(/^([^\r\n]+?):(\d+):[ \t]*(.+)$/gm)
  if (!error || conflict) return failure()
  const [, file, line, message] = error
  const origin = /^(?:\.[\\/])?main\.tex$/.test(file) ? inputOrigin(document, Number(line)) : undefined
  return new TexFailure(message, log, origin)
}
