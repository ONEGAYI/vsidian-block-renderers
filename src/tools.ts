import files from './texlive.json'
import { programs, type Program, type ToolStates, type ToolStatus } from './renderers'

// V11/V12。路径由平台在执行机保存和复查，配置页外只需分发状态。
interface State { tool: string; status: ToolStatus; path?: string; missingRuntime?: string }
interface Profile {
  args: string[]
  runtime: string[]
  runtimePaths: Record<string, string[]>
  windowsRuntimeAlias: true
}
export interface ToolManager {
  register(tool: string, profile: Profile): boolean
  check(tool: string): Promise<State | undefined>
  onChanged(listener: (state: State) => void): void
}

// TeX Live 2025：只列出私有副本所需的安装文件，不随组件携带二进制。
const args = {
  xelatex: ['-no-pdf', '-no-shell-escape', '-no-parse-first-line', '-no-mktex=tex', '-no-mktex=tfm',
    '-interaction=nonstopmode', '-halt-on-error', '-file-line-error', '-recorder', 'main.tex'],
  dvisvgm: ['--no-fonts', '--no-mktexmf', '--embed-bitmaps', '--page=1', '--cache=none', '--no-specials=ps',
    '--output=out.svg', 'main.xdv'],
}

export function observeTools(manager: ToolManager, notify: (states: ToolStates) => void) {
  for (const tool of programs) {
    const dll = tool === 'xelatex' && process.platform === 'win32' ? files.windows : []
    if (!manager.register(tool, {
      args: args[tool], runtime: [...files.common, ...files[tool], ...dll],
      runtimePaths: { TEXMFCNF: ['.', 'texmf-dist/web2c'], TEXMFROOT: ['.'] }, windowsRuntimeAlias: true,
    })) return
  }
  const current: Partial<Record<Program, State>> = {}
  let states: ToolStates = { xelatex: 'checking', dvisvgm: 'checking' }
  notify(states)
  function update(state: State) {
    const tool = programs.find(name => name === state.tool)
    if (!tool) return
    const before = current[tool]
    if (before?.status === state.status && before.path === state.path && before.missingRuntime === state.missingRuntime) return
    current[tool] = state
    // 宿主的 available 只说明程序路径已核验。编辑器不接收本机路径或清单名。
    states = { ...states, [tool]: state.missingRuntime ? 'unavailable' : state.status }
    notify(states)
  }
  manager.onChanged(update)
  for (const tool of programs) {
    void manager.check(tool).then(state => {
      if (!current[tool]) update(state ?? { tool, status: 'unavailable' })
    })
  }
}
