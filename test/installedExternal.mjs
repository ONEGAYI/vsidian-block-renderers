import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const bin = process.env.TEXLIVE_BIN
assert(bin, 'Set TEXLIVE_BIN to a trusted TeX Live 2025 binary folder')
const singleFile = process.argv.includes('--single')
const mixed = process.argv.includes('--mixed')
const sample = readFileSync('examples/tikz/external-data.md', 'utf8')
const block = sample.match(/^```tikz[\s\S]*?^```/m)[0]
const points = readFileSync('examples/tikz/points.csv', 'utf8')
const label = readFileSync('examples/data/label.tex', 'utf8')
const key = readFileSync('examples/data/key.png')
const tools = ['xelatex', 'dvisvgm']
const file = name => join(bin, name + (process.platform === 'win32' ? '.exe' : ''))
const normalized = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)

function notes(root) {
  if (mixed) {
    mkdirSync(join(root, 'data'))
    const names = ['mixed.md', 'trace.tex', 'data/channel-b.md', 'data/trace.tex']
    return Object.fromEntries(names.map(name => [name, readFileSync(join('examples', name))]))
  }
  if (singleFile) {
    const data = join(root, '../data')
    mkdirSync(data)
    const document = block.replace('\\end{document}', '\\end{document}\n\\input{../unused.tex}')
    const fragment = label.replace('../data/key.png', join(data, 'key.png').replaceAll('\\', '/'))
    return {
      'external-data.md': '# External\n\n' + document,
      'points.csv': points, '../data/key.png': key,
      '../data/label.tex': fragment + '\n\\endinput\n\\includegraphics{../ignored.png}',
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

async function changeFiles(images, a, b) {
  const table = id => join(dir, 'notes', id, 'points.csv')
  const change = (id, end) => writeFileSync(table(id), points.replace('4,1', end + ',1'))
  const widths = expected => editor.waitForFunction(values => {
    const visible = [...document.querySelectorAll('img[alt="TikZ"]')].filter(img => img.offsetWidth)
    return visible.length === values.length && visible.every((img, i) => img.complete && img.naturalWidth === values[i])
  }, expected, { timeout: 45000 })

  // 阅读切回实时预览后两份来源分别重挂。先确保 B 也已读完原表并出图，
  // 否则覆盖文件会与首次快照核验竞争，测到的是读写冲突而非依赖更新。
  await widths([a, b])
  const first = await images.first().evaluateHandle(el => el)
  change('B', 4)
  await widths([a, a])
  await paint(images.nth(1), 'B: 8 → 4')
  assert.ok(await first.evaluate(el => el.isConnected), 'A must not be remounted when only B changes')
  await shot('updated-b')
  renameSync(table('B'), table('B') + '.bak')
  await text(editor, 'TikZ file not found.').first().waitFor()
  assert.equal(await images.count(), 1)
  await shot('deleted')
  renameSync(table('B') + '.bak', table('B'))
  await widths([a, a])
  assert.ok(await first.evaluate(el => el.isConnected))

  // 先进入 A 的源码态，同时改两张图。B 已更新时 A 仍须是源码，退出后才显示新图。
  await images.first().hover()
  await button(editor, 'Edit source').first().click()
  await editor.getByText('```tikz', { exact: true }).first().waitFor()
  change('A', 8)
  change('B', 8)
  await widths([b])
  assert.ok(await editor.getByText('```tikz', { exact: true }).first().isVisible())
  await paint(images.first(), 'A editing, B restored')
  await shot('editing')
  await page.keyboard.press('Control+Home')
  await widths([b, b])
  await paint(images.first(), 'A after editing')
  await shot('returned')
}

async function mixedPage(images) {
  const allow = button(editor, 'Allow execution')
  await allow.nth(2).waitFor()
  await approveProgram('mixed.md')
  await images.nth(1).waitFor({ timeout: 45000 })
  assert.equal(await allow.count(), 1)
  await shot('pending-B')
  await approveProgram('data/channel-b.md')
  await images.nth(2).waitFor({ timeout: 45000 })
  // 两篇的围栏完全相同。以实际像素核对主文橙柱上升、引用蓝柱下降。
  for (const [index, rgb] of [[1, [232, 104, 25]], [2, [27, 116, 207]]]) {
    const [a, b] = await images.nth(index).evaluate(async (img, rgb) => {
      await img.decode()
      const canvas = document.createElement('canvas')
      const width = canvas.width = img.naturalWidth
      const height = canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const data = ctx.getImageData(0, 0, width, height).data
      const halves = [0, 0]
      for (let i = 0; i < data.length; i += 4) {
        if (rgb.every((value, c) => Math.abs(data[i + c] - value) < 3)) {
          halves[i / 4 % width < width / 2 ? 0 : 1]++
        }
      }
      return halves
    }, rgb)
    console.log(index === 1 ? 'A (orange)' : 'B (blue)', a, b)
    assert.ok(Math.min(a, b) > 100 && (index === 1 ? b > a : a > b))
  }
  await shot('mixed')
}

try {
  await (await app.browserWindow(page)).evaluate(win => { win.unmaximize(); win.setSize(1300, 1320) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, mixed ? '一次触发，两路采样' : 'External')
  const images = editor.locator('img[alt="TikZ"]:visible')
  await button(editor, mixed ? 'Go to TikZ settings' : 'Go to system LaTeX settings').first().click()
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
  if (mixed) {
    await mixedPage(images)
  } else if (singleFile) {
    await button(editor, 'Allow reading').waitFor()
    assert.equal(await images.count(), 0)
    await shot('pending')
    await approveRead('label.tex', 'Cancel')
    await text(editor, 'File access for TikZ was not approved:').waitFor()
    assert((await editor.locator('body').innerText()).includes('\\input{../data/label.tex}'))
    await approveRead('label.tex', 'Always allow this file')
    await approveRead('key.png', 'Allow once')
    assert.equal(await images.count(), 0)
    await approveProgram('external-data.md')
    await paint(images.first(), 'single file')
    await shot('authorized')
    await page.keyboard.press('F8')
    settings = await webviewWith(page, 'Add-ons')
    await text(settings, 'Vsidian Block Renderers').first().click()
    await button(settings, 'Manage permissions').waitFor()
    await shot('addon-permissions')
    await button(settings, 'Manage permissions').click()
    await text(settings, 'Read file').waitFor()
    const records = text(settings, 'Used by: addon:ONEGAYI.vsidian-block-renderers')
    assert.equal(await records.count(), 3)
    const grants = (await settings.locator('body').innerText()).toLowerCase()
    assert.ok(grants.includes(source('external-data.md').toLowerCase()))
    assert.ok(grants.includes(join(dir, 'data', 'label.tex').toLowerCase()))
    assert.equal(await button(settings, 'Revoke').count(), 3, 'only two programs and label.tex are persistent')
    await shot('permissions')
    await button(settings, 'Revoke').first().click()
    await text(settings, 'No external files or folders have been approved.').waitFor()
    assert.equal(await records.count(), 2, '撤销文件读取不撤销程序执行')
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
    if (process.argv.includes('--changes')) {
      await page.keyboard.press('F7')
      await button(editor, 'Switch to reading view').first().waitFor()
      await changeFiles(images, a, b)
    }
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
