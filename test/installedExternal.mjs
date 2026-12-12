import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const bin = process.env.TEXLIVE_BIN
assert(bin, 'Set TEXLIVE_BIN to a trusted TeX Live 2025 binary folder')
const singleFile = process.argv.includes('--single')
const sample = readFileSync('examples/tikz/external-data.md', 'utf8')
const block = sample.match(/^```tikz[\s\S]*?^```/m)[0]
const points = readFileSync('examples/tikz/points.csv', 'utf8')
const label = readFileSync('examples/data/label.tex', 'utf8')
const key = readFileSync('examples/data/key.png')
const tools = ['xelatex', 'dvisvgm']
const file = name => join(bin, name + (process.platform === 'win32' ? '.exe' : ''))
const normalized = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)

function notes(root) {
  if (singleFile) {
    const data = join(root, '../data')
    mkdirSync(data)
    return {
      'external-data.md': '# External\n\n' + block,
      'points.csv': points, '../data/key.png': key,
      '../data/label.tex': label.replace('../data/key.png', join(data, 'key.png').replaceAll('\\', '/')),
    }
  }
  for (const folder of ['A', 'B', 'data']) mkdirSync(join(root, folder))
  return {
    'A/main.md': '# External\n\n' + block + '\n\n![[../B/ref.md]]\n\nEnd',
    'B/ref.md': '### Reference\n\n' + block,
    'A/points.csv': points, 'B/points.csv': points.replace('4,1', '8,1'),
    'data/label.tex': label, 'data/key.png': key,
  }
}

const { app, page, dir } = await launchInstalled(notes, { customDialogs: true, singleFile })
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 72, scale: 'css' })
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const text = (parent, name) => parent.getByText(name, { exact: true })
const source = name => normalized(join(dir, 'notes', name))
let editor, settings

async function approveProgram(note) {
  await button(editor, 'Allow execution').first().click()
  for (const tool of tools) {
    await page.getByText(new RegExp('to run ' + tool + '\\?', 'i')).waitFor()
    const body = await page.locator('body').innerText()
    assert.equal(normalized(body.match(/Source note: ([^\r\n]+)/)[1]), source(note))
    assert.equal(normalized(body.match(/Configured path: ([^\r\n]+)/)[1]), normalized(file(tool)))
    assert.equal(normalized(body.match(/Actual program: ([^\r\n]+)/)[1]), normalized(realpathSync(file(tool))))
    assert.equal(await button(page, 'Workspace folder').count(), singleFile ? 0 : 1)
    console.log('Program:', note, tool)
    await button(page, 'This note only').click()
  }
}

async function approveRead(name, choice) {
  await button(editor, 'Allow reading').click()
  await page.getByText(/to read an external file for this note\?/).waitFor()
  const body = await page.locator('body').innerText()
  assert.equal(normalized(body.match(/This note only: ([^\r\n]+)/)[1]), source('external-data.md'))
  assert.equal(normalized(body.match(/File: ([^\r\n]+)/)[1]), normalized(join(dir, 'data', name)))
  console.log('Read:', name, choice)
  await shot('read-' + name)
  await button(page, choice).click()
}

async function paint(image, name) {
  await image.waitFor({ timeout: 45000 })
  const { ink } = await image.evaluate(inspectWave)
  const details = await image.evaluate(el => {
    const raw = decodeURIComponent(el.src.split(',')[1])
    const doc = new DOMParser().parseFromString(raw, 'image/svg+xml')
    return {
      width: el.naturalWidth, height: el.naturalHeight,
      png: doc.querySelectorAll('image').length, teal: doc.querySelectorAll('[stroke="#008080"]').length,
      privatePath: /VsdRender|VsidianRun|vsidian-run-|file:\/\/|\b[A-Z]:[\\/]/i.test(raw),
    }
  })
  console.log(name, { ink, ...details })
  assert(ink > 500 && details.png === 1 && details.teal > 0 && !details.privatePath)
  return details.width
}

try {
  await (await app.browserWindow(page)).evaluate(win => { win.unmaximize(); win.setSize(1300, 1320) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, 'External')
  const images = editor.locator('img[alt="TikZ"]:visible')
  await button(editor, 'Go to system LaTeX settings').first().click()
  settings = await webviewWith(page, 'Renderer types')
  await settings.getByRole('radio', { name: 'System LaTeX', exact: true }).check()
  for (const [i, tool] of tools.entries()) {
    await button(settings, 'Configure').nth(i).click()
    await settings.getByRole('textbox', { name: new RegExp('Full path to ' + tool, 'i') }).fill(file(tool))
    await button(settings, 'Save').click()
    await text(settings, 'Path verified').nth(i).waitFor()
  }
  await text(settings, 'System LaTeX · Paths verified').waitFor()
  await page.keyboard.press('Control+w')
  if (singleFile) {
    await button(editor, 'Allow reading').waitFor()
    assert.equal(await images.count(), 0)
    await shot('pending')
    await approveRead('label.tex', 'Cancel')
    await text(editor, 'File access was not approved.').waitFor()
    assert((await editor.locator('body').innerText()).includes('\\input{../data/label.tex}'))
    await approveRead('label.tex', 'Always allow this file')
    await approveRead('key.png', 'Allow once')
    assert.equal(await images.count(), 0)
    await approveProgram('external-data.md')
    await paint(images.first(), 'single file')
    await shot('authorized')
    await page.keyboard.press('F8')
    settings = await webviewWith(page, 'Permissions')
    await text(settings, 'Permissions').first().click()
    await text(settings, 'Read file').waitFor()
    assert.equal(await button(settings, 'Revoke').count(), 3, 'only two programs and label.tex are persistent')
    await shot('permissions')
    await button(settings, 'Revoke').first().click()
    await text(settings, 'No external files or folders have been approved.').waitFor()
    await page.keyboard.press('Control+w')
    await button(editor, 'Allow reading').waitFor()
    assert.equal(await images.count(), 0)
    await text(editor, '../data/label.tex').waitFor()
    await shot('revoked')
    console.log('Revoked: source restored')
  } else {
    const allow = button(editor, 'Allow execution')
    await allow.nth(1).waitFor()
    assert.equal(await images.count(), 0)
    await approveProgram('A/main.md')
    const a = await paint(images.first(), 'main A')
    assert.equal(await allow.count(), 1)
    await shot('pending-B')
    await approveProgram('B/ref.md')
    const b = await paint(images.nth(1), 'embedded B')
    assert(b > a + 100)
    await shot('embedded')
    await page.keyboard.press('F6')
    await button(editor, 'Switch to live preview').waitFor()
    assert.equal(await paint(images.first(), 'reading A'), a)
    assert.equal(await paint(images.nth(1), 'reading B'), b)
    await shot('reading')
  }
} catch (error) {
  console.error(error)
  await shot('failure')
  console.log('Main:', (await page.locator('body').innerText()).slice(-1300))
  for (const view of [settings, editor]) {
    if (view && !view.isDetached()) console.log('View:', (await view.locator('body').innerText()).slice(-2000))
  }
  throw error
} finally {
  await app.close()
}
