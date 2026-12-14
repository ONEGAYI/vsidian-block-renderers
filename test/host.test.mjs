import assert from 'node:assert/strict'
import { test } from 'node:test'
import { register } from './register.mjs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import * as fs from 'node:fs/promises'

async function installed(t, fileSystem) {
  const root = await mkdtemp(join(tmpdir(), 'block-tex-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const profiles = new Map(), topics = new Map()
  const checked = []
  let engine = 'portable', settingsChanged, toolChanged
  const { definition } = await register(process.platform, undefined, fileSystem)
  definition.setup({
    channel: { handle(topic, handler) { topics.set(topic, handler) } },
    settings: { registerDefinitions() {}, registerPage() {}, get: () => ({ values: { 'tikz.engine': engine }, sources: {} }),
      onChanged(fn) { settingsChanged = fn } },
    tools: {
      register() { return false },
      registerDynamic(tool, profile, resolve) { profiles.set(tool, { profile, resolve }); return true },
      async check(tool) { checked.push(tool); return { tool, status: 'unconfigured' } },
      onChanged(fn) { toolChanged = fn },
    },
  })
  const bin = join(root, 'bin', 'platform')
  await mkdir(bin, { recursive: true })
  const put = async (file, data = '') => {
    const target = join(root, file)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
  }
  const inventory = async (tool, refresh = false, folder = bin) => {
    const entry = profiles.get(tool)
    assert.ok(entry, '已登记动态清单')
    return [...entry.profile.runtime, ...await entry.resolve(join(folder, tool), refresh)]
  }
  const approve = (tool, folder = bin) => toolChanged({ tool, path: join(folder, tool), status: 'available' })
  return { root, put, inventory, topics, approve, checked, system() { engine = 'system'; settingsChanged() } }
}

test('便携模式不预扫系统安装，仅在切向系统时启动检查', async t => {
  const { checked, system } = await installed(t)
  assert.deepEqual(checked, [])
  system()
  system()
  assert.deepEqual(checked, ['xelatex', 'dvisvgm'])
})

test('索引没变也须剔除已经卸载的可选包，保留基础绘图；重装后无需重启', async t => {
  const { root, inventory, put } = await installed(t)
  const optional = 'texmf-dist/tex/latex/circuitikz/circuitikz.sty'
  const base = 'texmf-dist/tex/latex/pgf/tikz.sty'
  await put('tlpkg/texlive.tlpdb', 'name pgf\nrunfiles size=2\n ' + optional + '\n ' + base + '\n')
  await put(optional)
  await put(base)
  assert.ok((await inventory('xelatex')).includes('../../' + optional))
  await rm(join(root, optional))
  const after = await inventory('xelatex')
  assert.ok(!after.includes('../../' + optional) && after.includes('../../' + base))
  await put(optional)
  assert.ok((await inventory('xelatex')).includes('../../' + optional))
})

test('同根并发复查共享读取，相同清单的并发绘图不会让诊断过期', async t => {
  let opens = 0, entered, release
  const reading = new Promise(resolve => { entered = resolve })
  const resume = new Promise(resolve => { release = resolve })
  const { topics, put, approve, inventory } = await installed(t, {
    ...fs,
    async open(...args) {
      if (args[0].endsWith('ls-R')) { entered(); await resume }
      else opens++
      return fs.open(...args)
    },
  })
  await put('tlpkg/texlive.tlpdb', 'name pgf\nrunfiles size=1\n texmf-dist/tex/generic/pgf/a.tex\n')
  await put('texmf-dist/ls-R', './tex/generic/pgf:\na.tex\n')
  await Promise.all([inventory('xelatex', true), inventory('dvisvgm', true)])
  assert.equal(opens, 1, '同一安装只读取一次包数据库')
  const tool = 'xelatex'
  approve(tool)
  await inventory(tool)
  const diagnostic = topics.get('tikz.dependency')({ tool, file: 'missing.sty' })
  await reading
  await inventory(tool)
  release()
  assert.equal(await diagnostic, 'absent')
})

test('诊断不采信未核验或已切换的程序路径；清单和磁盘有实物时不能因索引滞后误报缺失', async t => {
  const { root, topics, inventory, put, approve } = await installed(t)
  const file = 'tikzlibraryadded.code.tex', tool = 'xelatex'
  const path = 'texmf-dist/tex/generic/pgf/' + file
  await put('tlpkg/texlive.tlpdb', 'name pgf\nrunfiles size=1\n ' + path + '\n')
  await put(path)
  await put('texmf-dist/ls-R', './tex/generic/pgf:\nother.tex\n')
  const check = topics.get('tikz.dependency')
  await inventory(tool)
  assert.equal(await check({ tool, file }), 'unknown')
  approve(tool)
  assert.equal(await check({ tool, file }), 'included')
  const other = join(root, 'second/bin/platform')
  await put('second/texmf-dist/ls-R', './tex/generic/pgf:\nother.tex\n')
  await inventory(tool, true, other)
  assert.equal(await check({ tool, file }), 'included')
  approve(tool, other)
  await inventory(tool, false, other)
  await inventory(tool, true)
  assert.equal(await check({ tool, file }), 'absent')
})

test('按安装包发现任意 TikZ 库及传递依赖，双阶段加载整族字体，缺可选包不影响其余图', async t => {
  const { put, inventory } = await installed(t)
  const lib = 'texmf-dist/tex/generic/newdrawing/tikzlibraryfuture.code.tex'
  const dep = 'texmf-dist/tex/latex/extra/new.sty'
  const support = 'texmf-dist/tex/latex/extra/support.ltx'
  const font = 'texmf-dist/fonts/opentype/public/lm/lmroman23-new.otf'
  const custom = 'texmf-dist/fonts/opentype/public/diagram/future.otf'
  const metric = 'texmf-dist/fonts/tfm/public/cm/cmfuture.tfm'
  const outline = 'texmf-dist/fonts/type1/public/amsfonts/cm/cmfuture.pfb'
  const missing = 'texmf-dist/tex/latex/extra/removed.sty'
  const unrelated = 'texmf-dist/tex/latex/unrelated/foreign.sty'
  for (const file of [lib, dep, support, font, custom, metric, outline, unrelated]) await put(file)
  await put('tlpkg/texlive.tlpdb', [
    'name drawing', 'depend bridge', 'runfiles size=100', ' ' + lib, ' texmf-dist/tex/generic/newdrawing/../../bad.sty',
    '', 'name bridge', 'depend drawing', 'depend extra', 'depend not-installed',
    ' doc/manual.pdf', '', 'name extra', 'depend drawing', 'depend diagram', 'runfiles size=3', ' ' + dep, ' ' + missing, ' ' + support,
    '', 'name diagram', 'runfiles size=1', ' ' + custom,
    '', 'name lm', 'runfiles size=3', ' ' + font, ' ' + metric, ' ' + outline, '',
    'name unrelated', 'runfiles size=1', ' ' + unrelated, '',
  ].join('\n'))
  const x = await inventory('xelatex')
  const d = await inventory('dvisvgm')
  for (const file of [font, custom, metric]) for (const list of [x, d]) assert.ok(list.includes('../../' + file), file)
  for (const file of [lib, dep, support]) assert.ok(x.includes('../../' + file), file)
  assert.ok(d.includes('../../' + outline))
  assert.ok(!d.includes('../../' + lib))
  assert.ok(!x.some(f => /foreign|removed|bad\.sty|manual|circuitikz\.sty|lmroman10-/.test(f)))
  assert.equal(new Set(x).size, x.length)
  await put(missing)
  assert.ok((await inventory('xelatex', true)).includes('../../' + missing))
})

test('ls-R 指向旧目录时继续核实包数据库中的同名实物', async t => {
  const { root, put, inventory, topics, approve } = await installed(t)
  const tool = 'xelatex', file = 'moved.sty'
  const current = 'texmf-dist/tex/latex/newdir/' + file
  await put('texmf-dist/ls-R', './tex/latex/olddir:\n' + file + '\n')
  await put('tlpkg/texlive.tlpdb', 'name not-in-inventory\nrunfiles size=1\n ' + current + '\n')
  await put(current)
  assert.ok(!(await inventory(tool)).includes('../../' + current))
  approve(tool)
  const check = () => topics.get('tikz.dependency')({ tool, file })
  assert.equal(await check(), 'excluded')
  await rm(join(root, current))
  assert.equal(await check(), 'absent')
  await mkdir(join(root, current))
  assert.equal(await check(), 'unknown')
})

test('按执行机实物和本步清单区分未装、未放行与已放行；只允许查询 TeX 文件名', async t => {
  const { put, inventory, topics, approve } = await installed(t)
  const folder = 'texmf-dist/tex/generic/pgf'
  const file = 'tikzlibraryfresh.code.tex'
  await put(folder + '/' + file)
  await put('texmf-dist/fonts/opentype/public/else/extra.otf')
  await put('texmf-dist/tex/latex/other/outside.sty')
  await put('texmf-dist/ls-R', [
    './tex/generic/pgf:', file, 'tikzlibrarygone.code.tex', '',
    './tex/latex/other:', 'outside.sty', './fonts/opentype/public/else:', 'extra.otf', '',
  ].join('\n'))
  const check = topics.get('tikz.dependency')
  assert.equal(typeof check, 'function')
  assert.equal(await check({ tool: 'xelatex', file }), 'unknown')
  assert.ok((await inventory('xelatex')).includes('../../' + folder + '/' + file))
  await inventory('dvisvgm')
  approve('xelatex')
  approve('dvisvgm')
  assert.equal(await check({ tool: 'xelatex', file }), 'included')
  assert.equal(await check({ tool: 'xelatex', file: 'tikzlibrarygone.code.tex' }), 'absent')
  assert.equal(await check({ tool: 'xelatex', file: 'outside.sty' }), 'excluded')
  assert.equal(await check({ tool: 'dvisvgm', file: 'extra.otf' }), 'excluded')
  await put('texmf-dist/tex/generic/new/tikzlibrarysecond.code.tex')
  await put('texmf-dist/ls-R', './tex/generic/new:\ntikzlibrarysecond.code.tex\n')
  const next = await inventory('xelatex')
  assert.ok(next.includes('../../texmf-dist/tex/generic/new/tikzlibrarysecond.code.tex'))
  assert.ok(!next.includes('../../' + folder + '/' + file))
  for (const file of ['../outside.sty', 'C:/temp/extra.otf', 'thing.exe', 'foo', null]) {
    assert.equal(await check({ tool: 'xelatex', file }), 'unknown')
  }
})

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
        for (const def of defs) assert.ok(typeof def.description === 'string' && def.description.length > 0, def.key)
        for (const key of ['tikz.engine', 'tikz.portablePreamble', 'tikz.systemPreamble']) {
          assert.match(defs.find(d => d.key === key)?.title ?? '', /^TikZ /, key)
        }
        for (const key of ['tikz.portablePreamble', 'tikz.systemPreamble']) {
          const definition = defs.find(d => d.key === key)
          assert.equal(definition?.type, 'string', key)
          assert.ok(definition.multiline && definition.group === 'tikz')
          assert.equal(definition.default, '')
        }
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
  const key = 'tikz.portablePreamble'
  const preset = '\\usepackage{amsmath}\n\\newcommand{\\Sample}{采样}'
  assert.ok((await write({ scope: 'user', key, value: preset })).ok)
  assert.ok((await write({ scope: 'workspace', key: 'tikz.systemPreamble', value: 'system' })).ok)
  const empty = await write({ scope: 'workspace', key, value: '' })
  assert.equal(empty.snapshot.user.tikz.portablePreamble, preset)
  assert.equal(empty.snapshot.effective.tikz.portablePreamble, '')
  assert.equal(empty.snapshot.effective.tikz.systemPreamble, 'system')
  for (const value of [false, [], 'x'.repeat(16385)]) {
    assert.equal((await write({ scope: 'workspace', key, value })).ok, false)
  }
  const revert = await write({ scope: 'workspace', key, clear: true })
  assert.equal(revert.snapshot.effective.tikz.portablePreamble, preset)
  assert.equal(revert.snapshot.user.tikz.systemPreamble, '')
  const choice = 'tikz.engine'
  assert.equal(defaults[choice], 'portable')
  assert.equal(inherited.effective.tikz.engine, 'portable')
  for (const key of ['tikz.xelatex', 'tikz.dvisvgm', choice]) {
    assert.ok(!(await write({ key, scope: 'workspace', value: '/tmp/xelatex' })).ok)
  }
  const system = await write({ key: choice, scope: 'workspace', value: 'system' })
  assert.equal(system.snapshot.user.tikz.engine, 'portable')
  assert.equal(system.snapshot.effective.tikz.engine, 'system')
  assert.equal(system.snapshot.effective.tikz.portablePreamble, preset)
  assert.equal(system.snapshot.effective.tikz.systemPreamble, 'system')
  assert.equal((await write({ key: choice, scope: 'workspace', clear: true })).snapshot.effective.tikz.engine, 'portable')
})

test('每类图独立保存四档外观和两种超宽行为，工作区可按项恢复', async () => {
  const { definition } = await register()
  let defs
  const user = {}, workspace = {}, topics = new Map()
  definition.setup({
    channel: { handle(topic, handle) { topics.set(topic, handle) } },
    settings: {
      registerDefinitions(list) { defs = list }, registerPage() {}, onChanged() {},
      get: () => ({
        values: { ...user, ...workspace }, userValues: user,
        sources: Object.fromEntries(Object.keys(workspace).map(key => [key, 'workspace'])),
      }),
      async update(scope, patch) {
        Object.assign(scope === 'workspace' ? workspace : user, patch)
        return { ok: true }
      },
      async clearWorkspaceOverride(key) { delete workspace[key]; return { ok: true } },
    },
  })
  const write = topics.get('renderers.save')
  const first = await topics.get('renderers.watch')(null)
  for (const [id, appearance, width] of [['wavedrom', 'editor', 'scroll'], ['tikz', 'original', 'fit']]) {
    for (const [field, initial, values] of [
      ['appearance', appearance, ['editor', 'light', 'dark', 'original']],
      ['width', width, ['fit', 'scroll']],
    ]) {
      const key = id + '.' + field
      const def = defs.find(d => d.key === key)
      assert.equal(def?.default, initial, key)
      assert.equal(first.effective[id][field], initial)
      assert.deepEqual([...def.enum], values)
      for (const value of values) {
        assert.ok(def.enumLabels[value].en && def.enumLabels[value]['zh-cn'])
        const { snapshot } = await write({ key, scope: 'workspace', value })
        assert.equal(snapshot.effective[id][field], value)
        assert.equal(snapshot.user[id][field], initial)
        assert.deepEqual([...snapshot.overrides], [key])
      }
      assert.ok(!(await write({ key, scope: 'workspace', value: 'unknown' })).ok)
      const { snapshot } = await write({ key, scope: 'workspace', clear: true })
      assert.equal(snapshot.effective[id][field], initial)
    }
  }
  await write({ key: 'wavedrom.width', scope: 'user', value: 'fit' })
  const { snapshot } = await write({ key: 'tikz.appearance', scope: 'workspace', value: 'dark' })
  assert.equal(snapshot.effective.wavedrom.appearance, 'editor')
  assert.equal(snapshot.effective.wavedrom.width, 'fit')
  assert.equal(snapshot.effective.tikz.appearance, 'dark')
})

test('两步固定工具链只登记相对安装清单；工具状态变更时刷新，不把机器路径发给编辑器', async () => {
  const { definition } = await register()
  const profiles = new Map()
  const topics = new Map()
  let update
  definition.setup({
    channel: { handle(topic, handle) { topics.set(topic, handle) } },
    settings: {
      registerDefinitions(defs) {
        assert.deepEqual(Array.from(defs.find(d => d.key === 'tikz.engine').enum), ['portable', 'system'])
      },
      registerPage() {}, get: () => ({ values: { 'tikz.engine': 'system' }, sources: {} }), onChanged() {},
    },
    tools: {
      register(tool, profile) { profiles.set(tool, profile); return true },
      async check(tool) { return { tool, status: 'unconfigured' } },
      onChanged(fn) { update = fn },
    },
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([...profiles.keys()], ['xelatex', 'dvisvgm'])
  for (const { runtime, runtimePaths, windowsRuntimeAlias } of profiles.values()) {
    assert.equal(windowsRuntimeAlias, true)
    assert.deepEqual([...runtimePaths.TEXMFCNF], ['.', 'texmf-dist/web2c'])
    assert.deepEqual([...runtimePaths.TEXMFROOT], ['.'])
    assert.ok(runtime.every(file => /^(\.\.\/\.\.\/texmf[-./]|[\w-]+\.dll$)/.test(file)), '仅安装文件')
    assert.equal(runtime.length, new Set(runtime).size)
  }
  const compiler = profiles.get('xelatex')
  for (const file of ['pgfsys-dvisvgm.def', 'pgfsys-common-svg.def', 'FandolSong-Regular.otf',
    'tikzlibrarypositioning.code.tex', 'circuitikz.sty', 'pgfplots.sty', 'amsmath.sty']) {
    assert.ok(compiler.runtime.some(path => path.endsWith('/' + file)), file)
  }
  assert.deepEqual([...compiler.args], ['-no-pdf', '-no-shell-escape', '-no-parse-first-line', '-no-mktex=tex',
    '-no-mktex=tfm', '-interaction=nonstopmode', '-halt-on-error', '-file-line-error', '-recorder', 'main.tex'])
  assert.deepEqual([...profiles.get('dvisvgm').args], ['--no-fonts', '--no-mktexmf', '--embed-bitmaps',
    '--page=1', '--cache=none', '--no-specials=ps', '--output=out.svg', 'main.xdv'])
  const watch = topics.get('renderers.watch')
  const first = await watch(null)
  assert.deepEqual({ ...first.tools }, { xelatex: 'unconfigured', dvisvgm: 'unconfigured' })
  const changed = watch(first.revision)
  update({ tool: 'dvisvgm', status: 'available', path: '/secret/dvisvgm' })
  const current = await changed
  assert.equal(current.tools.dvisvgm, 'available')
  assert.deepEqual({ ...first.tools }, { xelatex: 'unconfigured', dvisvgm: 'unconfigured' })
  assert.doesNotMatch(JSON.stringify(current), /secret/)
  const path = '/secret/dvisvgm'
  update({ tool: 'dvisvgm', status: 'available', path, missingRuntime: 'font.map' })
  const missing = await watch(null)
  assert.equal(missing.tools.dvisvgm, 'unavailable', '路径正确不等于运行依赖齐全')
  assert.doesNotMatch(JSON.stringify(missing), /secret|font\.map/)
  update({ tool: 'dvisvgm', status: 'available', path, missingRuntime: 'next.map' })
  const next = await watch(null)
  assert.equal(next.toolsRevision, missing.toolsRevision + 1, '重新检测时缺项变化应通知页面')
  update({ tool: 'dvisvgm', status: 'available', path })
  assert.equal((await watch(null)).tools.dvisvgm, 'available')
})

async function resources(manager, storage) {
  const { definition } = await register()
  const topics = new Map()
  const channel = { handle(topic, handle) { topics.set(topic, handle) } }
  definition.setup({ channel, runtimeResources: manager, storage, settings: {
    registerDefinitions() {}, registerPage() {}, get: () => ({ values: {}, sources: {} }), onChanged() {},
  } })
  await new Promise(resolve => setImmediate(resolve))
  return { topics, enable(reader) {
    definition.enable({ channel, pages: { registerEditor() {} }, runtimeResources: reader })
  } }
}

test('按组件存储实际占用清理缓存；重启读盘、同会话走内存、拒绝损坏和清理前的迟到写入', async () => {
  const files = new Map([['runtime-source.json', 'keep'], ['other/storage.txt', 'keep']])
  const storage = {
    async list() {
      return { ok: true, entries: [...files.keys()].map(path => ({ path, kind: 'file' })) }
    },
    async readFile(name) { return files.has(name) ? { ok: true, value: files.get(name) } : { ok: false } },
    async writeFile(name, data) { files.set(name, data); return { ok: true } },
    async deleteFile(name) { return { ok: files.delete(name) } },
  }
  const start = async () => (await resources(undefined, storage)).topics.get('renderers.cache')
  let request = await start()
  const key = '0'.repeat(64)
  const svg = '<svg>采样</svg>'
  const get = () => request({ action: 'get', key })
  const { epoch, hit } = await get()
  assert.equal(hit, undefined)
  const put = () => request({ action: 'put', key, epoch, svg })
  for (const path of ['../runtime-source.json', 'xyz', '0'.repeat(65)]) {
    assert.equal((await request({ action: 'put', key: path, epoch, svg })).ok, false)
  }
  assert.equal((await put()).ok, true)
  assert.equal((await get()).hit, 'memory')
  assert.equal(files.size, 3)
  request = await start()
  const disk = await get()
  assert.equal(disk.hit, 'disk')
  assert.equal(disk.svg, svg)
  const [path, content] = [...files].find(([name]) => name.startsWith('render-cache/'))
  const info = await request({ action: 'info' })
  assert.equal(info.bytes, Buffer.byteLength(content))
  assert.equal(info.count, 1)
  files.set(path, content.replace('采样', '损坏'))
  request = await start()
  assert.equal((await get()).svg, undefined)
  assert.ok((await put()).ok)
  assert.ok((await request({ action: 'clear' })).ok)
  assert.equal((await put()).ok, false)
  assert.equal((await request({ action: 'info' })).bytes, 0)
  assert.equal((await get()).hit, undefined)
  assert.deepEqual([...files.keys()], ['runtime-source.json', 'other/storage.txt'])
})

test('停用时登记完整上游清单，只检查本机；热识别备选版、移除与损坏', async () => {
  let manifests, changed
  const states = (newer, older, selected) => ({
    host: 'local', remote: false, directory: '/test',
    versions: ['0.4.0', '0.3.0'].map((version, i) =>
      ({ resource: 'tikz', version, status: i ? older : newer, selected: version === selected })),
  })
  let downloads = 0
  const { topics, enable } = await resources({
    register(list) { manifests = list; return { ok: true } },
    onChanged(fn) { changed = fn },
    check: async () => ({ ok: true, value: states('missing', 'missing') }),
    download() { downloads++ },
  })
  assert.deepEqual(Array.from(manifests, item => item.version), ['0.4.0', '0.3.0'])
  for (const manifest of manifests) {
    assert.equal(manifest.resource, 'tikz')
    assert.equal(manifest.arch, 'any')
    assert.equal(manifest.platform, 'any')
    assert.equal(manifest.compatible, true)
    assert.deepEqual(Array.from(manifest.files, f => f.name), ['main.js', 'styles.css'])
    for (const file of manifest.files) {
      assert.match(file.sha256, /^[0-9a-f]{64}$/)
      assert.ok(file.size >= 2000000)
      assert.equal(manifest.sources[0].urls[file.name],
        'https://github.com/JackVinati/tikzjax-next/releases/download/' + manifest.version + '/' + file.name)
    }
  }
  const watch = topics.get('renderers.watch')
  const first = await watch(null)
  assert.equal(first.runtime.status, 'missing')
  const update = watch(first.revision)
  changed(states('invalid', 'ready', '0.3.0'))
  assert.equal((await update).runtime.version, '0.3.0')
  changed(states('invalid', 'missing'))
  assert.equal((await watch(null)).runtime.status, 'invalid')
  assert.ok(!topics.has('tikz.runtime'))
  const calls = []
  enable({ async read(resource, name) {
    calls.push([resource, name])
    return { ok: true, value: { version: '0.3.0', bytes: new Uint8Array(0) } }
  } })
  assert.deepEqual(calls, [])
  const get = topics.get('tikz.runtime')
  assert.equal(await get({ resource: 'other' }), null)
  assert.deepEqual(calls, [])
  assert.equal(await get('0.4.0'), null)
  assert.ok(calls.length && calls.every(([r, n]) => r === 'tikz' && ['main.js', 'styles.css'].includes(n)))
  assert.equal(downloads, 0)
})

test('来源只在执行机保存，拒绝非 HTTPS、凭据和工作区写入；批量任务由用户发起、可取消', async () => {
  const files = new Map()
  const storage = {
    async list() { return { ok: true, entries: [...files.keys()].map(path => ({ path })) } },
    async readFile(name) { return files.has(name) ? { ok: true, value: files.get(name) } : { ok: false } },
    async writeFile(name, data) { files.set(name, data); return { ok: true } },
  }
  const calls = []
  const ok = { ok: true, value: { host: 'ssh:test', remote: true, directory: '/test', versions: [] } }
  const manager = {
    register: () => ({ ok: true }), onChanged() {}, check: async () => ok,
    async setCustomSource(value) { calls.push(value?.baseUrl); return ok },
    async download(target, opts) {
      assert.equal(target, undefined)
      calls.push(opts.source)
      opts.onProgress({ resource: 'tikz', version: '0.4.0', completed: 20, total: 100 })
      return new Promise(resolve => opts.signal.addEventListener('abort', () => resolve({ ok: false, reason: 'cancelled' })))
    },
    async exportZip(target) { calls.push(target?.version ?? 'all'); return ok },
    async openDirectory() { calls.push('open'); return ok },
    async chooseDirectory(mode) { calls.push(mode); return ok },
  }
  const { topics } = await resources(manager, storage)
  const run = topics.get('resources.manage')
  const initial = await run({ action: 'info' })
  assert.equal(initial.source.mode, 'auto')
  assert.ok(initial.customSupported)
  assert.equal(initial.state.remote, true)
  const source = { action: 'source', mode: 'custom', baseUrl: 'https://assets.example.org/0.4.0/' }
  for (const baseUrl of ['http://example.org', '/tmp/a', 'https://user:pwd@example.org', 'https://example.org/?secret=1',
    'https://example.org/#trick', 'https://ex ample.org']) assert.ok(!(await run({ ...source, baseUrl })).ok)
  assert.ok(!(await run({ ...source, scope: 'workspace' })).ok)
  assert.equal(files.size, 0)
  assert.deepEqual(calls, [])
  assert.ok((await run(source)).ok)
  const restored = (await resources(manager, storage)).topics.get('resources.manage')
  assert.equal((await restored({ action: 'info' })).source.baseUrl, source.baseUrl)
  assert.deepEqual(calls, [source.baseUrl, source.baseUrl])
  const pending = restored({ action: 'download' })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await restored({ action: 'progress' })).progress.completed, 20)
  assert.equal((await restored({ action: 'download' })).reason, 'busy')
  await restored({ action: 'cancel' })
  assert.equal((await pending).reason, 'cancelled')
  assert.equal(calls.at(-1), 'custom')
  for (const action of ['pick', 'open', 'default', 'exportAll']) assert.ok((await restored({ action })).ok)
  assert.deepEqual(calls.slice(-4), ['pick', 'open', 'default', 'all'])
  assert.ok((await restored({ action: 'source', mode: 'upstream' })).ok)
  assert.equal(calls.at(-1), undefined)
  const unsupported = (await resources({ ...manager, setCustomSource: undefined }, storage)).topics.get('resources.manage')
  assert.ok(!(await unsupported({ action: 'info' })).customSupported)
  assert.ok(!(await unsupported(source)).ok)
  for (const key of files.keys()) files.set(key, '{"mode":"custom","baseUrl":"http://bad.invalid"}')
  const damaged = (await resources(manager, storage)).topics.get('resources.manage')
  assert.ok(!(await damaged({ action: 'info' })).source)
  assert.ok(!(await damaged({ action: 'download' })).ok)
  const unreadable = (await resources(manager,
    { ...storage, readFile: async () => ({ ok: false, reason: 'error' }) })).topics.get('resources.manage')
  assert.ok(!(await unreadable({ action: 'info' })).source)
  files.clear()
  const readOnly = (await resources(manager,
    { ...storage, writeFile: async () => ({ ok: false, reason: 'error' }) })).topics.get('resources.manage')
  assert.ok(!(await readOnly(source)).ok)
  assert.equal(calls.at(-1), undefined, '偏好无法持久化时撤回本次来源登记')
  assert.equal((await readOnly({ action: 'info' })).source.mode, 'auto')
})
