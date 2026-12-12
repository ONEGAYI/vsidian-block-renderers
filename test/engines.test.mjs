import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'

async function openSettings(t, config = {}) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(2500)
  await page.setContent('<main></main>')
  await page.addScriptTag({ path: 'dist/settings.js' })
  await page.addStyleTag({ path: 'dist/settings.css' })
  await page.evaluate(async ({ key, config }) => {
    const [{ factory }] = window[key]
    const user = {
      tikz: { engine: 'portable', enabled: true, aliases: [], appearance: 'original', width: 'fit' },
      wavedrom: { enabled: true, aliases: [], appearance: 'editor', width: 'scroll' },
    }
    const state = { revision: 0, user, effective: structuredClone(user), overrides: [],
      runtime: { status: 'missing' }, tools: { xelatex: 'available', dvisvgm: config.converter ?? 'unconfigured' } }
    window.required = {}
    window.writes = []
    window.cacheActions = []
    window.locale = 'en'
    window.disposals = []
    window.managed = 0
    window.infoRequests = 0
    const started = factory({
      mountRoot: () => document.querySelector('main'),
      locale: { get: () => window.locale, onChange(fn) { window.switchLocale = fn } },
      channel: { async request(topic, payload) {
        if (topic === 'resources.manage') {
          if (payload.action === 'info') {
            infoRequests++
            const result = { ok: true, result: { ok: true, source: { mode: 'auto' }, customSupported: true } }
            if (config.slow) return new Promise(resolve => {
              window.complete = async (success = true) => {
                resolve(success ? result : { ok: false, reason: 'timeout' })
                await new Promise(done => setTimeout(done))
              }
            })
            return result
          }
          if (payload.action === 'check') return { ok: true, result: { ok: false, reason: config.checkReason ?? 'busy' } }
          throw Error(payload.action)
        }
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
        revealTarget(target, el) { window.revealed = el.textContent; window.landing = el },
      },
      settingsControls: {
        toolPicker: true,
        managePermissions: config.permissions ? () => { managed++ } : undefined,
        expandable(options) {
          const element = document.createElement('details')
          element.open = true
          const content = document.createElement('div')
          const summary = document.createElement('summary')
          const input = document.createElement('input')
          input.type = 'checkbox'
          const update = ({ status, toggle }) => {
            summary.textContent = status.text.en ?? status.text
            if (!toggle) return
            input.setAttribute('aria-label', toggle.label.en)
            input.checked = toggle.checked
            input.onchange = () => toggle.onChange(input.checked)
          }
          update(options)
          element.append(summary, content)
          if (options.toggle) content.append(input)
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
      }, onDispose(callback) { disposals.push(callback) },
    })
    if (config.slow) {
      window.ready = false
      started.then(() => { window.ready = true })
      await new Promise(resolve => setTimeout(resolve))
    } else await started
  }, { key: SDK_BRIDGE_REGISTRY_GLOBAL, config })
  return page
}

test('运行包查询未返回时仍可管理 WaveDrom 和切换系统引擎，填充不丢定位与草稿', async t => {
  const page = await openSettings(t, { slow: true })
  assert.ok(await page.evaluate(() => ready), '设置工厂不应等待资源校验')
  assert.equal(await page.evaluate(() => infoRequests), 1)
  assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 0)
  await page.evaluate(() => locate({ kind: 'group', key: 'tikz' }))
  assert.match(await page.evaluate(() => revealed), /Checking/)
  await page.getByRole('checkbox', { name: 'Enable WaveDrom' }).uncheck()
  const alias = page.getByRole('textbox', { name: 'WaveDrom · New alias' })
  await alias.fill('Clock')
  await alias.press('Enter')
  await page.getByRole('button', { name: 'Remove alias Clock' }).waitFor()
  await alias.fill('Draft')
  await page.getByRole('radio', { name: 'System LaTeX' }).check()
  assert.deepEqual(await page.evaluate(() => writes.map(item => item.key)),
    ['wavedrom.enabled', 'wavedrom.aliases', 'tikz.engine'])
  assert.equal(await page.evaluate(() => required.package), undefined)
  await page.evaluate(() => complete())
  assert.equal(await page.evaluate(() => landing.isConnected && landing.textContent), 'package')
  assert.deepEqual(await page.evaluate(() => required), { package: false, xelatex: true, dvisvgm: true })
  assert.equal(await alias.inputValue(), 'Draft')
})

test('资源查询失败仅影响资源行；重试期间释放旧页，晚回包不再挂载', async t => {
  const page = await openSettings(t, { slow: true })
  assert.ok(await page.evaluate(() => ready))
  await page.evaluate(() => complete(false))
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  assert.equal(await page.evaluate(() => infoRequests), 2)
  assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 0)
  assert.ok(await page.evaluate(async () => {
    disposals.forEach(fn => fn())
    const before = document.body.innerHTML
    await complete()
    return document.body.innerHTML === before && !('package' in required)
  }))
})

test('仅在宿主支持时展示中性权限管理入口；点击才跳转，不声称权限状态', async t => {
  const page = await openSettings(t, { permissions: true, slow: true })
  const manage = page.getByRole('button', { name: 'Manage permissions', exact: true })
  assert.equal(await manage.count(), 1)
  assert.equal(await page.evaluate(() => managed), 0)
  await manage.click()
  await page.evaluate(() => { window.locale = 'zh-cn'; switchLocale() })
  const zh = page.getByRole('button', { name: '管理权限', exact: true })
  await zh.click()
  assert.equal(await page.evaluate(() => managed), 2)
  await page.evaluate(() => disposals.forEach(fn => fn()))
  await zh.click()
  assert.equal(await page.evaluate(() => managed), 2)
})

test('缺运行依赖与未配置路径分开提示，旧宿主不提供无效权限按钮；程序更换单独提示', async t => {
  const page = await openSettings(t, { converter: 'unavailable' })
  assert.equal(await page.getByRole('button', { name: 'Manage permissions' }).count(), 0)
  await page.getByRole('radio', { name: 'System LaTeX' }).check()
  assert.equal(await page.locator('summary').first().textContent(), 'System LaTeX unavailable')
  const changed = await openSettings(t, { converter: 'changed' })
  await changed.getByRole('radio', { name: 'System LaTeX' }).check()
  assert.equal(await changed.locator('summary').first().textContent(), 'Confirm dvisvgm path again')
})

test('资源与迁移显示磁盘及内存占用，切换语言后可清理；并发忙态单独提示且不误指运行包', async t => {
  const page = await openSettings(t)
  const cache = page.locator('.br-cache')
  await cache.getByText(/Disk 2 KB/).waitFor()
  assert.match(await cache.innerText(), /Disk 2 KB · Memory 1 KB · Disk cache hits: 1/)
  await page.getByRole('button', { name: 'Check again', exact: true }).click()
  assert.match(await page.locator('.br-feedback').innerText(), /Another resource operation is already in progress/)
  await page.evaluate(() => { window.locale = 'zh-cn'; switchLocale(); window.fail = true })
  assert.match(await cache.innerText(), /磁盘 2 KB · 内存 1 KB · 磁盘缓存命中 1 次/)
  assert.doesNotMatch(await cache.innerText(), /:/)
  assert.match(await page.locator('.br-feedback').innerText(), /已有其他资源任务正在进行/)
  const clear = cache.getByRole('button', { name: '清理缓存' })
  await clear.click()
  assert.match(await cache.innerText(), /重试/)
  await page.evaluate(() => { window.fail = false })
  await clear.click()
  assert.match(await cache.innerText(), /磁盘.*0 B.*内存.*0 B/s)
  assert.equal(await clear.isDisabled(), true)
  assert.deepEqual(await page.evaluate(() => cacheActions), ['info', 'clear', 'clear'])
})

test('两条路线互斥：只有当前方案要求准备资源，缺程序定位到该行；工作区能恢复用户默认', async t => {
  const page = await openSettings(t)
  const system = page.getByRole('radio', { name: 'System LaTeX' })
  const summary = page.locator('summary').first()
  assert.equal(await page.getByRole('radio').count(), 2)
  assert.equal(await summary.textContent(), 'Missing TikZ runtime')
  assert.deepEqual(await page.evaluate(() => required), { package: true, xelatex: false, dvisvgm: false })
  await system.check()
  assert.deepEqual(await page.evaluate(() => writes), [{ key: 'tikz.engine', scope: 'workspace', value: 'system' }])
  assert.equal(await summary.textContent(), 'Configure dvisvgm path')
  assert.deepEqual(await page.evaluate(() => required), { package: false, xelatex: true, dvisvgm: true })
  await page.evaluate(() => locate({ kind: 'def', key: 'tikz.engine' }))
  assert.equal(await page.evaluate(() => revealed), 'dvisvgm')
  await page.getByRole('button', { name: 'Reset engine to user default' }).click()
  assert.ok(!await system.isChecked())
  assert.deepEqual(await page.evaluate(() => required), { package: true, xelatex: false, dvisvgm: false })
})

test('窄窗可按类型选择外观、超宽行为并恢复单项用户默认', async t => {
  const page = await openSettings(t)
  await page.setViewportSize({ width: 320, height: 800 })
  const choice = name => page.getByRole('combobox', { name, exact: true })
  const ink = choice('TikZ · Appearance')
  const layout = choice('WaveDrom · Wide diagrams')
  assert.equal(await ink.count(), 1)
  assert.deepEqual(await ink.locator('option').allTextContents(),
    ['Use user default · Original colors', 'Follow editor', 'Light', 'Dark', 'Original colors'])
  assert.deepEqual(await layout.locator('option').allTextContents(),
    ['Use user default · Scroll horizontally', 'Scale to fit', 'Scroll horizontally'])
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
