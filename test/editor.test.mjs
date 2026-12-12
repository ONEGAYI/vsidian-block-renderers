import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { inspectWave } from './paint.mjs'
import { examples, invalid, verifyPaint } from './waveExamples.mjs'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'

const timing = examples[0].code
const manifest = JSON.parse(readFileSync('package.json', 'utf8'))

async function openWave(t) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  await page.setContent('<svg><text id="other">Mermaid</text></svg><div style="display:grid;width:240px"><div id="block"></div></div>')
  const original = await page.locator('#other').evaluate(el => getComputedStyle(el).fontFamily)
  await page.addScriptTag({ path: 'dist/editor.js' })
  const info = await page.evaluate(async key => {
    const [{ addonId, factory }] = window[key]
    const providers = new Map()
    await factory({
      channel: { request: async (_topic, known) => known === null
        ? { ok: true, result: { revision: 0, runtime: { status: 'missing' }, effective: {
          wavedrom: { enabled: true, aliases: ['wavejson'] },
          tikz: { enabled: true, aliases: ['tikzjax'] },
        } } }
        : { ok: false, reason: 'released' } },
      locale: { get: () => 'zh-cn' },
      renderers: { register(spec) {
        providers.set(spec.rendererId, spec)
        return { dispose() { providers.delete(spec.rendererId) } }
      } },
      onDispose() {},
    })
    window.renderer = providers.get('wavedrom')
    const { rendererId, languages, aliases, caseInsensitive, modes } = window.renderer
    return { addonId, rendererId, languages, aliases, caseInsensitive, modes, hasTikz: providers.has('tikz') }
  }, SDK_BRIDGE_REGISTRY_GLOBAL)
  const block = page.locator('#block')
  const mount = (code, language = 'WaveJSON') => block.evaluate((container, value) => {
    window.renderer.mount(container, value.code, { language: value.language, mode: 'live' })
  }, { code, language })
  return { info, page, block, original, mount }
}

test('与 TikZ 同时登记时，WaveDrom 按需绘制离线时序图并随容器释放', async t => {
  const { info, page, block, original, mount } = await openWave(t)
  assert.deepEqual(info, {
    addonId: manifest.publisher + '.' + manifest.name,
    rendererId: 'wavedrom',
    hasTikz: true,
    languages: ['wavedrom'], aliases: ['wavejson'], caseInsensitive: true, modes: ['live', 'reading'],
  })
  assert.equal(await block.locator('img').count(), 0)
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

test('三类 WaveDrom 都能用严格 JSON 和宽松数据离线实绘', async t => {
  const { block, mount } = await openWave(t)
  for (const example of examples) {
    await t.test(example.labels.join(' / '), async () => {
      if (example.language === 'wavedrom') JSON.parse(example.code)
      else assert.throws(() => JSON.parse(example.code))
      await mount(example.code, example.language)
      const image = block.locator('img')
      assert.equal(await image.count(), 1, await block.textContent())
      verifyPaint(example, await image.evaluate(inspectWave))
    })
  }
})

test('拒绝函数、调用和表达式，不执行源码；注释和字符串不误判', async t => {
  const { page, block, mount } = await openWave(t)
  for (const bad of [
    invalid.code,
    "{signal:[{wave:function () { return '01' }}]}",
    "{reg:[{bits: 2 * 4}]}",
    "{assign: [['Y', (() => 'A')()]]}",
    "{signal:[{wave: (window.executed = true, '01') }]}",
    "{signal:[{wave: `0${1}`}]}",
  ]) {
    await mount(bad)
    assert.match(await block.innerText(), /JSON5.*表达式/)
    assert.equal(await block.locator('pre').textContent(), bad)
  }
  assert.equal(await page.evaluate(() => window.executed), undefined)
  await mount("{ /* function */ signal: [{name:'f(x) // test', wave:'01'}], }")
  assert.ok((await block.locator('img').evaluate(inspectWave)).labels.includes('f(x) // test'))
})

test('WaveDrom 显示原始数据和可展开的解析错误，只用当前实时预览的真实点击定位', async t => {
  const { page, block, mount } = await openWave(t)
  const bad = "{\n  // test\n  signal: [{wave: '01'.repeat(3)}]\n}"
  const render = mode => block.evaluate((el, { mode, bad }) => {
    window.renderer.mount(el, bad, { language: 'wavejson', mode,
      revealLine(line, e) { window.hit = [line, e.isTrusted, e.target.isConnected]; return true },
    })
  }, { mode, bad })
  await render('live')
  assert.match(await block.innerText(), /第 3 行/)
  assert.equal(await block.locator('pre').textContent(), bad)
  assert.equal(await page.evaluate(() => renderer.usesSource), true)
  const log = block.getByText('详细日志', { exact: true })
  assert.doesNotMatch(await block.innerText(), /invalid character/)
  await log.click()
  assert.match(await block.innerText(), /JSON5: invalid character .* at 3:/)
  assert.equal(await block.evaluate(el => el.scrollWidth), 240)
  const locate = block.getByRole('button', { name: '定位错误' })
  await locate.click()
  assert.deepEqual(await page.evaluate(() => hit), [3, true, true])
  const again = block.getByRole('button', { name: '重新渲染' })
  await again.evaluate(el => { window.old = el })
  await again.click()
  assert.equal(await page.evaluate(() => old.isConnected), false)
  assert.equal(await block.locator('pre').textContent(), bad)
  await render('reading')
  assert.equal(await locate.count(), 0)
  await mount(bad)
  assert.equal(await locate.count(), 0, '旧宿主没有公开定位入口')
  await block.evaluate(el => renderer.mount(el, '{reg: []}', { mode: 'live', revealLine() {} }))
  assert.equal(await locate.count(), 0, '参数检查没有可信行号')
  await log.click()
  assert.match(await block.innerText(), /TypeError: diagram/)
  await mount(timing)
  await page.evaluate(() => old.click())
  verifyPaint(examples[0], await block.locator('img').evaluate(inspectWave))
})

test('仅处理一种图；无效参数、异常规模、伪造长度不能进入绘图循环', async t => {
  const { block, mount } = await openWave(t)
  for (const bad of [
    '{"signal":[{"wave":"01"}],"assign":[["Y","A"]]}',
    "{reg: []}", "{reg:[{bits:-1}]}", "{reg:[{bits:0.5}]}", "{reg:[{bits:'8'}]}",
    "{reg:[{bits:8}], config:{bits:1e9}}", "{reg:[{bits:8}], config:{lanes:1e9}}",
    "{reg:[{bits:1}], config:{bits:1024, lanes:256}}",
    "{reg:[{bits:1e9,name:0}], config:{bits:8}}",
    JSON.stringify({ reg: [{ bits: 128, attr: Array(256).fill(1) }] }),
    "{assign:[[]]}", "{assign:[['Y']]}", "{assign:[['Y', ['&', null, 'B']]]}",
    "{assign:[{length:1e9}]}", "{assign:[['Y','A']], config:{fontWidth:Infinity}}",
    JSON.stringify({ assign: [['Y', Array(100).fill(0).reduce(tree => ['~', tree], 'A')]] }),
    JSON.stringify({ assign: Array(3000).fill(['Y', 'A']) }),
    "{signal:[{wave:'01'}], config:{hscale:NaN}}",
    "{signal:[{wave:'01'}], __proto__:{reg:[{bits:8}]}}",
    "{reg:[{bits:8}],config:{hspace:1000000,vspace:1000000}}",
    "{signal:[{wave:'01',over:'" + '1'.repeat(20000) + "'}]}",
    "{signal:[{wave:'01'}], comment:'" + 'a'.repeat(150000) + "'}",
  ]) {
    await mount(bad)
    assert.equal(await block.locator('pre').count(), 1, bad.slice(0, 80))
    assert.equal(await block.evaluate(el => el.clientWidth), 240, '过长的错误源码不应撑宽容器')
  }
  await mount(timing)
  verifyPaint(examples[0], await block.locator('img').evaluate(inspectWave))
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
