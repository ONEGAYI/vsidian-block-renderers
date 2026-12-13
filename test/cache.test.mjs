import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'
import { displayPaint, inspectWave } from './paint.mjs'
import { register } from './register.mjs'
import { examples } from './waveExamples.mjs'

// 真实打包的组件宿主与页面；只模拟平台提供的权限、存储、来源和编译器。
async function fixture(t) {
  const files = new Map()
  const start = async () => {
    const { definition } = await register()
    const handlers = {}
    definition.setup({
      channel: { handle(topic, fn) { handlers[topic] = fn } },
      settings: { registerDefinitions() {}, registerPage() {}, onChanged() {} },
      storage: {
        async list() { return { ok: true, entries: [...files.keys()].map(path => ({ path, kind: 'file' })) } },
        async readFile(path) { return { ok: true, value: files.get(path) } },
        async writeFile(path, value) { files.set(path, value); return { ok: true } },
        async deleteFile(path) { return { ok: files.delete(path) } },
      },
    })
    return handlers['renderers.cache']
  }
  let handler = await start()
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  page.setDefaultTimeout(3000)
  await page.route('https://cache.test/', route => route.fulfill({ contentType: 'text/html', body: '<main id="block"></main>' }))
  await page.goto('https://cache.test/')
  await page.exposeFunction('requestCache', data => handler(data))
  await page.addScriptTag({ path: 'dist/editor.js' })
  await page.evaluate(async key => {
    const [{ factory }] = window[key]
    const providers = {}
    let next, revision = 0, dark = false, listener
    window.theme = value => { dark = value; listener({ dark }) }
    const svg = width => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40">' +
      '<rect width="' + width + '" height="25"/></svg>'
    const prefs = { wavedrom: { enabled: true, aliases: [], appearance: 'editor', width: 'scroll' },
      tikz: { enabled: true, aliases: [], appearance: 'original', width: 'fit',
        engine: 'system', portablePreamble: '', systemPreamble: '' } }
    window.data = { 'part.tex': '\\includegraphics{key.png}', 'key.png': 'png', 'values.csv': 'A' }
    window.calls = []
    window.queries = []
    window.workers = 0
    window.hits = []
    window.puts = 0
    window.reads = []
    window.engine = 'system-1'
    window.allowed = true
    window.Worker = class {
      constructor() { workers++ }
      postMessage(message) {
        const data = message.type === 'boot' ? { type: 'ready' } : { type: 'ok', id: 1, svg: svg(24) }
        queueMicrotask(() => this.onmessage({ data }))
      }
      terminate() {}
    }
    const start = factory({
      themeEnvironment: { get: () => ({ dark }), onChange(fn) { listener = fn; return () => { listener = null } } },
      channel: { async request(topic, payload) {
        if (topic === 'renderers.watch') return new Promise(resolve => { next = resolve })
        if (topic === 'tikz.runtime') return { ok: true, result: { worker: '', assets: {}, fonts: {} } }
        if (topic !== 'renderers.cache') throw Error(topic)
        const result = await requestCache(payload)
        if (payload.action === 'put') window.puts++
        if (payload.action === 'get') {
          hits.push(result.hit ?? 'miss')
          if (window.delay) await new Promise(resolve => { window.resume = resolve })
        }
        return { ok: true, result }
      } },
      renderers: {
        register(spec) { providers[spec.rendererId] = spec; return { dispose() {} } },
        references: {
          async cachePartition(source) { return source.partition },
          async read(source, path) {
            reads.push([source.partition, path])
            if (window.denied === path) return { status: 'permission-required' }
            return { status: 'allowed', bytes: new TextEncoder().encode(data[path]) }
          },
          async request() {
            if (window.persist) window.denied = undefined
            return { status: 'allowed', bytes: new Uint8Array([5]) }
          },
          onDidInvalidate(source, listener) {
            window.revoke = listener
            return { dispose() { if (window.revoke === listener) window.revoke = undefined } }
          },
        },
        execution: {
          async query(source, programs) {
            queries.push([source.partition, ...programs])
            return allowed ? { status: 'allowed', engineKey: engine } : { status: 'permission-required' }
          },
          async run(source, job, { event }) {
            if (!allowed && !event) return { status: 'permission-required', diagnostics: [] }
            calls.push([source.partition, job.inputs[0].text])
            window.inputs = job.inputs
            return { status: 'ok', diagnostics: [{ tool: 'dvisvgm', exitCode: 0, stdout: 'render ' + calls.length, stderr: '' }],
              engineKey: allowed && !window.once ? engine : undefined,
              outputs: [{ name: 'out.svg', bytes: new TextEncoder().encode(svg(source.partition === 'B' ? 48 : 12)) }] }
          },
        },
      },
      onDispose() {},
    })
    window.send = async (patch = {}, status = 'ready', version = '0.4.0') => {
      prefs.tikz = { ...prefs.tikz, ...patch }
      next({ ok: true, result: { revision: revision++, toolsRevision: 1,
        tools: { xelatex: 'available', dvisvgm: 'available' }, runtime: { status, version },
        effective: structuredClone(prefs) } })
      await new Promise(resolve => setTimeout(resolve))
    }
    await send()
    await start
    let last, id = 0
    window.mount = (partition = 'A', code = '\\input{part.tex}\\addplot table {values.csv};', type = 'tikz') => {
      last?.release(block)
      last = providers[type]
      last.mount(block, code, { language: type, mode: 'live', source: { id: String(++id), partition: partition || undefined } })
    }
    window.release = () => last.release(block)
    window.popup = (partition, code) => providers.tikz.exportSvg(code, 'tikz', {
      language: 'tikz', mode: 'reading', source: { id: String(++id), partition },
    })
  }, SDK_BRIDGE_REGISTRY_GLOBAL)
  const block = page.locator('#block')
  return { page, block, image: block.locator('img'), files, restart: async () => { handler = await start() } }
}

test('WaveDrom 等待磁盘回复时换主题，深色图不被迟到的浅色结果替换', async t => {
  const { page, image, restart } = await fixture(t)
  const wave = () => page.evaluate(code => mount('A', code, 'wavedrom'), examples[0].code)
  await wave()
  assert.deepEqual((await image.evaluate(displayPaint)).background, [255, 255, 255, 255])
  await restart()
  await page.evaluate(() => { window.delay = true })
  await wave()
  await page.waitForFunction(() => !!window.resume)
  await page.evaluate(() => { window.delay = false; theme(true) })
  const dark = await image.evaluate(displayPaint)
  assert.deepEqual(dark.background, [31, 31, 31, 255])
  assert.ok(dark.ink > 500)
  await page.evaluate(() => resume())
  assert.deepEqual((await image.evaluate(displayPaint)).background, dark.background)
  assert.deepEqual(await page.evaluate(() => hits), ['miss', 'disk', 'miss'])
  await page.evaluate(() => { revoke(); theme(false) })
  assert.equal(await image.count(), 0)
  assert.equal(await page.evaluate(() => hits.length), 3)
})

for (const engine of ['portable', 'system']) {
  test(engine + ' 首次从弹窗取图也应在解码后写入缓存，正文复用', async t => {
    const { page, image } = await fixture(t)
    const code = '\\draw (0,0) circle (1);'
    await page.evaluate(engine => send({ engine }), engine)
    await page.evaluate(code => popup('A', code), code)
    await page.evaluate(code => mount('A', code), code)
    assert.ok((await image.evaluate(inspectWave)).ink > 0)
    assert.deepEqual(await page.evaluate(() => hits), ['miss', 'memory'])
    assert.equal(await page.evaluate(() => workers + calls.length), 1)
  })

  test(engine + ' 正文与弹窗只在同一来源与配色下复用，调整宽度不重新取图', async t => {
    const { page, image } = await fixture(t)
    const code = '\\draw (0,0) circle (1);'
    await page.evaluate(engine => send({ engine, appearance: 'dark' }), engine)
    await page.evaluate(code => mount('A', code), code)
    const dark = [31, 31, 31, 255]
    assert.deepEqual((await image.evaluate(displayPaint)).background, dark)
    await page.evaluate(() => send({ width: 'scroll' }))
    assert.equal(await image.evaluate(img => img.style.maxWidth), 'none')
    assert.deepEqual(await page.evaluate(() => hits), ['miss'])
    for (const note of ['A', 'B']) {
      const svg = await page.evaluate(([note, code]) => popup(note, code), [note, code])
      assert.match(svg, /fill="#1f1f1f"/)
    }
    assert.deepEqual(await page.evaluate(() => hits), ['miss', 'memory', 'miss'])
    await page.evaluate(() => send({ appearance: 'light' }))
    assert.deepEqual((await image.evaluate(displayPaint)).background, [255, 255, 255, 255])
    await page.evaluate(() => send({ appearance: 'dark' }))
    assert.deepEqual((await image.evaluate(displayPaint)).background, dark)
    assert.deepEqual(await page.evaluate(() => hits), ['miss', 'memory', 'miss', 'miss', 'memory'])
    assert.equal(await page.evaluate(() => workers + calls.length), 3)
  })
}

test('系统图解码失败不落盘；重新渲染跳过旧缓存，保留重新编译的日志', async t => {
  const { page, block, image, files } = await fixture(t)
  await page.evaluate(() => {
    const proto = HTMLImageElement.prototype
    const src = Object.getOwnPropertyDescriptor(proto, 'src')
    Object.defineProperty(proto, 'src', { ...src, set(value) {
      src.set.call(this, window.failDecode ? 'data:image/svg+xml,invalid' : value)
    } })
    window.failDecode = true
    mount()
  })
  const retry = block.getByRole('button', { name: 'Render again' })
  await retry.waitFor()
  assert.equal(files.size, 0)
  assert.match(await block.locator('details').textContent(), /render 1/)
  await page.evaluate(() => { window.failDecode = false; mount() })
  assert.ok((await image.evaluate(inspectWave)).ink > 0)
  await page.waitForFunction(() => calls.length === 2)
  await page.evaluate(() => { window.failDecode = true; mount() })
  await retry.waitFor()
  assert.equal(await page.evaluate(() => calls.length), 2)
  await retry.click()
  await retry.waitFor()
  assert.match(await block.locator('details').textContent(), /render 3/)
  await page.evaluate(() => { window.failDecode = false })
  await retry.click()
  assert.ok((await image.evaluate(inspectWave)).ink > 0)
  assert.equal(await page.evaluate(() => calls.length), 4)
})

test('系统每次都核对真实来源、程序身份及子图间接依赖；原文、配置或任一内容变化都不串图', async t => {
  const { page, image, files, restart } = await fixture(t)
  async function draw(note = 'A') {
    await page.evaluate(note => mount(note), note)
    return (await image.evaluate(inspectWave)).ink
  }
  const a = await draw()
  assert.ok(a > 0)
  assert.equal(await draw(), a)
  assert.equal(await page.evaluate(() => calls.length), 1)
  await restart()
  assert.equal(await draw(), a)
  assert.deepEqual(await page.evaluate(() => hits), ['miss', 'memory', 'disk'])
  assert.deepEqual(await page.evaluate(() => queries), Array(3).fill(['A', 'xelatex', 'dvisvgm']))
  assert.equal(await page.evaluate(() => reads.length), 9)
  assert.ok(await draw('B') > a * 2)
  for (const file of ['values.csv', 'key.png', 'part.tex']) {
    await page.evaluate(file => { data[file] += '!' }, file)
    await draw()
  }
  await page.evaluate(() => { window.engine = 'system-2' })
  await draw()
  await page.evaluate(() => send({ systemPreamble: '\\def\\x{3}' }))
  await image.waitFor()
  assert.equal(await page.evaluate(() => calls.length), 7)
  await page.evaluate(() => { window.engine = undefined })
  await draw()
  await draw()
  await page.evaluate(() => { window.engine = 'system-2' })
  await draw('')
  assert.equal(await page.evaluate(() => calls.length), 10)
  assert.equal(files.size, 7)
})

test('文件和执行许可分别复核；仅本次不存图；撤权、释放后不显示迟到的命中', async t => {
  const { page, image, block, files } = await fixture(t)
  await page.evaluate(() => mount())
  await image.waitFor()
  await page.evaluate(() => { window.denied = 'key.png'; mount() })
  await block.getByRole('button', { name: 'Allow reading' }).click()
  await image.waitFor()
  assert.equal(await page.evaluate(() => calls.length), 2)
  assert.equal(files.size, 1)
  await page.evaluate(() => { window.denied = undefined; window.allowed = false; mount() })
  await block.getByRole('button', { name: 'Allow execution' }).click()
  await image.waitFor()
  assert.equal(await page.evaluate(() => calls.length), 3)
  assert.equal(files.size, 1)
  await page.evaluate(() => { window.allowed = true; window.once = true; mount('B') })
  await image.waitFor()
  assert.equal(files.size, 1)
  for (const action of ['revoke', 'release']) {
    await page.evaluate(() => { window.delay = true; window.resume = undefined; mount() })
    await page.waitForFunction(() => !!window.resume)
    await page.evaluate(action => { window[action](); resume() }, action)
    assert.equal(await image.count(), 0)
  }
})

test('持久读取授权后按最新字节编译和复用，而非确认框先前交付的旧快照', async t => {
  const { page, image, block } = await fixture(t)
  await page.evaluate(() => { window.denied = 'key.png'; window.persist = true; mount() })
  await block.getByRole('button', { name: 'Allow reading' }).click()
  assert.ok((await image.evaluate(inspectWave)).ink > 0)
  await page.waitForFunction(() => window.puts >= 1)
  assert.equal(await page.evaluate(() => new TextDecoder().decode(inputs.at(-1).bytes)), 'png')
  await page.evaluate(() => mount())
  await image.waitFor()
  assert.equal(await page.evaluate(() => calls.length), 1)
})

test('便携 TikZ 按运行包和导言区复用，损坏不出图；WaveDrom 重开从磁盘复用且晚到回包不覆盖新图', async t => {
  const { page, image, block, restart } = await fixture(t)
  await page.evaluate(() => send({ engine: 'portable' }))
  const draw = async () => {
    await page.evaluate(() => mount('A', '\\draw (0,0) circle (1);'))
    await image.waitFor()
  }
  await draw()
  await draw()
  assert.equal(await page.evaluate(() => workers), 1)
  await page.evaluate(() => send({}, 'invalid'))
  assert.match(await block.innerText(), /Damaged/)
  assert.equal(await image.count(), 0)
  await page.evaluate(() => send({}, 'ready', '0.3.0'))
  await image.waitFor()
  await page.evaluate(() => send({ portablePreamble: '\\def\\x{3}' }, 'ready', '0.3.0'))
  await image.waitFor()
  assert.equal(await page.evaluate(() => workers), 3)
  const wave = code => page.evaluate(code => mount('A', code, 'wavedrom'), code)
  const timing = "{signal:[{name:'clk',wave:'p..'}]}"
  await wave(timing)
  assert.ok((await image.evaluate(inspectWave)).ink > 100)
  await restart()
  await wave(timing)
  assert.ok((await image.evaluate(inspectWave)).labels.includes('clk'))
  assert.equal(await page.evaluate(() => hits.at(-1)), 'disk')
  await page.evaluate(() => { window.delay = true })
  await wave(timing)
  await page.waitForFunction(() => !!window.resume)
  await page.evaluate(() => { window.delay = false })
  await wave(timing.replace('clk', 'rst'))
  await image.waitFor()
  await page.evaluate(() => resume())
  assert.ok((await image.evaluate(inspectWave)).labels.includes('rst'))
})
