import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))

async function register() {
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
    module, setTimeout, clearTimeout, require(id) { assert.equal(id, 'vscode'); return vscode },
  })
  await module.exports.activate({ extension, subscriptions })
  return { definition, subscriptions, disposed: () => disposed }
}

test('由 Vsidian 决定何时启用页面，扩展释放注册句柄', async () => {
  const { definition, subscriptions, disposed } = await register()
  const entries = []
  const context = { pages: { registerEditor(page) { entries.push(page.entry) } } }
  definition.enable(context)
  assert.deepEqual(entries, ['dist/editor.js'])
  subscriptions.forEach(item => item.dispose())
  assert.ok(disposed())
})

test('停用期仍可读写设置，实时分发有效值，不用用户默认覆盖工作区', async () => {
  const { definition } = await register()
  const user = {}
  const workspace = {}
  const topics = new Map()
  let changed
  let defaults
  let writes = 0
  definition.setup({
    channel: { handle(topic, handle) { topics.set(topic, handle) } },
    settings: {
      registerDefinitions(defs, groups) {
        assert.deepEqual(Array.from(groups, g => g.key), ['tikz', 'wavedrom'])
        defaults = Object.fromEntries(defs.map(d => [d.key, d.default]))
      },
      registerPage({ entry, css }) {
        assert.equal(entry, 'dist/settings.js')
        assert.deepEqual(Array.from(css), ['dist/settings.css'])
      },
      get: () => ({
        values: { ...defaults, ...user, ...workspace },
        userValues: user, workspaceValues: workspace,
        sources: Object.fromEntries(Object.keys(workspace).map(key => [key, 'workspace'])),
      }),
      onChanged(fn) { changed = fn },
      async update(scope, patch) {
        writes++
        Object.assign(scope === 'workspace' ? workspace : user, patch)
        changed({ scope, keys: Object.keys(patch) })
        return { ok: true }
      },
      async clearWorkspaceOverride(key) {
        delete workspace[key]
        changed({ scope: 'workspace', keys: [key] })
        return { ok: true }
      },
    },
  })
  const read = topics.get('renderers.watch')
  const write = topics.get('renderers.save')
  const first = await read(null)
  assert.equal(first.effective.tikz.enabled, true)
  assert.equal(first.effective.wavedrom.enabled, true)
  assert.deepEqual([...first.user.tikz.aliases], ['tikzjax'])
  assert.deepEqual([...first.user.wavedrom.aliases], ['wavejson'])
  const updates = [read(first.revision), read(first.revision)]
  const override = await write({ scope: 'workspace', key: 'wavedrom.enabled', value: false })
  assert.ok(override.ok)
  for (const snapshot of await Promise.all(updates)) {
    assert.equal(snapshot.effective.wavedrom.enabled, false)
    assert.equal(snapshot.effective.tikz.enabled, true)
    assert.equal(snapshot.user.wavedrom.enabled, true)
    assert.deepEqual([...snapshot.overrides], ['wavedrom.enabled'])
  }
  const edit = (value, scope = 'user') => write({ scope, key: 'wavedrom.aliases', value })
  for (const aliases of [['  '], ['x', ' X '], ['TIKZ'], ['TIKZJAX'], ['WAVEDROM'], ['mermaid'],
    ['Json'], ['LATEX'], ['TeX'], ['a'.repeat(65)], Array.from({ length: 32 }, (_, n) => 'm' + n)]) {
    assert.equal((await edit(aliases)).ok, false, JSON.stringify(aliases))
  }
  assert.equal(writes, 1)
  assert.ok((await edit([' Clk '])).ok)
  assert.deepEqual([...user['wavedrom.aliases']], ['Clk'])
  assert.ok((await edit([], 'workspace')).ok)
  assert.ok((await edit(['Wave'])).ok)
  const later = await read(first.revision)
  assert.equal(later.effective.wavedrom.enabled, false)
  assert.deepEqual([...later.effective.wavedrom.aliases], [])
  assert.deepEqual([...later.user.wavedrom.aliases], ['Wave'])
  for (const key of later.overrides) assert.ok((await write({ key, scope: 'workspace', clear: true })).ok)
  const inherited = await read(null)
  assert.deepEqual([...inherited.effective.wavedrom.aliases], ['Wave'])
  assert.equal(inherited.effective.wavedrom.enabled, true)
})
