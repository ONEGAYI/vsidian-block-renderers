import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'

test('两条路线互斥：只有当前方案要求准备资源，缺程序定位到该行；工作区能恢复继承', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(2500)
  await page.setContent('<main></main>')
  await page.addScriptTag({ path: 'dist/settings.js' })
  await page.addStyleTag({ path: 'dist/settings.css' })
  await page.evaluate(async key => {
    const [{ factory }] = window[key]
    const user = { tikz: { engine: 'portable', enabled: true, aliases: [] }, wavedrom: { enabled: true, aliases: [] } }
    const state = { revision: 0, user, effective: structuredClone(user), overrides: [],
      runtime: { status: 'missing' }, tools: { xelatex: 'available', dvisvgm: 'unconfigured' } }
    window.required = {}
    window.writes = []
    await factory({
      mountRoot: () => document.querySelector('main'),
      channel: { async request(topic, payload) {
        if (topic === 'resources.manage') return { ok: true, result: { ok: true, source: { mode: 'auto' } } }
        if (topic === 'renderers.watch') return payload === null ? { ok: true, result: state } : { ok: false }
        if (topic !== 'renderers.save') throw Error(topic)
        writes.push(payload)
        state.revision++
        state.overrides = payload.clear ? [] : [payload.key]
        state.effective.tikz.engine = payload.clear ? 'portable' : payload.value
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
