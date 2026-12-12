import assert from 'node:assert/strict'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { appearance } from './inputSamples.mjs'
import { displayPaint } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'
import { examples } from './waveExamples.mjs'

const packages = process.env.TIKZ_PACKAGE_DIR
assert.ok(packages, 'Set TIKZ_PACKAGE_DIR to the folder containing 0.4.0/')
const note = ['# Signal timeline', examples[1].fence, '```tikz\n' + appearance + '\n```', 'End'].join('\n\n')
const { app, page, dir } = await launchInstalled({ 'signals.md': note })
const watchdog = setTimeout(() => { console.error('Profile timeout'); process.exit(1) }, 120000)
const fontErrors = []
page.on('console', message => { if (/font-src/i.test(message.text())) fontErrors.push(message.text().slice(-120)) })
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 78, scale: 'css' })
const text = (view, name) => view.getByText(name, { exact: true })
const button = (view, name) => view.getByRole('button', { name, exact: true })
let settings, editor

try {
  const win = await app.browserWindow(page)
  await win.evaluate(w => { w.unmaximize(); w.setSize(1100, 920) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, 'Signal timeline')
  const wave = editor.locator('img[alt="WaveDrom"]:visible')
  const tikz = editor.locator('img[alt="TikZ"]:visible')
  const choice = name => settings.getByRole('combobox', { name, exact: true })
  async function open() {
    await page.keyboard.press('F8')
    settings = await webviewWith(page, 'Add-ons')
    await text(settings, 'Vsidian Block Renderers').first().click()
    await text(settings, 'Renderer types').waitFor()
    await text(settings, 'TikZ').first().click()
    await text(settings, 'WaveDrom').first().click()
  }
  const close = () => page.keyboard.press('Control+w')
  async function verify(name, waveDark, tikzDark, flipped = false) {
    console.log('Checking body:', name)
    const deadline = Date.now() + 20000
    let w, z
    do {
      await wave.waitFor()
      await tikz.waitFor()
      w = await wave.evaluate(displayPaint)
      z = await tikz.evaluate(displayPaint)
      if (w.background[0] === (waveDark ? 31 : 255) && z.background[0] === (tikzDark ? 31 : 255) &&
        (w.overflow > 0) !== flipped && (z.overflow > 0) === flipped) break
      await delay(100)
    } while (Date.now() < deadline)
    console.log(name, { wave: w, tikz: z })
    assert.deepEqual(w.background, waveDark ? [31, 31, 31, 255] : [255, 255, 255, 255])
    assert.deepEqual(z.background, tikzDark ? [31, 31, 31, 255] : [255, 255, 255, 255])
    for (const paint of [w, z]) {
      assert.ok(paint.ink > 300 && paint.orange > 5)
      assert.ok(Math.abs(paint.height - paint.width * paint.naturalHeight / paint.naturalWidth) < 1)
    }
    const fit = flipped ? w : z, scroll = flipped ? z : w
    assert.ok(fit.overflow === 0 && Math.abs(fit.width - fit.column) < 1 && fit.width < fit.naturalWidth)
    assert.ok(scroll.overflow > 100 && scroll.width === scroll.naturalWidth)
    await shot(name)
  }
  async function popup(img, index, name) {
    console.log('Checking popup:', name)
    const size = await img.evaluate(el => [el.naturalWidth, el.naturalHeight])
    await img.hover({ position: { x: 50, y: 14 } })
    await button(editor, 'Open in popup').click()
    await button(editor, 'Zoom in').waitFor()
    const svg = editor.locator('svg[viewBox]:visible').filter(index ?
      { has: editor.locator('image[href^="data:image/svg+xml"]') } : { hasText: 'Stop' })
    await svg.waitFor()
    const measure = () => svg.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      const vector = el.querySelector('image')?.getAttribute('href')
      const doc = vector ? new DOMParser().parseFromString(decodeURIComponent(vector.split(',')[1]), 'image/svg+xml') : el
      const labels = [...doc.querySelectorAll('text')].map(t => t.textContent)
      return {
        x, y, width, height, full: [el.viewBox.baseVal.width, el.viewBox.baseVal.height], labels,
        inside: x >= 0 && y >= 0 && x + width <= innerWidth && y + height <= innerHeight,
        marks: [...doc.querySelectorAll('use,path')].filter(n => !n.closest('defs')).length,
      }
    })
    const fit = await measure()
    console.log(name, fit)
    assert.ok(fit.inside && fit.width > 200 && fit.height > 10 && fit.marks > 4)
    assert.deepEqual(fit.full, size)
    if (!index) assert.ok(fit.labels.includes('Start') && fit.labels.includes('Stop'))
    await shot(name)
    for (let i = 0; i < 6; i++) await button(editor, 'Zoom in').click()
    assert.ok((await measure()).width > fit.width)
    await shot(name + '-zoom')
    if (index) {
      assert.ok(fit.labels.includes('采样'))
      assert.deepEqual(fontErrors, [])
    }
    await button(editor, 'Reset zoom').click()
    assert.ok(Math.abs((await measure()).width - fit.width) < 1)
    await button(editor, 'Refresh').click()
    await svg.waitFor()
    assert.deepEqual((await measure()).full, fit.full)
    await page.keyboard.press('Escape')
    await button(editor, 'Zoom in').waitFor({ state: 'hidden' })
  }

  await open()
  await text(settings, 'Resources & migration').click()
  const root = await settings.locator('.br-directory').textContent()
  const where = relative(dir, root)
  assert.ok(where && !isAbsolute(where) && !where.startsWith('..'))
  cpSync(join(packages, '0.4.0'), join(root, 'tikz', '0.4.0'), { recursive: true })
  await text(settings, 'Portable · Ready').waitFor()
  for (const [label, initial] of [
    ['TikZ · Appearance', 'original'], ['TikZ · Wide diagrams', 'fit'],
    ['WaveDrom · Appearance', 'editor'], ['WaveDrom · Wide diagrams', 'scroll'],
  ]) assert.equal(await choice(label).inputValue(), initial)
  await choice('WaveDrom · Appearance').evaluate(el => el.scrollIntoView({ block: 'center' }))
  await shot('settings-en')
  await close()
  await verify('dark-original', true, false)
  await wave.hover({ position: { x: 120, y: 60 } })
  await page.mouse.wheel(3000, 0)
  await wave.evaluate(async img => {
    const view = img.parentElement
    const end = performance.now() + 3000
    while (view.scrollLeft + view.clientWidth < view.scrollWidth - 1) {
      if (performance.now() > end) throw Error('Could not scroll to Stop')
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
  })
  await shot('stop')
  await popup(wave, 0, 'full-wave')
  await popup(tikz, 1, 'full-tikz')
  await open()
  await choice('TikZ · Appearance').selectOption('editor')
  await close()
  await verify('dark-editor', true, true)
  const profile = join(dir, 'profile', 'User', 'settings.json')
  writeFileSync(profile, JSON.stringify({
    ...JSON.parse(readFileSync(profile, 'utf8')), 'workbench.colorTheme': 'Default Light Modern',
  }))
  await verify('light-editor', false, false)
  await page.keyboard.press('F6')
  await button(editor, 'Switch to live preview').waitFor()
  await verify('reading', false, false)
  await open()
  await text(settings, 'Current workspace').first().click()
  await choice('TikZ · Wide diagrams').selectOption('scroll')
  await choice('WaveDrom · Wide diagrams').selectOption('fit')
  await choice('WaveDrom · Appearance').selectOption('dark')
  await close()
  await verify('custom', true, false, true)
  await open()
  await text(settings, 'General').first().click()
  await settings.locator('select').filter({ hasText: '简体中文' }).selectOption('zh-cn')
  await text(settings, '常规').first().waitFor()
  await text(settings, 'Vsidian Block Renderers').first().click()
  await text(settings, '渲染类型').waitFor()
  await text(settings, '当前工作区').first().click()
  if (!await choice('WaveDrom · 外观').isVisible()) await text(settings, 'WaveDrom').first().click()
  await win.evaluate(w => w.setSize(760, 840))
  const model = choice('WaveDrom · 外观')
  await model.evaluate(el => el.scrollIntoView({ block: 'center' }))
  assert.equal(await model.inputValue(), 'dark')
  assert.equal(await choice('WaveDrom · 超宽图形').inputValue(), 'fit')
  assert.equal(await settings.locator('.br-types').evaluate(el => el.scrollWidth - el.clientWidth), 0)
  await shot('settings-zh')
} catch (error) {
  console.error(error)
  await shot('failure')
  for (const view of [settings, editor]) {
    if (view && !view.isDetached()) {
      console.log('View:', (await view.locator('body').innerText()).slice(-1300))
      console.log('Buttons:', await view.getByRole('button').evaluateAll(els => els.map(el => el.getAttribute('aria-label'))))
    }
  }
  throw error
} finally {
  await app.close()
  clearTimeout(watchdog)
}
