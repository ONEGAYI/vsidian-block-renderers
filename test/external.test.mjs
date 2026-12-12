import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'
import { inspectWave } from './paint.mjs'

// 只从组件公开登记的挂载入口驱动；模拟平台的逐次真实手势、来源租约与撤权。
async function fixture(t, appearance = 'original') {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  page.setDefaultTimeout(2000)
  await page.setContent('<main id="block"></main>')
  await page.addScriptTag({ path: 'dist/editor.js' })
  await page.evaluate(async ({ key, appearance }) => {
    const [{ factory }] = window[key]
    let renderer
    const a = { id: 'A' }, b = { id: 'B' }
    const label = src => src === a ? 'A' : src === b ? 'B' : 'wrong'
    const gesture = e => e ? e.isTrusted && e.target.isConnected : undefined
    const listeners = new Set()
    window.invalidate = origin => {
      for (const item of listeners) if (!origin || origin === label(item.src)) item.fn()
    }
    window.queries = []
    window.reads = []
    window.runs = []
    window.permissions = {}
    window.fragments = {}
    window.allowed = true
    window.grant = true
    await factory({
      channel: { async request(topic, revision) {
        if (revision !== null) return { ok: false }
        return { ok: true, result: {
          revision: 0, tools: { xelatex: 'available', dvisvgm: 'available' }, toolsRevision: 1,
          effective: { wavedrom: { enabled: false, aliases: [] },
            tikz: { enabled: true, aliases: [], engine: 'system', systemPreamble: '', appearance, width: 'fit' } },
        } }
      } },
      renderers: {
        register(spec) { renderer = spec; return { dispose() {} } },
        references: {
          async query(src, reference) {
            queries.push([label(src), reference])
            return { status: permissions[reference] ?? 'allowed' }
          },
          async read(src, reference) {
            const check = await this.query(src, reference)
            return check.status === 'allowed'
              ? { status: 'allowed', bytes: new TextEncoder().encode(fragments[reference] ?? '') } : check
          },
          async request(src, reference, event) {
            reads.push([label(src), reference, gesture(event)])
            if (window.hold) await new Promise(resolve => { window.finish = resolve })
            return grant ? { status: 'allowed', bytes: new Uint8Array([reads.length]) } : { status: 'denied' }
          },
          onDidInvalidate(src, fn) {
            const item = { src, fn }
            listeners.add(item)
            return { dispose() { listeners.delete(item) } }
          },
        },
        execution: { async run(src, job, { event, signal }) {
          runs.push({ source: label(src), job, gesture: gesture(event) })
          if (!allowed && !event) return { status: 'permission-required', tool: 'xelatex', diagnostics: [] }
          if (window.fail) return { diagnostics: [], ...window.fail }
          if (window.slow) await new Promise(resolve => {
            signal.onabort = () => { window.aborted = true }
            window.finish = resolve
          })
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50">' +
            '<rect width="' + (src === b ? 48 : 14) + '" height="30"/></svg>'
          return { status: 'ok', diagnostics: [], outputs: [{ name: 'out.svg', bytes: new TextEncoder().encode(svg) }] }
        } },
      }, onDispose() {},
    })
    window.mount = (code, origin = 'A', mode = 'reading') => renderer.mount(block, code, {
      language: 'tikz', mode, source: origin === 'A' ? a : origin === 'B' ? b : undefined,
      revealLine(line, event) { window.hit = [line, gesture(event)]; return true },
    })
    window.popup = code => renderer.exportSvg(code, 'tikz', { language: 'tikz', mode: 'reading', source: b })
  }, { key: SDK_BRIDGE_REGISTRY_GLOBAL, appearance })
  const block = page.locator('#block')
  return { page, block, image: block.locator('img[alt="TikZ"]'), source: block.locator('pre') }
}

test('只转交字面表格、片段和 PNG；保留行号与路径原文，去重且不把路径写入编译副本', async t => {
  const { page, image } = await fixture(t)
  const code = String.raw`\documentclass{standalone}
\usepackage{pgfplots,graphicx}
\begin{document}
% \input{ignore.tex}
\\input{not-real.tex}
\begin{tikzpicture}
\addplot+[mark={*},tooltip={x[y]}] table[x=t,y=a,col sep=comma] {./同 名.csv};
\addplot3 table {./同 名.csv};
\pgfplotstableread[col sep=comma]{/other/a.csv}\tab
\input % explanation
  {../parts/标记.tex}
\node {\includegraphics[width=5mm]{C:/figs/dot.png}};
\addplot table {x y
1 2};
\node{table{unrelated.csv}};
\input{\dynamic}
\input{program.exe}
\end{tikzpicture}
\end{document}`
  await page.evaluate(code => mount(code, 'B'), code)
  await image.waitFor()
  const { job, source } = await page.evaluate(() => runs[0])
  assert.equal(source, 'B')
  assert.deepEqual(job.inputs.slice(1), [
    { name: 'br1.csv', reference: './同 名.csv' },
    { name: 'br2.csv', reference: '/other/a.csv' },
    { name: 'br3.tex', reference: '../parts/标记.tex' },
    { name: 'br4.png', reference: 'C:/figs/dot.png' },
  ])
  assert.deepEqual(await page.evaluate(() => queries), job.inputs.slice(1).map(i => ['B', i.reference]))
  const expected = job.inputs.slice(1).reduce((s, { name, reference }) => s.replaceAll(reference, name), code)
  assert.equal(job.inputs[0].text.split('\n').slice(4).join('\n'), expected)
})

test('外部子图中的位图仍相对 B；某个引用拒绝后，另一项的一次许可不跨轮复用', async t => {
  const { page, image, block } = await fixture(t)
  await page.evaluate(() => {
    fragments['part.tex'] = '\\node{\\includegraphics{../key.png}};\\input{part.tex}'
    window.permissions = { '../key.png': 'permission-required', '/data.csv': 'permission-required' }
    mount('\\input{part.tex}\\addplot table {/data.csv};', 'B')
  })
  const read = block.getByRole('button', { name: 'Allow reading' })
  await read.click()
  await page.evaluate(() => { window.grant = false })
  await read.click()
  assert.equal(await page.evaluate(() => runs.length), 0)
  await page.evaluate(() => { window.grant = true })
  await read.click()
  await read.click()
  await image.waitFor()
  assert.deepEqual(await page.evaluate(() => reads), [
    ['B', '/data.csv', true], ['B', '../key.png', true], ['B', '../key.png', true], ['B', '/data.csv', true],
  ])
  assert.equal(await page.evaluate(() => runs[0].job.inputs[1].text), '\\node{\\includegraphics{br3.png}};\\input{br1.tex}')
  assert.deepEqual(await page.evaluate(() => runs[0].job.inputs.slice(2).map(i => [i.name, ...i.bytes])),
    [['br2.csv', 4], ['br3.png', 3]])
})

test('授权逐项绑定真实 B，拒绝仍可重试；仅本次的字节只进这一轮，执行另取可信手势', async t => {
  const { page, image, source, block } = await fixture(t)
  const code = '\\input{../marker.tex}\\node{\\includegraphics{/plots/dot.png}};'
  await page.evaluate(text => {
    window.allowed = false
    window.grant = false
    window.permissions = { '../marker.tex': 'permission-required', '/plots/dot.png': 'permission-required' }
    mount(text, 'B')
  }, code)
  assert.equal(await source.textContent(), code)
  assert.equal(await page.evaluate(() => runs.length + reads.length), 0)
  const read = block.getByRole('button', { name: 'Allow reading' })
  await read.click()
  assert.equal(await source.textContent(), code)
  assert.equal(await image.count(), 0)
  await page.evaluate(() => { window.grant = true })
  await read.click()
  await read.click()
  assert.deepEqual(await page.evaluate(() => reads), [
    ['B', '../marker.tex', true], ['B', '../marker.tex', true], ['B', '/plots/dot.png', true],
  ])
  assert.equal(await page.evaluate(() => runs[0].gesture), undefined)
  await block.getByRole('button', { name: 'Allow execution' }).click()
  const areaB = (await image.evaluate(inspectWave)).ink
  assert.deepEqual(await page.evaluate(() => runs.at(-1).job.inputs.slice(1).map(i => [i.name, ...i.bytes])),
    [['br1.tex', 2], ['br2.png', 3]])
  assert.equal(await page.evaluate(() => runs.at(-1).gesture), true)
  await page.evaluate(() => invalidate())
  assert.equal(await image.count(), 0)
  await page.evaluate(text => mount(text, 'B'), code)
  await read.waitFor()
  assert.equal(await page.evaluate(() => runs.length), 2)
  await page.evaluate(text => { window.allowed = true; window.permissions = {}; mount(text, 'A') }, code)
  const areaA = (await image.evaluate(inspectWave)).ink
  assert.ok(areaA > 0 && areaA < areaB)
  assert.equal(await page.evaluate(() => runs.at(-1).source), 'A')
  assert.equal(await page.evaluate(() => runs.at(-1).job.inputs[1].reference), '../marker.tex')
})

test('无来源、缺文件、越界、断连均不留旧图；撤权后迟到的读取和绘制不得交付', async t => {
  const { page, source, image, block } = await fixture(t)
  const path = '../mark.tex'
  const code = '\\input{' + path + '}'
  await page.evaluate(text => mount(text), code)
  await image.waitFor()
  await page.evaluate(text => mount(text, 'none'), code)
  assert.equal(await source.textContent(), code)
  assert.equal(await image.count(), 0)
  for (const status of ['denied', 'not-found', 'inaccessible', 'too-large', 'expired', 'no-source']) {
    await page.evaluate(({ text, path, status }) => { permissions[path] = status; mount(text) }, { text: code, path, status })
    assert.equal(await source.textContent(), code)
    assert.equal(await image.count(), 0)
  }
  assert.equal(await page.evaluate(() => runs.length), 1)
  await page.evaluate(({ text, path }) => {
    permissions[path] = 'permission-required'; window.hold = true; mount(text)
  }, { text: code, path })
  await block.getByRole('button', { name: 'Allow reading' }).click()
  await page.evaluate(() => { invalidate(); finish() })
  assert.equal(await page.evaluate(() => runs.length), 1)
  await page.evaluate(text => {
    window.finish = undefined; window.permissions = {}; window.slow = true; mount(text, 'B')
  }, code)
  await page.waitForFunction(() => !!window.finish)
  await page.evaluate(() => { invalidate(); finish() })
  assert.ok(await page.evaluate(() => aborted))
  assert.equal(await source.textContent(), code)
  assert.equal(await image.count(), 0)
})

test('弹窗只按 B 静默取外部文件，不复用 A 的一次许可或申请读取与执行', async t => {
  const { page, block, image } = await fixture(t)
  const code = '\\addplot table {../points.csv};'
  await page.evaluate(text => {
    permissions['../points.csv'] = 'permission-required'
    mount(text, 'A')
  }, code)
  await block.getByRole('button', { name: 'Allow reading' }).click()
  await image.waitFor()
  await assert.rejects(page.evaluate(text => popup(text), code))
  assert.deepEqual(await page.evaluate(() => queries), [['A', '../points.csv'], ['B', '../points.csv']])
  assert.equal(await page.evaluate(() => runs.length), 1)
  await page.evaluate(() => { window.permissions = {}; window.allowed = false })
  await assert.rejects(page.evaluate(text => popup(text), code))
  const svg = await page.evaluate(text => { window.allowed = true; return popup(text) }, code)
  assert.match(svg, /width="48"/)
  assert.deepEqual(await page.evaluate(() => reads), [['A', '../points.csv', true]])
  assert.deepEqual(await page.evaluate(() => runs.slice(1).map(r => [r.source, r.gesture, r.job.inputs[1]])), [
    ['B', undefined, { name: 'br1.csv', reference: '../points.csv' }],
    ['B', undefined, { name: 'br1.csv', reference: '../points.csv' }],
  ])
  await page.evaluate(() => invalidate('A'))
  assert.equal(await image.count(), 0, '弹窗释放不影响原来源的撤权监听')
})

test('外部文件超限显示原路径；含自动配色行时子图与主文同号报错只定位主文原行', async t => {
  const { page, block, source } = await fixture(t, 'dark')
  const code = '\\input{../part.tex}\n\\draww (0,0) -- (1,0);'
  const locate = block.getByRole('button', { name: 'Locate error' })
  await page.evaluate(text => {
    window.fail = { status: 'too-large', reference: '../part.tex' }
    mount(text, 'B', 'live')
  }, code)
  assert.equal(await block.locator('bdi').textContent(), '../part.tex')
  assert.match(await block.innerText(), /size limit/)
  assert.equal(await source.textContent(), code)
  assert.equal(await locate.count(), 0)

  const [main, part] = await page.evaluate(() => runs[0].job.inputs)
  assert.match(main.text, /\\AtBeginDocument\{.*\\color/)
  assert.deepEqual(part, { name: 'br1.tex', reference: '../part.tex' })
  const line = main.text.split('\n').findIndex(s => s.includes('\\draww')) + 1
  assert.ok(line > 2)
  const fail = file => page.evaluate(({ text, stdout }) => {
    window.fail = { status: 'error', tool: 'xelatex', diagnostics: [
      { tool: 'xelatex', exitCode: 1, stdout, stderr: '' },
    ] }
    mount(text, 'B', 'live')
  }, { text: code, stdout: './' + file + ':' + line + ': Undefined control sequence.' })
  await fail(part.name)
  await block.getByText('Render log', { exact: true }).click()
  assert.match(await block.innerText(), /br1\.tex:/)
  assert.equal(await locate.count(), 0)
  await fail(main.name)
  await locate.click()
  assert.deepEqual(await page.evaluate(() => hit), [2, true])
})

test('过长或过多的依赖在请求前停止；执行前复核缺权时只申请该文件', async t => {
  const { page, image, source, block } = await fixture(t)
  for (const text of [Array.from({ length: 128 }, (_, i) => '\\input{' + i + '.tex}').join('\n'),
    '\\includegraphics{' + 'p'.repeat(32768) + '.png}']) {
    await page.evaluate(code => mount(code), text)
    assert.equal(await source.textContent(), text)
    assert.equal(await page.evaluate(() => queries.length + reads.length + runs.length), 0)
  }
  await page.evaluate(() => {
    window.fail = { status: 'permission-required', reference: '../points.csv' }
    mount('\\addplot table {../points.csv};')
  })
  const read = block.getByRole('button', { name: 'Allow reading' })
  await read.waitFor()
  await page.evaluate(() => { window.fail = undefined })
  await read.click()
  await image.waitFor()
  assert.deepEqual(await page.evaluate(() => reads), [['A', '../points.csv', true]])
  assert.equal(await page.evaluate(() => runs.at(-1).gesture), undefined)
  assert.equal(await page.evaluate(() => runs.at(-1).job.inputs[1].bytes[0]), 1)
})
