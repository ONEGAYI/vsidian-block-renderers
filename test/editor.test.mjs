import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { inspectWave } from './paint.mjs'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'

const timing = readFileSync('examples/wavedrom/timing.md', 'utf8').match(/```wavedrom\r?\n([\s\S]+?)```/)[1]
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))

test('仅声明 WaveDrom，按需绘制离线时序图并随容器释放', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  await page.setContent('<svg><text id="other">Mermaid</text></svg><div id="block" style="width: 240px"></div>')
  const original = await page.locator('#other').evaluate(el => getComputedStyle(el).fontFamily)
  await page.addScriptTag({ path: 'dist/editor.js' })
  const info = await page.evaluate(async key => {
    const [{ addonId, factory }] = window[key]
    await factory({
      channel: { request: async (_topic, known) => known === null
        ? { ok: true, result: { revision: 0, effective: {
          wavedrom: { enabled: true, aliases: ['wavejson'] },
          tikz: { enabled: true, aliases: ['tikzjax'] },
        } } }
        : { ok: false, reason: 'released' } },
      locale: { get: () => 'zh-cn' },
      renderers: { register(spec) { window.renderer = spec; return { dispose() {} } } },
      onDispose() {},
    })
    const { rendererId, languages, aliases, caseInsensitive, modes } = window.renderer
    return { addonId, rendererId, languages, aliases, caseInsensitive, modes }
  }, SDK_BRIDGE_REGISTRY_GLOBAL)
  assert.deepEqual(info, {
    addonId: manifest.publisher + '.' + manifest.name,
    rendererId: 'wavedrom',
    languages: ['wavedrom'], aliases: ['wavejson'], caseInsensitive: true, modes: ['live', 'reading'],
  })
  const block = page.locator('#block')
  assert.equal(await block.locator('img').count(), 0)
  const mount = code => block.evaluate((container, value) => {
    window.renderer.mount(container, value, { language: 'WaveJSON', mode: 'live' })
  }, code)
  await mount(timing)
  const { labels, ink, scrollable } = await block.locator('img').evaluate(inspectWave)
  for (const label of ['clk', 'valid', 'data', 'A5', '3C']) assert.ok(labels.includes(label), label)
  assert.ok(ink > 500, '可见时钟和数据总线')
  assert.ok(scrollable)
  assert.equal(await page.locator('#other').evaluate(el => getComputedStyle(el).fontFamily), original)
  const release = () => block.evaluate(container => window.renderer.release(container))
  await release()
  await release()
  assert.equal(await block.locator('*').count(), 0)

  for (const bad of [
    '{"signal": []}',
    '{"signal": [["bus", {"wave":"p.", "period":-1}]]}',
    '{"signal":[{"wave":"p.", "phase":"bad"}]}',
    '{"signal":[{"wave":"p.", "period":10000}], "config":{"hscale":0}}',
    '{"signal":[{"wave":"p.", "phase":1e309}]}',
    JSON.stringify({ signal: [{ name: '\u0001', wave: '01' }] }),
  ]) {
    await mount(bad)
    await block.locator('pre').waitFor({ timeout: 1200 })
    assert.match(await block.textContent(), /WaveDrom/)
    assert.equal(await block.locator('pre').textContent(), bad)
    await release()
  }
  await mount(timing.replace('3C', 'FF'))
  assert.ok((await block.locator('img').evaluate(inspectWave)).labels.includes('FF'))
})

test('热改不重建提供者；停用释放、重启读取当前值，迟到响应不重复登记', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  await page.addScriptTag({ path: 'dist/editor.js' })
  const events = await page.evaluate(async key => {
    const [{ factory }] = window[key]
    const events = []
    const teardown = []
    let deliver
    let revision = 0
    const send = (enabled = true, aliases = ['Clock'], tikz = ['tikzjax']) => {
      deliver({ ok: true, result: { revision: revision++, effective: {
        wavedrom: { enabled, aliases }, tikz: { enabled: true, aliases: tikz },
      } } })
      return new Promise(resolve => setTimeout(resolve))
    }
    factory({
      channel: { request: (topic, known) => {
        if (topic !== 'renderers.watch') throw Error(topic)
        return new Promise(resolve => { deliver = resolve })
      } },
      renderers: { register(spec) {
        events.push(['register', spec.rendererId, ...spec.aliases])
        return {
          updateAliases(aliases) { events.push(['aliases', ...aliases]); return true },
          dispose() { events.push(['dispose']) },
        }
      } },
      onDispose(callback) { teardown.push(callback) },
    })
    if (deliver) {
      await send(false)
      await send()
      await send(true, ['Clock'], [])
      await send(true, ['Clock', 'cLoCk', 'json', 'tikz', 'Wave', 'abc', '  '], ['ABC'])
      await send(true, [])
      await send(false)
      await send(false, ['next'])
      await send(true, ['next'])
      teardown.forEach(cb => cb())
      await send(true, ['late'])
    }
    return events
  }, SDK_BRIDGE_REGISTRY_GLOBAL)
  assert.deepEqual(events, [
    ['register', 'wavedrom', 'Clock'], ['aliases', 'Clock', 'Wave'], ['aliases'],
    ['dispose'], ['register', 'wavedrom', 'next'], ['dispose'],
  ])
})
