import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { displayPaint, inspectWave } from './paint.mjs'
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
    let accept, revision = 0, dark = false, listener, language = 'zh-cn', changed
    window.language = value => { language = value; changed?.(value) }
    window.theme = value => { dark = value; listener?.({ dark }) }
    window.change = async (appearance = 'editor', width = 'scroll') => {
      accept({ ok: true, result: { revision: revision++, runtime: { status: 'missing' }, effective: {
          wavedrom: { enabled: true, aliases: ['wavejson'], appearance, width },
          tikz: { enabled: true, aliases: ['tikzjax'] },
        } } })
      await new Promise(resolve => setTimeout(resolve))
    }
    const pending = factory({
      channel: { request: () => new Promise(resolve => { accept = resolve }) },
      themeEnvironment: { get: () => ({ dark }), onChange(fn) { listener = fn; return () => { listener = null } } },
      locale: { get: () => language, onChange(fn) { changed = fn; return () => { changed = undefined } } },
      renderers: { register(spec) {
        providers.set(spec.rendererId, spec)
        return { dispose() { providers.delete(spec.rendererId) } }
      } },
      onDispose() {},
    })
    await change()
    await pending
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

test('三类图跟随编辑器，指定皮肤和显式颜色优先；弹窗取整图，宽度仅作用于正文', async t => {
  const { page, block, mount } = await openWave(t)
  const img = block.locator('img')
  const paint = () => img.evaluate(displayPaint)
  for (const { code } of [examples[1], examples[2], examples[4]]) {
    await page.evaluate(() => theme(false))
    await mount(code)
    const light = await paint()
    assert.deepEqual(light.background, [255, 255, 255, 255])
    await page.evaluate(() => theme(true))
    const dark = await paint()
    assert.deepEqual(dark.background, [31, 31, 31, 255])
    assert.ok(light.ink > 100 && dark.ink > 100)
    assert.equal(light.naturalWidth, dark.naturalWidth)
  }
  const frame = examples[1].code
  await mount(frame)
  const original = await paint()
  assert.ok(original.overflow > 2000 && original.orange > 5)
  await page.evaluate(() => change('light', 'fit'))
  const scaled = await paint()
  assert.deepEqual(scaled.background, [255, 255, 255, 255])
  assert.equal(scaled.overflow, 0)
  assert.ok(Math.abs(scaled.width - 240) < 1, '等比换算允许不足一个 CSS 像素的舍入')
  assert.ok(Math.abs(scaled.height - 240 * original.naturalHeight / original.naturalWidth) < 1)
  assert.ok(scaled.orange > 5)
  const svg = await page.evaluate(code => renderer.exportSvg(code, 'wavejson'), frame)
  assert.equal(svg, await img.evaluate(el => decodeURIComponent(el.src.split(',')[1])))
  assert.match(svg, /width="2620"/)
  assert.match(svg, /Stop/)
  await page.evaluate(() => { theme(false); return change('dark') })
  assert.deepEqual((await paint()).background, [31, 31, 31, 255])
  await mount(frame.replace('hscale: 4', "skin: 'default', hscale: 4"))
  assert.deepEqual((await paint()).background, [255, 255, 255, 255])
  await page.evaluate(() => { theme(true); return change('original') })
  await mount(frame)
  assert.deepEqual((await paint()).background, [255, 255, 255, 255])
  await mount(frame.replace('hscale: 4', "skin: 'dark', hscale: 4"))
  assert.deepEqual((await paint()).background, [31, 31, 31, 255])
  await block.evaluate(el => { renderer.release(el); theme(false); return change('editor') })
  assert.equal(await img.count(), 0)
})

test('时序图中引用的字形保留笔画：时钟中间不被填实，低高低三个平台连续', async t => {
  const { page, block, mount } = await openWave(t)
  await mount("{head:{text:'TRIGGER'},signal:[{name:'clk',wave:'P.....'},{name:'en',wave:'0.1.0.'}]}")
  for (const dark of [false, true]) {
    await page.evaluate(value => theme(value), dark)
    const rows = await block.locator('img').evaluate(async img => {
      await img.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight })
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const background = ctx.getImageData(0, 0, 1, 1).data[0]
      return [51, 58, 71, 81, 101].map(y => {
        const row = ctx.getImageData(90, y, 200, 1).data
        return row.filter((v, i) => i % 4 === 0 && Math.abs(background - v) > 128).length
      })
    })
    assert.ok(rows[0] > 50 && rows[1] < 40 && rows.slice(2).every(v => v > 50), JSON.stringify(rows))
  }
})

test('提供给弹窗的 SVG 限于静态绘制，拒绝外部资源与笔记注入的样式表', async t => {
  const { page } = await openWave(t)
  assert.deepEqual(await page.evaluate(() => renderer.exportFormats), ['svg'])
  for (const text of [
    ['image', { href: 'https://example.invalid/image.svg' }],
    ['style', 'text{display:none}'],
    ['tspan', { style: 'fill:url(https://example.invalid/color)' }, 'abc'],
  ]) {
    const code = JSON.stringify({ signal: [{ name: 'clk', wave: 'p...' }], head: { text } })
    await assert.rejects(page.evaluate(code => renderer.exportSvg(code, 'wavedrom'), code))
  }
})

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
  await page.evaluate(() => theme(true))
  assert.match(await block.innerText(), /JSON5: invalid character .* at 3:/)
  assert.equal(await block.evaluate(el => el.scrollWidth), 240)
  await block.locator('details').evaluate(el => { window.details = el; language('en') })
  assert.match(await block.innerText(), /WaveDrom: Use JSON or JSON5.*Line 3/)
  assert.match(await block.innerText(), /Render log[\s\S]*invalid character/)
  assert.ok(await block.getByRole('button', { name: 'Locate error' }).isVisible())
  assert.ok(await block.getByRole('button', { name: 'Render again' }).isVisible())
  assert.ok(await block.locator('details').evaluate(el => el === window.details && el.open))
  await page.evaluate(() => language('zh-cn'))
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
  assert.match(await block.innerText(), /顶层必须且只能包含 signal、reg 或 assign/)
  assert.doesNotMatch(await block.innerText(), /TypeError:/)
  await page.evaluate(() => language('en'))
  assert.match(await block.innerText(), /Top-level object must contain exactly one/)
  await page.evaluate(() => language('zh-cn'))
  await mount(timing)
  await page.evaluate(() => { old.click(); language('en') })
  assert.equal(await page.evaluate(() => old.textContent), '重新渲染', '已替换的提示不再订阅语言变化')
  verifyPaint(examples[0], await block.locator('img').evaluate(inspectWave))
})

test('阅读模式可直接复制折叠的 WaveDrom 日志，拒绝后能重试，窄栏内按钮并排', async t => {
  const { page, block, mount } = await openWave(t)
  await block.evaluate(el => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(value) {
        if (!window.allowCopy) throw new Error('denied')
        window.copied = value
      },
    } })
    renderer.mount(el, '{reg: []}', { mode: 'reading', language: 'wavedrom' })
  })
  const copy = block.getByRole('button', { name: '复制日志', exact: true })
  const render = block.getByRole('button', { name: '重新渲染' })
  assert.ok(await copy.isVisible(), '收起时也能直接复制')
  const [a, b] = await Promise.all([render.boundingBox(), copy.boundingBox()])
  assert.ok(a.x + a.width <= b.x && a.y < b.y + b.height && b.y < a.y + a.height)
  await copy.click()
  assert.equal(await block.getByRole('status').innerText(), '复制失败')
  assert.equal(await block.locator('details[open]').count(), 0)
  await page.evaluate(() => { language('en'); window.allowCopy = true })
  const retry = block.getByRole('button', { name: 'Copy log', exact: true })
  await retry.press('Enter')
  assert.equal(await block.getByRole('status').innerText(), 'Copied')
  assert.match(await page.evaluate(() => window.copied), /Top-level object must contain exactly one/)
  assert.doesNotMatch(await page.evaluate(() => window.copied), /TypeError:/)
  assert.equal(await block.locator('details[open]').count(), 0)
  assert.equal(await block.evaluate(el => el.scrollWidth), 240)
  await mount(timing)
  assert.equal(await retry.count(), 0)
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

test('WaveDrom 按源码字符串长度而非 UTF-8 字节数限额，超长双语提示与日志均不写 KB', async t => {
  const { page, block, mount } = await openWave(t)
  const chineseNote = '// ' + '中'.repeat(45000) + '\n' + timing
  assert.ok(Buffer.byteLength(chineseNote, 'utf8') > 128 * 1024 && chineseNote.length < 128 * 1024)
  await mount(chineseNote)
  verifyPaint(examples[0], await block.locator('img').evaluate(inspectWave))

  const tooLong = '// ' + 'a'.repeat(128 * 1024) + '\n' + timing
  await mount(tooLong)
  await block.getByText('详细日志', { exact: true }).click()
  const zhTitle = await block.locator('strong').innerText()
  const zhLog = await block.locator('details').innerText()
  assert.match(zhTitle, /源码过长.*131072 字符/)
  assert.match(zhLog, /131072 字符上限/)
  assert.doesNotMatch(zhTitle + '\n' + zhLog, /\bKB\b/i)

  await page.evaluate(() => language('en'))
  const enTitle = await block.locator('strong').innerText()
  const enLog = await block.locator('details').innerText()
  assert.match(enTitle, /Source too long.*131,072 characters/)
  assert.match(enLog, /131,072-character limit/)
  assert.doesNotMatch(enTitle + '\n' + enLog, /\bKB\b/i)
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
