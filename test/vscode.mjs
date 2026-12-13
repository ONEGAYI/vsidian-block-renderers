import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron } from 'playwright'
import { ensureTestDesktop } from './desktop.mjs'

// 只在一个确认框同时列出本次笔记及两个受信程序的实际位置时才可批准。
export async function checkSystemPrompt(page, source, file) {
  await page.getByText(/to run xelatex → dvisvgm\?/i).waitFor()
  const body = await page.locator('body').innerText()
  const normalized = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)
  assert.equal(normalized(body.match(/Source note: ([^\r\n]+)/)[1]), normalized(source))
  const paths = [...body.matchAll(/(xelatex|dvisvgm) · Program path: ([^\r\n]+)(?:\r?\nConfigured path: ([^\r\n]+))?/gi)]
  assert.deepEqual(paths.map(match => match[1]), ['xelatex', 'dvisvgm'])
  for (const [, name, actual, configured] of paths) {
    assert.equal(normalized(actual), normalized(realpathSync(file(name))))
    assert.equal(normalized(configured ?? actual), normalized(file(name)))
  }
}

export async function checkProgramGroup(settings, file) {
  const revoke = settings.getByRole('button', { name: 'Revoke group', exact: true })
  await revoke.waitFor()
  assert.equal(await settings.getByText('Run program', { exact: true }).count(), 1)
  for (const tool of ['xelatex', 'dvisvgm']) {
    const path = realpathSync(file(tool))
    assert.ok(await settings.getByText(path, { exact: true }).isVisible(), path)
    assert.ok(await settings.getByRole('button', { name: 'Revoke access to ' + path, exact: true }).isVisible(), tool)
  }
  return revoke
}

export async function webviewWith(page, text) {
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      if (!frame.url().startsWith('vscode-webview:')) continue
      try {
        if (await frame.getByText(text, { exact: true }).first().isVisible()) return frame
      } catch (error) {
        // 重载窗口时，旧 Webview 可能恰在枚举与查询之间退场。
        if (!frame.isDetached()) throw error
      }
    }
    await delay(100)
  }
  throw new Error('Missing webview: ' + text)
}

// 使用单独的 profile 和扩展目录。安装与启动均不指向用户的 VS Code 数据。
export async function launchInstalled(notes, {
  theme = 'Default Dark Modern', customDialogs = false, testPath, singleFile = false, keybindings = [], upgradeFrom,
} = {}) {
  ensureTestDesktop()
  const executablePath = process.env.VSIDIAN_TEST_VSCODE_PATH
  const host = process.env.VSIDIAN_VSIX
  if (!executablePath || !host) throw new Error('Set VSIDIAN_TEST_VSCODE_PATH and VSIDIAN_VSIX')
  mkdirSync('out', { recursive: true })
  const dir = mkdtempSync(resolve('out', 'installed-'))
  console.log('Profile:', dir)
  const workspace = join(dir, 'notes')
  const profile = join(dir, 'profile')
  mkdirSync(workspace)
  mkdirSync(join(profile, 'User'), { recursive: true })
  const files = typeof notes === 'function' ? notes(workspace) : notes
  for (const [name, text] of Object.entries(files)) writeFileSync(join(workspace, name), text)
  writeFileSync(join(profile, 'User/settings.json'), JSON.stringify({
    // 授权用真实 VS Code 确认框；测试只操作隔离窗口内可见的按钮。
    ...(customDialogs ? { 'window.dialogStyle': 'custom', 'files.simpleDialog.enable': true } : {}),
    'workbench.colorTheme': theme,
    'workbench.startupEditor': 'none',
    'workbench.editorAssociations': { '*.md': 'onegayi.vsidian.editor' },
    'workbench.tips.enabled': false, 'extensions.autoUpdate': false,
    'extensions.autoCheckUpdates': false, 'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
  }))
  writeFileSync(join(profile, 'User/keybindings.json'), JSON.stringify([
    { key: 'f6', command: 'onegayi.vsidian.mode.toReading' },
    { key: 'f7', command: 'onegayi.vsidian.mode.toLive' },
    { key: 'f8', command: 'onegayi.vsidian.openSettings' },
    ...keybindings,
  ]))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.VSCODE_IPC_HOOK_CLI
  const cli = join(dirname(executablePath), 'resources/app/out/cli.js')
  async function start(folder, addon) {
    const extensions = join(dir, folder)
    const args = ['--user-data-dir', profile, '--extensions-dir', extensions]
    for (const vsix of [host, addon]) {
      execFileSync(executablePath, [cli, '--ms-enable-electron-run-as-node', ...args, '--install-extension', vsix], {
        windowsHide: true, stdio: 'inherit', timeout: 60000, env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      })
    }
    if (testPath) env[Object.keys(env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH'] = testPath(dir)
    const app = await _electron.launch({
      executablePath, env,
      args: [...args, '--disable-workspace-trust', '--disable-updates', '--skip-release-notes',
        '--skip-welcome', '--locale=en', ...(singleFile ? [] : [workspace]), join(workspace, Object.keys(files)[0])],
    })
    const page = await app.firstWindow()
    // 首帧数据加载完后骨架仍可能覆盖正文一整个扫光周期；测试窗口按减弱动效模式退场。
    await page.emulateMedia({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(15000)
    return { app, page, dir, extensions }
  }
  // 同 ID、同版号的两个研发 VSIX 必须分目录安装。只复用本轮的 profile 与工作区。
  if (upgradeFrom) {
    const previous = await start('previous-extensions', resolve(upgradeFrom.vsix))
    try { await upgradeFrom.prepare(previous) } finally { await previous.app.close() }
  }
  return start('extensions', resolve('dist/block-renderers.vsix'))
}
