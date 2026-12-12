import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const helper = fileURLToPath(new URL('../tools/hiddenDesktop.ps1', import.meta.url))

// Playwright 及其所有子进程都要在同一隔离窗口站中运行。仅隐藏 CLI 不能隔离 Electron。
export function ensureTestDesktop() {
  if (process.platform !== 'win32') return
  const child = Boolean(process.env.VSIDIAN_INSTALLED_DESKTOP)
  if (!child && !process.argv[1]) throw new Error('An installed test needs a script entry point')
  const config = child ? { verify: true } : {
    executable: process.execPath, args: process.argv.slice(1), cwd: process.cwd(), parentPid: process.pid,
  }
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper,
    Buffer.from(JSON.stringify(config)).toString('base64'),
  ], { windowsHide: true, stdio: 'inherit', timeout: child ? 15000 : 15 * 60000 })
  if (result.error) throw result.error
  if (!child) process.exit(result.status ?? 1)
  if (result.status !== 0) throw new Error('Windows desktop isolation check failed; VS Code was not launched')
}
