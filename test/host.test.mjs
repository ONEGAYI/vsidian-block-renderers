import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))

test('由 Vsidian 决定何时启用页面，扩展释放注册句柄', async () => {
  const extension = { id: manifest.publisher + '.' + manifest.name }
  const subscriptions = []
  let definition
  let disposed = false
  const host = {
    registerAddon(owner, addon) {
      assert.equal(owner, extension)
      definition = addon
      return { ok: true, dispose() { disposed = true } }
    },
  }
  const vscode = { extensions: { getExtension(id) {
    assert.equal(id, 'onegayi.vsidian')
    return { exports: host, activate: async () => host }
  } } }
  const module = { exports: {} }
  runInNewContext(readFileSync(manifest.main, 'utf8'), {
    module, require(id) { assert.equal(id, 'vscode'); return vscode },
  })
  await module.exports.activate({ extension, subscriptions })
  const entries = []
  const context = { pages: { registerEditor(page) { entries.push(page.entry) } } }
  definition.enable(context)
  assert.deepEqual(entries, ['dist/editor.js'])
  subscriptions.forEach(item => item.dispose())
  assert.ok(disposed)
})
