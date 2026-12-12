import assert from 'node:assert/strict'
import { cpSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { documentSource, drawings, preamble } from './inputSamples.mjs'
import { inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const packages = process.env.TIKZ_PACKAGE_DIR
assert.ok(packages, 'Set TIKZ_PACKAGE_DIR to the folder containing 0.4.0/')
const fence = source => ['```tikz', source, '```'].join('\n')
const note = ['# TikZ', fence(documentSource), ...drawings.map(({ source }) => fence(source)), 'End'].join('\n\n')
const { app, page, dir } = await launchInstalled({ 'sketches.md': note })
const watchdog = setTimeout(() => { console.error('Profile timeout'); process.exit(1) }, 120000)
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 76, scale: 'css' })
let settings, editor
try {
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, 'TikZ')
  const system = editor.getByRole('button', { name: 'Go to system LaTeX settings', exact: true })
  const images = editor.locator('img[alt="TikZ"]:visible')
  const field = name => settings.getByRole('textbox', { name, exact: true })
  const portable = 'Portable preamble'
  const native = 'System LaTeX preamble'
  async function open() {
    await system.click()
    settings = await webviewWith(page, 'Renderer types')
    await field(native).waitFor({ timeout: 3000 })
    assert.ok(await field(native).evaluate(el => el.closest('details').open))
  }
  async function save(name, value) {
    await field(name).fill(value)
    const saveButton = name === native ? 'Save system LaTeX preamble' : 'Save portable preamble'
    await settings.getByRole('button', { name: saveButton, exact: true }).click()
    await settings.getByText('Saved.', { exact: true }).last().waitFor()
    assert.equal(await field(name).inputValue(), value)
  }
  async function paint(name, expected) {
    console.log('Waiting for', name)
    await page.keyboard.press('Control+w')
    const label = editor.locator('img[alt="TikZ"][src*="' + encodeURIComponent(expected) + '"]:visible')
    await label.waitFor()
    await label.scrollIntoViewIfNeeded()
    const result = await label.evaluate(inspectWave)
    console.log(name, result)
    assert.ok(result.ink > 400 && result.labels.includes(expected))
    await shot(name)
  }
  await open()
  await settings.getByText('Full documents require system LaTeX.', { exact: true }).waitFor()
  await shot('system')
  await save(native, '\\SystemOnly')
  await settings.getByText('Resources & migration', { exact: true }).click()
  const root = await settings.locator('.br-directory').textContent()
  const where = relative(dir, root)
  assert.ok(where && !isAbsolute(where) && !where.startsWith('..'))
  cpSync(join(packages, '0.4.0'), join(root, 'tikz', '0.4.0'), { recursive: true })
  await settings.getByText('Portable · Ready', { exact: true }).waitFor()
  await paint('default', '默认线路')
  assert.equal(await images.count(), drawings.length)
  for (const [i, drawing] of drawings.entries()) {
    const result = await images.nth(i).evaluate(inspectWave)
    assert.ok(result.ink > 80)
    console.log(drawing.name, result)
    for (const label of drawing.labels ?? []) assert.ok(result.labels.join('').includes(label))
  }
  await open()
  assert.equal(await field(native).inputValue(), '\\SystemOnly')
  await settings.getByText(portable, { exact: true }).click()
  const user = '\\usepackage{amsmath}\n' + preamble('用户线路')
  await save(portable, user)
  await paint('user', '用户线路')
  await open()
  await settings.getByText('Current workspace', { exact: true }).first().click()
  await settings.getByText(portable, { exact: true }).click()
  assert.equal(await field(portable).inputValue(), user)
  await save(portable, preamble('项目线路'))
  await settings.getByRole('button', { name: 'Reset portable preamble to user default' }).waitFor()
  await field(portable).scrollIntoViewIfNeeded()
  await shot('workspace')
  await paint('project', '项目线路')
  await open()
  await settings.getByText('Current workspace', { exact: true }).first().click()
  await settings.getByText(portable, { exact: true }).click()
  const inherit = settings.getByRole('button', { name: 'Reset portable preamble to user default' })
  await inherit.click()
  await inherit.waitFor({ state: 'hidden' })
  assert.equal(await field(portable).inputValue(), user)
  await paint('inherited', '用户线路')
  await page.keyboard.press('F6')
  await editor.getByRole('button', { name: 'Switch to live preview', exact: true }).waitFor()
  await images.nth(4).waitFor()
  assert.ok((await images.nth(4).evaluate(inspectWave)).labels.includes('用户线路'))
  await shot('reading')
} catch (error) {
  console.error(error)
  await shot('failure')
  for (const frame of [editor, settings]) {
    if (frame && !frame.isDetached()) console.log((await frame.locator('body').innerText()).slice(-1500))
  }
  throw error
} finally {
  await app.close()
  clearTimeout(watchdog)
}
