import assert from 'node:assert/strict'
import { test } from 'node:test'
import { register } from './register.mjs'

const signal = new AbortController().signal
const source = String.raw`\input{plots/a.tex}\input{plots/a.tex}`
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 16"><path d="M0 0L10 15"/></svg>'
const ok = text => ({ status: 'ok', outputs: [{ name: 'out.svg', bytes: Buffer.from(text) }] })
const request = (code, output = {}, purpose = 'markdown') => ({
  target: { kind: 'code-fence', source: code, notePath: 'b.md' }, output,
  location: { version: 'v1', purpose, from: 44 }, theme: 'dark', format: 'svg',
})

async function addon(values = {}, supported = true, runtimeStatus) {
  const { definition } = await register()
  const active = new Map()
  const listeners = new Set()
  const dispose = []
  const channel = { handle() {} }
  let runtimeChanged
  const runtimeResources = runtimeStatus ? {
    register: () => ({ ok: true }),
    onChanged(fn) { runtimeChanged = fn },
    check: async () => ({
      ok: true, value: { host: 'local', remote: false, directory: '/test',
        versions: [{ resource: 'tikz', version: '0.4.0', status: runtimeStatus, selected: false }] },
    }),
  } : undefined
  definition.setup({ channel, runtimeResources, settings: {
    registerDefinitions() {}, registerPage() {}, get: () => ({ values, sources: {} }),
    onChanged(fn) { listeners.add(fn); return { dispose: () => listeners.delete(fn) } },
  } })
  if (runtimeResources) await new Promise(resolve => setImmediate(resolve))
  definition.enable({ channel, pages: { registerEditor() {} }, runtimeResources: runtimeStatus ? { read: async () => ({ ok: false, reason: 'missing' }) } : undefined,
    onDispose(fn) { dispose.push(fn) },
    exportConverters: {
      supportsPreflight: supported,
      register(declaration) {
        const { id } = declaration
        assert.equal(active.has(id), false)
        assert.equal(declaration.kind, 'code-fence')
        assert.deepEqual([...declaration.formats], ['svg'])
        active.set(id, declaration)
        return { dispose() { active.delete(id) } }
      },
    },
  })
  return {
    active, close: () => dispose.forEach(fn => fn()),
    change(patch) { Object.assign(values, patch); listeners.forEach(fn => fn()) },
    runtimeChanged,
  }
}

test('仅预检宿主按有效设置登记两类图；别名、停用、换代同步，不接管 Mermaid', async () => {
  assert.equal((await addon({}, false)).active.size, 0)
  const { active, change, close } = await addon()
  assert.deepEqual([...active.get('tikz').languages], ['tikz', 'tikzjax'])
  const wave = active.get('wavedrom')
  assert.deepEqual([...wave.languages], ['wavedrom', 'wavejson'])
  const tikz = active.get('tikz')
  change({ 'wavedrom.width': 'fit', 'tikz.width': 'scroll', 'tikz.systemPreamble': '\\input{unused.tex}' })
  assert.equal(active.get('wavedrom'), wave, '正文布局不应使在途导出失效')
  assert.equal(active.get('tikz'), tikz, '未选择的引擎不影响预检结果')
  change({ 'tikz.engine': 'system' })
  assert.notEqual(active.get('tikz'), tikz)
  assert.deepEqual([...(await active.get('tikz').preflight(request(''), signal)).reads], ['unused.tex'])
  change({ 'tikz.aliases': ['Figure', 'mermaid', 'wavejson'] })
  assert.deepEqual([...active.get('tikz').languages], ['tikz', 'figure'])
  assert.deepEqual([...active.get('wavedrom').languages], ['wavedrom'])
  change({ 'tikz.enabled': false, 'wavedrom.aliases': ['Scope'] })
  assert.deepEqual([...active.keys()], ['wavedrom'])
  assert.deepEqual([...active.get('wavedrom').languages], ['wavedrom', 'scope'])
  close()
  change({ 'tikz.enabled': true })
  assert.equal(active.size, 0)
})

test('同一转换会话按输出主题返回可读的静态 SVG，失败不影响下一块；缺包不自动执行系统程序', async () => {
  const { active } = await addon()
  const wavedrom = active.get('wavedrom')
  assert.deepEqual(Object.keys(await wavedrom.preflight(request(''), signal)), [])
  const session = await wavedrom.createSession(signal)
  for (const code of ['{signal: fn()}', '{signal:[{wave:"10", name:["image",{href:"https://example.com"}]}]}']) {
    const bad = await session.convert(request(code), signal)
    assert.ok(!bad.ok && bad.reason)
  }
  for (const purpose of ['markdown', 'pdf']) {
    const data = request("{signal:[{name:'CLK-93',wave:'p...'}]}", {}, purpose)
    const result = await session.convert(data, signal)
    assert.ok(result.ok, result.reason)
    assert.equal(result.format, 'svg')
    const body = Buffer.from(result.bytes).toString()
    assert.match(body, /<svg .*CLK-93/)
    assert.match(body, /#1f1f1f/i)
    assert.doesNotMatch(body, /<script|<foreignObject/i)
  }
  let ran = false
  const tikz = active.get('tikz')
  const data = request(source, { run() { ran = true } })
  assert.deepEqual(Object.keys(await tikz.preflight(data, signal)), [])
  assert.match((await (await tikz.createSession(signal)).convert(data, signal)).reason, /runtime/i)
  assert.equal(ran, false)
  const over = await (await tikz.createSession(signal)).convert(request('x'.repeat(65537), {}), signal)
  assert.ok(!over.ok && /source is too long/i.test(over.reason))
  const damaged = await addon({}, true, 'invalid')
  const badPack = await (await damaged.active.get('tikz').createSession(signal)).convert(data, signal)
  assert.ok(!badPack.ok && /Damaged TikZ runtime/i.test(badPack.reason))
  await session.dispose()
  assert.equal((await session.convert(data, signal)).ok, false)
})

test('系统引擎只声明引用和程序；经本图授权读取、处理子图并提交快照，拒绝或撤销时不得继续', async () => {
  const { active } = await addon({ 'tikz.engine': 'system', 'tikz.systemPreamble': '\\input{p.tex}' })
  const tikz = active.get('tikz')
  let job
  const calls = []
  const data = request(source, {
    async read(path) {
      calls.push(path)
      return { status: 'allowed', bytes: Buffer.from(path === 'plots/a.tex' ? '\\input{nested.tex}' : 'ok') }
    },
    async run(value) { job = value; return ok(svg) },
  }, 'pdf')
  const needs = await tikz.preflight(data, signal)
  assert.deepEqual([...needs.reads], ['p.tex', 'plots/a.tex'])
  assert.deepEqual([...needs.tools], ['xelatex', 'dvisvgm'])
  assert.deepEqual(calls, [])
  const control = new AbortController()
  const session = await tikz.createSession(control.signal)
  const result = await session.convert(data, signal)
  assert.ok(result.ok, result.reason)
  assert.match(Buffer.from(result.bytes).toString(), /<rect .*fill="white".*<path/)
  assert.deepEqual(calls, ['p.tex', 'plots/a.tex', 'nested.tex'])
  assert.match(job.inputs[0].text, /\\input\{br2\.tex\}/)
  assert.equal(job.inputs[2].text, '\\input{br3.tex}')
  assert.ok(job.inputs.every(item => !('reference' in item)))
  assert.deepEqual(Array.from(job.steps, step => step.tool), ['xelatex', 'dvisvgm'])
  job = undefined
  data.output.read = async () => ({ status: 'denied' })
  assert.equal((await session.convert(data, signal)).ok, false)
  assert.equal(job, undefined)
  data.output.read = async () => { control.abort(); return { status: 'allowed', bytes: Buffer.from('a') } }
  assert.equal((await session.convert(data, signal)).ok, false)
  assert.equal(job, undefined)
})

test('导出预检和转换不读取文档终止后的引用；本地图形引用改名后仍指向各自目标', async () => {
  const { active } = await addon({ 'tikz.engine': 'system' })
  const tikz = active.get('tikz')
  const code = String.raw`\documentclass{standalone}
\begin{document}
\input{part.tex}
\end{document}
\input{../unused.tex}`
  const reads = []
  const raw = svg.replace('<path', '<use href="#VsidianRuntime"/><path id="VsidianRuntime"')
  const input = request(code, {
    async read(path) {
      reads.push(path)
      return { status: 'allowed', bytes: Buffer.from('\\endinput\n\\input{../ignored.tex}') }
    },
    async run() { return ok(raw) },
  })
  assert.deepEqual([...tikz.preflight(input, signal).reads], ['part.tex'])
  const session = tikz.createSession(signal)
  const result = await session.convert(input, signal)
  assert.deepEqual(reads, ['part.tex'])
  assert.ok(result.ok, result.reason)
  const body = Buffer.from(result.bytes).toString()
  assert.doesNotMatch(body, /VsidianRuntime/)
  assert.match(body, /<use href="#([\w.-]+)"\/><path id="\1"/)
  session.dispose()
})

test('系统导出接受缩放字形的前向引用，循环引用返回可读的 SVG 错因', async () => {
  const { active } = await addon({ 'tikz.engine': 'system' })
  const session = active.get('tikz').createSession(signal)
  const run = raw => session.convert(request('\\draw;', { run: async () => ok(raw) }), signal)
  const scaled = svg.replace('<path', '<use href="#scaled"/><use id="scaled" href="#glyph" transform="scale(1.28)"/><path id="glyph"')
  const rendered = await run(scaled)
  assert.ok(rendered.ok, rendered.reason)
  assert.match(Buffer.from(rendered.bytes).toString(), /scale\(1\.28\)/)
  const cycle = await run(scaled.replace('#glyph', '#scaled'))
  assert.equal(cycle.ok, false)
  assert.match(cycle.reason, /SVG.*cycl|SVG.*循环/i)
  const indirect = await run(scaled.replace('<use id="scaled"', '<use clip-path="url(#c)" id="scaled"')
    .replace('</svg>', '<clipPath id="c"><use href="#scaled"/></clipPath></svg>'))
  assert.equal(indirect.ok, false)
  assert.match(indirect.reason, /SVG.*cycl|SVG.*循环/i)
  session.dispose()
})

test('导出时无法核实缺失库的安装状态，不将未知错误报为未安装', async () => {
  const { active } = await addon({ 'tikz.engine': 'system' })
  const session = await active.get('tikz').createSession(signal)
  const output = { run: async () => ({
    status: 'error', tool: 'xelatex', diagnostics: [{ tool: 'xelatex', exitCode: 1, stderr: '',
      stdout: "main.tex:9: Package tikz Error: I did not find the tikz library 'foo'." }],
  }) }
  const result = await session.convert(request('\\usetikzlibrary{foo}', output), signal)
  assert.equal(result.ok, false)
  assert.match(result.reason, /Could not verify tikzlibraryfoo\.code\.tex/)
})

test('系统图的恶意 special、错误 XML、编译失败和取消只导致当前围栏返回失败', async () => {
  const { active } = await addon({ 'tikz.engine': 'system' })
  const session = await active.get('tikz').createSession(signal)
  for (const result of [
    { status: 'denied' }, { status: 'error' }, ok(svg.replace('/>', ' onload="alert()"/>')),
    ok(svg.replace('<path', '<image href="https://example.com"/><path')),
    ok('<!DOCTYPE svg>' + svg), ok(svg.replace('</svg>', '')), ok(svg.replace('/>', ' fill="url(//site)"/>')),
  ]) {
    const bad = await session.convert(request('\\draw;', { run: async () => result }), signal)
    assert.ok(!bad.ok && bad.reason)
  }
  const task = new AbortController()
  const data = request('\\draw;', { async run() { task.abort(); return ok(svg) } })
  assert.equal((await session.convert(data, task.signal)).ok, false)
  assert.ok((await session.convert(request('\\draw;', { run: async () => ok(svg) }), signal)).ok)
})
