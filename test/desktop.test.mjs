import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

// 不提供 VSIX，守卫退化或失效时也绝不应打开真实窗口。
function missingHost(extra) {
  const env = { ...process.env, VSIDIAN_TEST_HOST_MODE: 'foreground', ...extra }
  delete env.VSIDIAN_VSIX
  delete env.NODE_TEST_CONTEXT
  return spawnSync(process.execPath, ['test/smoke.mjs'], {
    env, windowsHide: true, encoding: 'utf8', timeout: 30000,
  })
}

test('Windows 实装在隔离桌面中才检查 VSIX，错误退出码原样传回', { skip: process.platform !== 'win32' }, () => {
  const r = missingHost({ VSIDIAN_INSTALLED_DESKTOP: '' })
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stderr, /desktop verified: VsidianTest-[a-f0-9]{32}/)
  const station = r.stderr.match(/desktop verified: [^\r\n]+ station=([^\s]+)/)?.[1]
  assert.ok(station, '实装前必须核对当前窗口站，不能只确认桌面名')
  assert.notEqual(station.toLowerCase(), 'winsta0')
  assert.match(r.stderr, /Set VSIDIAN_TEST_VSCODE_PATH and VSIDIAN_VSIX/)
})

test('伪造的桌面标识不能绕过检查或回退到前台', { skip: process.platform !== 'win32' }, () => {
  const r = missingHost({ VSIDIAN_INSTALLED_DESKTOP: 'VsidianTest-' + '0'.repeat(32) })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /isolation check failed/)
  assert.doesNotMatch(r.stderr, /Set VSIDIAN_TEST_VSCODE_PATH/)
})
