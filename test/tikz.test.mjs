import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'
import { displayPaint, inspectWave } from './paint.mjs'
import { diagnosticSource, documentSource } from './inputSamples.mjs'

const good = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="80" height="12" fill="black"/><text y="30">信号</text></svg>'
const source = '\\begin{tikzpicture}\\node{信号};\\end{tikzpicture}'

test('TikZ 缺包只导航；同一容器热恢复、损坏回退，不影响 WaveDrom', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  await page.setContent('<div id="block"></div>')
  await page.addScriptTag({ path: 'dist/editor.js' })
  page.setDefaultTimeout(2500)
  await page.evaluate(async ({ key, good, source }) => {
    const [{ factory }] = window[key]
    const providers = new Map()
    const opened = []
    const loaded = []
    let revision = 0
    let accept
    window.tasks = { created: 0, stopped: 0, sent: [] }
    window.Worker = class {
      constructor() { tasks.created++ }
      postMessage(msg) {
        if (msg.type === 'boot') this.reply({ type: 'ready' })
        else {
          tasks.sent.push(msg)
          if (window.failure) return this.reply(window.failure)
          if (!msg.source.includes('hang')) this.reply({
            type: 'ok', id: msg.id, svg: msg.source.includes(source) ? good : msg.source.match(/<svg[\s\S]*<\/svg>/)?.[0],
          })
        }
      }
      reply(data) { queueMicrotask(() => this.onmessage?.({ data })) }
      terminate() { tasks.stopped++ }
    }
    const timer = window.setTimeout
    window.setTimeout = (fn, ms, ...args) => timer(fn, ms >= 8000 ? 150 : ms, ...args)
    let dark = false, listener, language = 'zh-cn', changed
    window.language = value => { language = value; changed?.(value) }
    window.theme = value => { dark = value; listener?.({ dark }) }
    window.deliver = async (status, version, portablePreamble, systemPreamble, appearance = 'original', width = 'fit') => {
      accept({ ok: true, result: { revision: revision++, runtime: { status, version }, effective: {
        wavedrom: { enabled: true, aliases: ['wavejson'] },
        tikz: { enabled: true, aliases: ['tikzjax'], portablePreamble, systemPreamble, appearance, width },
      } } })
      await new Promise(resolve => timer(resolve))
    }
    const start = factory({
      themeEnvironment: { get: () => ({ dark }), onChange(fn) { listener = fn; return () => { listener = null } } },
      locale: { get: () => language, onChange(fn) { changed = fn; return () => { changed = undefined } } },
      channel: { request: (topic, value) => {
        if (topic === 'renderers.watch') return new Promise(resolve => { accept = resolve })
        if (topic !== 'tikz.runtime') throw Error(topic)
        loaded.push(value)
        return Promise.resolve({ ok: true, result: { worker: '', assets: {}, fonts: {} } })
      } },
      settingsNavigation: { open(...args) { opened.push(args); return true } },
      renderers: { register(spec) {
        providers.set(spec.rendererId, spec)
        return { dispose() { providers.delete(spec.rendererId) } }
      } },
      onDispose() {},
    })
    await deliver('missing')
    await start
    const tikz = providers.get('tikz')
    window.popup = () => tikz.exportSvg(source, 'tikz')
    const wave = providers.get('wavedrom')
    window.render = text => tikz.mount(document.querySelector('#block'), text, {
      language: 'TikZ', mode: 'live', revealLine(line, e) { window.hit = [line, e.isTrusted]; return true },
    })
    window.release = () => tikz.release(document.querySelector('#block'))
    window.state = () => ({ opened, loaded, aliases: tikz?.aliases, sameWave: providers.get('wavedrom') === wave })
    if (tikz) render(source)
  }, { key: SDK_BRIDGE_REGISTRY_GLOBAL, good, source })
  assert.deepEqual(await page.evaluate(() => state()), {
    opened: [], loaded: [], aliases: ['tikzjax'], sameWave: true,
  })
  const block = page.locator('#block')
  assert.equal(await block.locator('pre').textContent(), source)
  assert.equal(await block.locator('pre').evaluate(el => getComputedStyle(el).textAlign), 'left')
  assert.match(await block.innerText(), /缺少 TikZ 运行包/)
  await page.evaluate(() => language('en'))
  assert.match(await block.innerText(), /Missing TikZ runtime/)
  assert.ok(await block.getByRole('button', { name: 'Go to TikZ settings' }).isVisible())
  await page.evaluate(() => language('zh-cn'))
  await block.getByRole('button', { name: '前往 TikZ 设置' }).click()
  const [[target, toast]] = await page.evaluate(() => state().opened)
  assert.deepEqual(target, { kind: 'group', key: 'tikz' })
  assert.equal(toast.text['zh-cn'], '请下载 TikZ 运行包，或导入离线包。')
  await page.evaluate(value => render(value), documentSource)
  assert.match(await block.innerText(), /完整文档请使用系统 LaTeX/)
  assert.deepEqual(await page.evaluate(() => state().loaded), [])
  assert.equal(await page.evaluate(() => state().opened.length), 1)
  await block.getByRole('button', { name: '前往系统 LaTeX 设置' }).click()
  assert.deepEqual(await page.evaluate(() => state().opened.at(-1)[0]), { kind: 'def', key: 'tikz.systemPreamble' })
  await page.evaluate(() => deliver('ready', '0.4.0'))
  assert.equal(await page.evaluate(() => tasks.created), 0)
  await page.evaluate(value => render(value), source)
  const image = block.locator('img[alt="TikZ"]')
  const paint = await image.evaluate(inspectWave)
  assert.ok(paint.ink > 200 && paint.labels.includes('信号'))
  await page.evaluate(() => deliver('ready', '0.4.0', '\\def\\Label{采样}', '\\systemOnly'))
  await image.waitFor()
  assert.ok((await page.evaluate(() => tasks.sent.at(-1).source)).startsWith('\\def\\Label{采样}\n\\begin{document}'))
  const before = await page.evaluate(() => tasks.created)
  await page.evaluate(() => deliver('ready', '0.4.0', '\\def\\Label{采样}', '\\different'))
  assert.equal(await page.evaluate(() => tasks.created), before)
  // Worker 前缀 3 行 + 用户导言 1 行 + 围栏声明 1 行 + 自动包装 2 行 + 绘图 2 行。
  const locate = block.getByRole('button', { name: '定位错误' })
  for (const [line, label] of [[4, '设置导言区 · 第 1 行'], [6, '自动生成的文档框架'], [9, '第 3 行']]) {
    await page.evaluate(({ line, code }) => {
      window.failure = { type: 'ok', id: 1, svg: 'partial', bodyLine: 4, line,
        firstError: 'Undefined control sequence.', log: ['TeX', '! Undefined control sequence.', 'l.' + line + ' \\draww'] }
      render(code)
    }, { line, code: diagnosticSource })
    assert.equal(await block.locator('pre').textContent(), diagnosticSource)
    assert.match(await block.innerText(), /Undefined control sequence/)
    assert.ok((await block.innerText()).includes(label))
    assert.equal(await locate.count(), line === 9 ? 1 : 0)
  }
  await locate.click()
  assert.deepEqual(await page.evaluate(() => hit), [3, true])
  await block.getByText('详细日志', { exact: true }).click()
  assert.match(await block.innerText(), /l\.9 \\draww/)
  await page.evaluate(() => language('en'))
  assert.match(await block.innerText(), /Line 3[\s\S]*Render log[\s\S]*l\.9 \\draww/)
  assert.equal(await page.evaluate(() => tasks.created), before + 3)
  await page.evaluate(() => language('zh-cn'))
  await page.evaluate(svg => { window.failure = { type: 'ok', id: 1, svg } }, good)
  await block.getByRole('button', { name: '重新渲染' }).click()
  assert.ok((await image.evaluate(inspectWave)).ink > 200)
  assert.equal(await page.evaluate(() => tasks.created), before + 4)
  await page.evaluate(() => { window.failure = undefined; render('x'.repeat(65537)) })
  assert.match(await block.innerText(), /源码过长.*代码块/)
  assert.equal(await locate.count(), 0)
  await block.getByText('详细日志', { exact: true }).click()
  assert.match(await block.innerText(), /65537.*65536/)
  assert.doesNotMatch(await block.innerText(), /UTF-16/)
  assert.equal(await page.evaluate(() => tasks.created), before + 4)
  await page.evaluate(code => render(code), source)
  await page.evaluate(() => deliver('invalid'))
  assert.equal(await image.count(), 0)
  assert.match(await block.innerText(), /损坏/)
  await assert.rejects(page.evaluate(() => popup()), /已损坏/)
  assert.deepEqual(await page.evaluate(() => state().loaded), ['0.4.0'])
  await page.evaluate(() => deliver('ready', '0.3.0'))
  await image.waitFor()
  assert.ok(await page.evaluate(() => state().sameWave))
  for (const raw of [
    '<script>alert(1)</script>', '<foreignObject/>', '<image href="https://example.invalid"/>',
    '<g onload="alert(1)"/>', '<g style="fill:url(https://example.invalid)"/>',
    '<style>body{color:red}</style>', '<path fill="url(https://example.invalid)"/>',
    '<animate attributeName="href"/>', '<g xmlns="http://www.w3.org/1999/xhtml"/>',
  ]) {
    const hostile = good.replace('</svg>', raw + '</svg>')
    await page.evaluate(code => render(code), hostile)
    await block.locator('pre').waitFor()
    assert.equal(await block.locator('pre').textContent(), hostile)
    assert.equal(await image.count(), 0)
  }
  await page.evaluate(() => render('hang'))
  await block.getByText(/TikZ 绘制超时/).waitFor()
  await block.getByText('详细日志', { exact: true }).click()
  assert.match(await block.innerText(), /便携引擎渲染超时/)
  assert.doesNotMatch(await block.innerText(), /TikZJax Next/)
  await page.evaluate(() => render('hang'))
  await page.waitForFunction(() => tasks.created > tasks.stopped)
  await page.evaluate(() => release())
  assert.ok(await page.evaluate(() => tasks.created === tasks.stopped))
  assert.equal(await block.locator('*').count(), 0)
  await page.evaluate(code => render(code), source)
  await image.waitFor()
  await block.evaluate(el => { el.style.width = '130px'; theme(true) })
  const original = await image.evaluate(displayPaint)
  assert.ok(original.overflow === 0 && original.width < original.naturalWidth)
  assert.deepEqual(original.background, [255, 255, 255, 255])
  await page.evaluate(() => deliver('ready', '0.3.0', '', '', 'editor'))
  const dark = await image.evaluate(displayPaint)
  assert.deepEqual(dark.background, [31, 31, 31, 255])
  assert.match(await page.evaluate(() => tasks.sent.at(-1).source), /\\AtBeginDocument\{.*\\color/)
  const runs = await page.evaluate(() => tasks.created)
  await page.evaluate(() => deliver('ready', '0.3.0', '', '', 'editor', 'scroll'))
  assert.ok((await image.evaluate(displayPaint)).overflow > 100)
  assert.equal(await page.evaluate(() => tasks.created), runs, '宽度改变不编译')
  const svg = await page.evaluate(() => popup())
  assert.equal(svg, await image.evaluate(el => decodeURIComponent(el.src.split(',')[1])))
  assert.match(svg, /fill="black"/, '显式黑色不改写')
  await page.evaluate(() => theme(false))
  assert.deepEqual((await image.evaluate(displayPaint)).background, [255, 255, 255, 255])
  await page.evaluate(() => { release(); theme(true) })
  assert.equal(await image.count(), 0)
})
