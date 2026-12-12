// 可选离线实测：TIKZ_PACKAGE_DIR 指向 tikz/，每个版本由 V06 导入或从上游原样复制。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'
import { csp, editor, origin } from '../probes/portable/probe.mjs'
import { register } from './register.mjs'
import { displayPaint, inspectWave } from './paint.mjs'
import { appearance, drawings, documentSource, specialist } from './inputSamples.mjs'

const dir = process.env.TIKZ_PACKAGE_DIR
assert.ok(dir, 'Set TIKZ_PACKAGE_DIR to the tikz/ folder containing 0.4.0/ and 0.3.0/')
const source = readFileSync('examples/tikz/portable.md', 'utf8').match(/```TikzJax\r?\n([\s\S]*?)```/)[1]
const { definition } = await register()
let releases, version, select, converter
const topics = new Map()
const channel = { handle(key, fn) { topics.set(key, fn) } }
definition.setup({ channel, runtimeResources: {
  register(items) { releases = items; return { ok: true } },
  onChanged(fn) { select = fn }, check: async () => ({ ok: true, value: { versions: [] } }),
}, settings: {
  registerDefinitions() {}, registerPage() {}, get: () => ({ values: {}, sources: {} }), onChanged() {},
} })
definition.enable({ channel, pages: { registerEditor() {} }, onDispose() {}, exportConverters: {
  supportsPreflight: true,
  register(item) {
    if (item.id === 'tikz') converter = item
    return { dispose() {} }
  },
}, runtimeResources: {
  async read(resource, name) {
    const bytes = readFileSync(join(dir, version, name))
    const file = releases.find(item => item.resource === resource && item.version === version)
      .files.find(file => file.name === name)
    // 代替本测试中未装载的 V06；执行 Worker 前按正式锁版清单校验。
    assert.equal(bytes.length, file.size)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256)
    return { ok: true, value: { bytes, version } }
  },
} })
const browser = await chromium.launch()
try {
  for (const entry of releases) {
    version = entry.version
    select({ versions: [{ resource: 'tikz', version, status: 'ready', selected: true }] })
    const signal = new AbortController().signal
    const session = converter.createSession(signal)
    const result = await session.convert({
      target: { kind: 'code-fence', source: appearance }, theme: 'light', format: 'svg', output: {},
    }, signal)
    session.dispose()
    assert.ok(result.ok, result.reason)
    const vector = Buffer.from(result.bytes).toString()
    assert.match(vector, /data:font\/woff2;base64,/)
    assert.doesNotMatch(vector, /data:image\/svg/)
    const engine = await topics.get('tikz.runtime')(version)
    assert.ok(engine, 'Cannot load verified engine ' + version)
    const page = await browser.newPage({ offline: true, viewport: { width: 480, height: 130 }, deviceScaleFactor: 2 })
    const errors = []
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text().slice(-220)) })
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', route => {
      const url = route.request().url()
      if (url === editor) return route.fulfill({
        contentType: 'text/html', headers: { 'Content-Security-Policy': csp },
        body: '<div id="target"></div><script src="' + origin + '/editor.js"></script>',
      })
      if (url === origin + '/editor.js') return route.fulfill({ path: 'dist/editor.js' })
      errors.push(url)
      return route.abort()
    })
    await page.goto(editor)
    await page.evaluate(async ({ key, version, engine, source }) => {
      const [{ factory }] = window[key]
      let renderer
      await factory({
        channel: { async request(topic, payload) {
          if (topic === 'tikz.runtime') return { ok: true, result: engine }
          if (payload !== null) return { ok: false, reason: 'released' }
          return { ok: true, result: { revision: 0, runtime: { status: 'ready', version }, effective: {
            wavedrom: { enabled: false, aliases: [] },
            tikz: { enabled: true, aliases: [], appearance: 'original', width: 'fit' },
          } } }
        } },
        renderers: { register(item) { renderer = item; return { dispose() {} } } },
        onDispose() {},
      })
      window.draw = code => renderer.mount(document.querySelector('#target'), code, { mode: 'live', language: 'tikz' })
      window.take = code => renderer.exportSvg(code, 'tikz')
      draw(source)
    }, { key: SDK_BRIDGE_REGISTRY_GLOBAL, version, engine, source })
    const image = page.locator('img[alt="TikZ"]')
    await page.locator('#target img, #target pre').waitFor({ timeout: 15000 })
    assert.ok(await image.count(), JSON.stringify([errors, await page.locator('body').innerText()]))
    const paint = await image.evaluate(inspectWave)
    assert.ok(paint.ink > 1000 && paint.labels.includes('采样幅度') && paint.labels.includes('信号输出'))
    console.log(version, Object.keys(engine.assets.files).length, Object.keys(engine.fonts).length, paint)
    await page.screenshot({ path: 'out/runtime-' + version + '.jpg', quality: 80 })
    for (const { name, source, paths, labels, math } of [...drawings, ...specialist]) {
      await page.evaluate(value => draw(value), source)
      await page.locator('#target img, #target pre').waitFor({ timeout: 15000 })
      assert.ok(await image.count(), name + ': ' + await page.locator('body').innerText())
      const result = await image.evaluate(inspectWave)
      const details = await image.evaluate(el => {
        const doc = new DOMParser().parseFromString(decodeURIComponent(el.src.split(',')[1]), 'image/svg+xml')
        return { paths: doc.querySelectorAll('path').length, fonts: doc.querySelectorAll('style').length }
      })
      console.log(name, details, result)
      assert.ok(result.ink > 80, name)
      if (paths) assert.ok(details.paths >= paths, name)
      if (math) assert.equal(details.fonts, 1, name)
      if (labels) for (const label of labels) assert.ok(result.labels.join('').includes(label), name + ': ' + label)
      if (name === 'circuitikz' || name === 'pgfplots') {
        assert.ok(details.paths >= 5 && result.ink > 500)
        await page.setViewportSize({ width: 540, height: 320 })
      }
      await page.screenshot({ path: 'out/' + name + '-' + version + '.jpg', quality: 80 })
    }
    await page.evaluate(value => draw(value), appearance)
    const full = await image.evaluate(displayPaint)
    const exported = await page.evaluate(async code => {
      const svg = await take(code)
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      const img = document.querySelector('#target img')
      const vector = doc.querySelector('image')?.getAttribute('href')
      const same = vector === img.getAttribute('src')
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await img.decode()
      return {
        inlineFont: !!doc.querySelector('style'),
        vector: vector?.startsWith('data:image/svg+xml'), same,
      }
    }, appearance)
    assert.deepEqual(exported, { inlineFont: false, vector: true, same: true })
    const popup = await image.evaluate(displayPaint)
    assert.equal(popup.naturalWidth, full.naturalWidth)
    assert.equal(popup.naturalHeight, full.naturalHeight)
    assert.ok(popup.ink > 1000 && popup.orange > 100)
    assert.ok(Math.abs(full.ink - popup.ink) < 10, '单图 SVG 栅格化保留正文全部字形和线条')
    console.log('Portable snapshot:', version, popup)
    await image.evaluate(async (img, svg) => {
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await img.decode()
    }, vector)
    const host = await image.evaluate(displayPaint)
    console.log('Portable export:', version, host)
    assert.equal(host.naturalWidth, full.naturalWidth)
    assert.ok(Math.abs(full.ink - host.ink) < 10 && host.orange === full.orange)
    await page.evaluate(value => draw(value), documentSource)
    await page.getByText('Full documents require system LaTeX.', { exact: true }).waitFor({ timeout: 1500 })
    assert.equal(await page.locator('pre').textContent(), documentSource)
    for (const bad of ['\\input{not-in-bundle.tex}', '\\usepackage{absent-pkg}\n\\node{looks good};',
      '\\begin{tikzpicture}\\special{dvisvgm:raw <script>alert(1)</script>}\\end{tikzpicture}']) {
      await page.evaluate(value => draw(value), bad)
      await page.locator('#target pre').waitFor({ timeout: 5000 })
      assert.equal(await page.locator('#target pre').textContent(), bad)
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}
