import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'

async function openSettings(t) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(2500)
  await page.setContent('<main></main>')
  await page.addScriptTag({ path: 'dist/settings.js' })
  await page.addStyleTag({ path: 'dist/settings.css' })
  await page.evaluate(async key => {
    const [{ factory }] = window[key]
    const user = {
      tikz: { engine: 'portable', enabled: true, aliases: [], appearance: 'original', width: 'fit' },
      wavedrom: { enabled: true, aliases: [], appearance: 'editor', width: 'scroll' },
    }
    const state = { revision: 0, user, effective: structuredClone(user), overrides: [],
      runtime: { status: 'missing' }, tools: { xelatex: 'available', dvisvgm: 'unconfigured' } }
    window.required = {}
    window.writes = []
    window.cacheActions = []
    window.locale = 'en'
    await factory({
      mountRoot: () => document.querySelector('main'),
      locale: { get: () => window.locale, onChange(fn) { window.switchLocale = fn } },
      channel: { async request(topic, payload) {
        if (topic === 'resources.manage') return { ok: true, result: { ok: true, source: { mode: 'auto' } } }
        if (topic === 'renderers.cache') {
          cacheActions.push(payload.action)
          if (window.fail) return { ok: false, reason: 'rejected' }
          return { ok: true, result: payload.action === 'info'
            ? { ok: true, bytes: 2048, count: 1, memoryBytes: 1024, diskHits: 1 }
            : { ok: true, bytes: 0, count: 0, memoryBytes: 0, diskHits: 0 } }
        }
        if (topic === 'renderers.watch') return payload === null ? { ok: true, result: state } : { ok: false }
        if (topic !== 'renderers.save') throw Error(topic)
        writes.push(payload)
        state.revision++
        const [type, field] = payload.key.split('.')
        state.overrides = state.overrides.filter(k => k !== payload.key)
        if (!payload.clear) state.overrides.push(payload.key)
        state.effective[type][field] = payload.clear ? user[type][field] : payload.value
        return { ok: true, result: { ok: true, snapshot: structuredClone(state) } }
      } },
      settingsContext: {
        scopeState: () => ({ scope: 'workspace', hasWorkspace: true }),
        onScopeChange() {}, onLocateTarget(fn) { window.locate = fn },
        revealTarget(target, el) { window.revealed = el.textContent },
      },
      settingsControls: {
        toolPicker: true,
        expandable(options) {
          const element = document.createElement('details')
          element.open = true
          const content = document.createElement('div')
          const summary = document.createElement('summary')
          const update = ({ status }) => { summary.textContent = status.text.en ?? status.text }
          update(options)
          element.append(summary, content)
          return { element, content, update }
        },
        resource(item) {
          const element = document.createElement('div')
          const update = value => {
            const key = value.tool ?? value.kind
            element.textContent = key
            if (value.required !== undefined) required[key] = value.required
          }
          update(item)
          return { element, update }
        },
      }, onDispose() {},
    })
  }, SDK_BRIDGE_REGISTRY_GLOBAL)
  return page
}

test('资源与迁移显示磁盘及内存占用，切换语言后可清理；失败可重试且不调用卸载', async t => {
  const page = await openSettings(t)
  const cache = page.locator('.br-cache')
  await cache.getByText(/Disk 2 KiB/).waitFor()
  assert.match(await cache.innerText(), /Disk.*2 KiB.*Memory.*1 KiB/s)
  await page.evaluate(() => { window.locale = 'zh-cn'; switchLocale(); window.fail = true })
  const clear = cache.getByRole('button', { name: '清理缓存' })
  await clear.click()
  assert.match(await cache.innerText(), /重试/)
  await page.evaluate(() => { window.fail = false })
  await clear.click()
  assert.match(await cache.innerText(), /磁盘.*0 B.*内存.*0 B/s)
  assert.equal(await clear.isDisabled(), true)
  assert.deepEqual(await page.evaluate(() => cacheActions), ['info', 'clear', 'clear'])
})

test('两条路线互斥：只有当前方案要求准备资源，缺程序定位到该行；工作区能恢复继承', async t => {
  const page = await openSettings(t)
  const system = page.getByRole('radio', { name: 'System LaTeX' })
  const summary = page.locator('summary').first()
  assert.equal(await page.getByRole('radio').count(), 2)
  assert.equal(await summary.textContent(), 'Missing TikZ runtime')
  assert.deepEqual(await page.evaluate(() => required), { package: true, xelatex: false, dvisvgm: false })
  await system.check()
  assert.deepEqual(await page.evaluate(() => writes), [{ key: 'tikz.engine', scope: 'workspace', value: 'system' }])
  assert.match(await summary.textContent(), /dvisvgm/)
  assert.deepEqual(await page.evaluate(() => required), { package: false, xelatex: true, dvisvgm: true })
  await page.evaluate(() => locate({ kind: 'def', key: 'tikz.engine' }))
  assert.equal(await page.evaluate(() => revealed), 'dvisvgm')
  await page.getByRole('button', { name: 'Inherit engine' }).click()
  assert.ok(!await system.isChecked())
  assert.deepEqual(await page.evaluate(() => required), { package: true, xelatex: false, dvisvgm: false })
})

test('窄窗可按类型选择外观、超宽行为并恢复单项继承', async t => {
  const page = await openSettings(t)
  await page.setViewportSize({ width: 320, height: 800 })
  const choice = name => page.getByRole('combobox', { name, exact: true })
  const ink = choice('TikZ · Appearance')
  const layout = choice('WaveDrom · Wide diagrams')
  assert.equal(await ink.count(), 1)
  assert.deepEqual(await ink.locator('option').allTextContents(),
    ['Inherit · Original colors', 'Follow editor', 'Light', 'Dark', 'Original colors'])
  assert.deepEqual(await layout.locator('option').allTextContents(),
    ['Inherit · Scroll horizontally', 'Scale to fit', 'Scroll horizontally'])
  await ink.selectOption('dark')
  await layout.selectOption('fit')
  await ink.selectOption('')
  assert.deepEqual(await page.evaluate(() => writes), [
    { key: 'tikz.appearance', scope: 'workspace', value: 'dark' },
    { key: 'wavedrom.width', scope: 'workspace', value: 'fit' },
    { key: 'tikz.appearance', scope: 'workspace', clear: true },
  ])
  assert.equal(await layout.inputValue(), 'fit')
  assert.equal(await choice('TikZ · Wide diagrams').inputValue(), '')
  for (const select of [layout, ink]) {
    const { x, width, height } = await select.boundingBox()
    assert.ok(x >= 0 && width > 160 && x + width < 320 && height >= 26)
  }
})
