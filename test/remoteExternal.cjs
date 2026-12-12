// 只由本体 V13 在独立测试副本中加载。不打进组件，不负责创建或管理 SSH 会话。
const vscode = require('vscode')
const assert = require('node:assert/strict')
const { writeFileSync, existsSync, readFileSync } = require('node:fs')
const { setTimeout: delay } = require('node:timers/promises')
const { join } = require('node:path')
const profiles = require('./profiles.json')
const command = (name, ...args) => vscode.commands.executeCommand('onegayi.vsidian._test.' + name, ...args)
const probe = (action, arg) => vscode.commands.executeCommand('v13.probe', action, arg)
const report = {}
const dir = process.env.V13_DIR
const log = (...args) => console.log('[V13] R08', ...args)

async function wait(name, check, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await delay(200)) {
    const value = await check()
    if (value) {
      report[name] = value
      log(name, JSON.stringify(value))
      return value
    }
  }
  throw Error('timeout: ' + name)
}

exports.run = async () => {
  assert(dir && process.env.V13_BIN)
  try {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri
    assert.equal(process.platform, 'win32')
    assert.equal(vscode.env.remoteName, 'ssh-remote')
    assert.equal(folder.scheme, 'vscode-remote')
    await wait('host', async () => (await vscode.commands.getCommands(true)).includes('v13.probe'))
    const addonId = await wait('addon', async () => (await command('getAddonsState')).addons
      .find(item => item.id.toLowerCase() === 'onegayi.vsidian-block-renderers')?.id)
    const specs = Object.entries(profiles).map(([tool, profile]) => ({ addonId, tool, profile, note: 'A.md' }))
    let root
    for (const spec of specs) {
      const actual = await probe('setup', spec)
      assert.equal(actual.remote, 'ssh-remote')
      assert.equal(actual.platform, 'linux')
      assert.equal(actual.detected, true)
      assert.equal(actual.tool, process.env.V13_BIN + '/' + spec.tool)
      assert.deepEqual(actual.records, [])
      root = actual.root
      report[spec.tool] = actual.tool
    }
    const values = { 'tikz.engine': 'system' }
    assert((await command('addonSettingsUpdate', { addonId, scope: 'workspace', values })).ok)
    await command('resetLastMode')
    const uri = vscode.Uri.joinPath(folder, 'A.md')
    await vscode.commands.executeCommand('vscode.openWith', uri, 'onegayi.vsidian.editor', { preview: false })
    const remoteUri = vscode.Uri.file(root + '/A.md').toString()
    const paint = (name, accepts, timeout) => wait(name, async () => {
      const view = await command('requestViewState', remoteUri)
      const marker = view?.paint?.renderers?.containers.find(c => c.language === 'tikz' && c.mode === 'live')
      report.last = marker
      return marker?.width > 0 && marker.state === 'rendered' && accepts(marker) && marker
    }, timeout)
    await paint('unauthorized', marker => !marker.imageWidth)
    for (const spec of specs) await probe('grant', spec)
    const first = await paint('approved', marker => marker.imageWidth > 0)
    await probe('revoke', specs[0])
    await paint('revoked', marker => !marker.imageWidth)
    await probe('grant', specs[0])
    await paint('restored', marker => marker.imageWidth === first.imageWidth)
    // 在链路切断前替换文件；重连后图宽取决于新横轴，不接受旧结果。
    await probe('input', 't,a\n0,1\n1,3\n2,2\n3,4\n8,1\n')
    writeFileSync(join(dir, 'cut'), '')
    const offline = join(dir, 'offline.json')
    await wait('offline', () => existsSync(offline), 18000)
    const evidence = JSON.parse(readFileSync(offline))
    assert(evidence.count > 0)
    assert.deepEqual(evidence.runs, [])
    await paint('reconnected', marker => marker.imageWidth > first.imageWidth + 100, 80000)
    assert.deepEqual((await probe('inspect')).runs, [])
    writeFileSync(join(dir, 'result.json'), JSON.stringify(report, null, 2))
  } catch (error) {
    log('failed', String(error), JSON.stringify(report.last))
    writeFileSync(join(dir, 'failed.json'), JSON.stringify(report, null, 2))
    throw error
  }
}
