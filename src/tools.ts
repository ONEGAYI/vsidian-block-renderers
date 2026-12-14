import files from './texlive.json'
import { checkDependency, texLive } from './texlive'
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
  registerDynamic?(tool: string, profile: Profile, discover: (path: string, refresh: boolean) => Promise<string[]>): boolean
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
  const discover = texLive()
  const current: Partial<Record<Program, State>> = {}
  const installed = new Map<Program, { path: string; runtime: string[] }>()
  for (const tool of programs) {
    const dll = tool === 'xelatex' && process.platform === 'win32' ? files.windows : []
    const runtime = [...files.common, ...files[tool], ...dll]
    const profile: Profile = {
      args: args[tool], runtime,
      runtimePaths: { TEXMFCNF: ['.', 'texmf-dist/web2c'], TEXMFROOT: ['.'] }, windowsRuntimeAlias: true,
    }
    // 旧宿主仍按 0.1.1 的静态契约工作；动态模式不再强制安装可选宏包和某一字号。
    if (!manager.registerDynamic) {
      if (!manager.register(tool, profile)) return
    } else {
      profile.runtime = runtime.filter(file => !file.includes('/texmf-dist/tex/') && !file.includes('/public/'))
      let attempt = 0
      if (!manager.registerDynamic(tool, profile, async (path, refresh) => {
        // 配置草稿、复查和执行可以交错。只有程序解析使用的清单能参与失败诊断。
        const ticket = refresh ? undefined : ++attempt
        const extra = await discover(tool, path, refresh)
        if (ticket === attempt && (!current[tool]?.path || current[tool]?.path === path)) {
          const before = installed.get(tool)
          const runtime = profile.runtime.concat(extra)
          if (before?.path !== path || before.runtime.length !== runtime.length ||
            runtime.some((file, index) => before.runtime[index] !== file)) installed.set(tool, { path, runtime })
        }
        return extra
      })) return
    }
  }
  let states: ToolStates = { xelatex: 'checking', dvisvgm: 'checking' }
  notify(states)
  function update(state: State) {
    const tool = programs.find(name => name === state.tool)
    if (!tool) return
    const before = current[tool]
    if (before?.status === state.status && before.path === state.path && before.missingRuntime === state.missingRuntime) return
    current[tool] = state
    if (state.status !== 'available' || state.missingRuntime || !state.path || installed.get(tool)?.path !== state.path) {
      installed.delete(tool)
    }
    if (state.status === 'available' && state.path && !manager.registerDynamic) {
      installed.set(tool, { path: state.path, runtime: [...files.common, ...files[tool]] })
    }
    // 宿主的 available 只说明程序路径已核验。编辑器不接收本机路径或清单名。
    states = { ...states, [tool]: state.missingRuntime ? 'unavailable' : state.status }
    notify(states)
  }
  manager.onChanged(update)
  let started = false
  function start() {
    if (started) return
    started = true
    for (const tool of programs) {
      if (current[tool]) continue
      void manager.check(tool).then(state => {
        if (!current[tool]) update(state ?? { tool, status: 'unavailable' })
      })
    }
  }
  async function dependency(data: unknown) {
    if (!data || typeof data !== 'object') return 'unknown'
    const { tool, file } = data as Record<string, unknown>
    if ((tool !== 'xelatex' && tool !== 'dvisvgm') || typeof file !== 'string') return 'unknown'
    const entry = installed.get(tool)
    const verified = current[tool]
    if (!entry || verified?.status !== 'available' || verified.missingRuntime || verified.path !== entry.path) return 'unknown'
    const result = await checkDependency(entry.path, entry.runtime, file).catch(() => 'unknown')
    return current[tool] === verified && installed.get(tool) === entry ? result : 'unknown'
  }
  return { start, dependency }
}
