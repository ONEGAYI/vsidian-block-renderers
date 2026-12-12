import assert from 'node:assert/strict'
import { cpSync, existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { displayPaint, inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const mobile = process.env.TIKZ_PACKAGE_DIR
assert.ok(mobile, 'Set TIKZ_PACKAGE_DIR to the folder containing 0.4.0/')
const example = readFileSync('examples/tikz/portable.md', 'utf8')
const wave = readFileSync('examples/wavedrom/timing.md', 'utf8').match(/```wavedrom[\s\S]*?```/)[0]
const { app, page, dir } = await launchInstalled({ 'cache.md': example + '\n' + wave })
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 72, scale: 'css' })
let editor, settings
const button = (frame, name) => frame.getByRole('button', { name, exact: true })
const text = (frame, name) => frame.getByText(name, { exact: true })
const cache = () => settings.locator('.br-cache')

async function open() {
  await page.keyboard.press('F8')
  settings = await webviewWith(page, 'Add-ons')
  await text(settings, 'Vsidian Block Renderers').first().click()
  await text(settings, 'Resources & migration').click()
  await cache().scrollIntoViewIfNeeded()
}

async function paint(name) {
  const tikz = await editor.locator('img[alt="TikZ"]:visible').evaluate(inspectWave)
  const wave = editor.locator('img[alt="WaveDrom"]:visible')
  const { labels } = await wave.evaluate(inspectWave)
  const timing = await wave.evaluate(displayPaint)
  assert.ok(tikz.ink > 1000 && tikz.labels.includes('采样幅度') && tikz.labels.includes('信号输出'))
  assert.deepEqual(timing.background, [31, 31, 31, 255])
  assert.ok(timing.ink > 500 && labels.includes('clk') && labels.includes('3C'))
  console.log(name, { tikz: tikz.ink, timing: timing.ink })
  await shot(name)
}

try {
  await (await app.browserWindow(page)).evaluate(win => { win.unmaximize(); win.setSize(1180, 1000) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, 'TikZ · 离线绘图')
  await button(editor, 'Go to TikZ settings').click()
  settings = await webviewWith(page, 'Renderer types')
  await text(settings, 'Resources & migration').click()
  const root = await settings.locator('.br-directory').textContent()
  const where = relative(dir, root)
  assert.ok(where && !isAbsolute(where) && !where.startsWith('..'))
  const runtime = join(root, 'tikz', '0.4.0')
  cpSync(join(mobile, '0.4.0'), runtime, { recursive: true })
  await text(settings, 'Portable · Ready').waitFor()
  await page.keyboard.press('Control+w')
  await paint('first')
  await open()
  await cache().getByText(/Disk [1-9]/).waitFor()
  console.log('Before reload:', await cache().innerText())
  await page.keyboard.press('Control+w')
  // 重载整个隔离窗口，旧扩展宿主的内存也不能参与第二轮取图。
  await page.keyboard.press('F1')
  await page.getByRole('combobox').first().fill('>Developer: Reload Window')
  await text(page, 'Developer: Reload Window').first().waitFor()
  await page.keyboard.press('Enter')
  for (let n = 0; n < 150 && !editor.isDetached(); n++) await delay(100)
  assert.ok(editor.isDetached())
  editor = await webviewWith(page, 'TikZ · 离线绘图')
  await paint('reopened')
  await open()
  await cache().getByText(/Disk hits this session: [2-9]/).waitFor()
  console.log('After reload:', await cache().innerText())
  await cache().evaluate(el => el.scrollIntoView({ block: 'center' }))
  assert.equal(await cache().evaluate(el => el.scrollWidth - el.clientWidth), 0)
  await shot('usage')
  await button(cache(), 'Clear cache').click()
  await cache().getByText('Disk 0 B · Memory 0 B').waitFor()
  assert.ok(await button(cache(), 'Clear cache').isDisabled())
  assert.ok(existsSync(join(runtime, 'main.js')) && existsSync(join(runtime, 'styles.css')))
  await text(settings, 'Portable · Ready').waitFor()
  await shot('cleared')
  await page.keyboard.press('Control+w')
  await page.keyboard.press('F6')
  await button(editor, 'Switch to live preview').waitFor()
  await paint('rebuilt')
} catch (error) {
  await shot('failure')
  for (const frame of [settings, editor]) {
    if (frame && !frame.isDetached()) console.log((await frame.locator('body').innerText()).slice(-1200))
  }
  throw error
} finally {
  await app.close()
}
