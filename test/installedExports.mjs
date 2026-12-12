// 两份 VSIX 和实际导出命令；不接管保存对话框、剪贴板或渲染回调。
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launchInstalled, webviewWith } from './vscode.mjs'
import { examples, invalid } from './waveExamples.mjs'
import { appearance } from './inputSamples.mjs'

const mode = process.argv[2]
assert.ok(['images', 'images-system', 'markdown', 'system'].includes(mode))
assert.equal(process.platform, 'win32', '需要经核验的独立 Windows 窗口站')
const singleImage = mode.startsWith('images')
const fence = (id, code) => ['```' + id, code, '```'].join('\n')
const wave = examples[5].code.replaceAll('\r', '')
const figure = appearance.replaceAll('\r', '')
const mermaid = 'graph LR; GateA-->GateB'
const custom = "{signal:[{name:'PORT7',wave:'P.....'}]}"
const external = '\\input{../orange.tex}'
const blocks = [
  fence('WaVeJsOn', wave), fence('TikzJax', mode === 'system' ? external : figure), fence('mermaid', mermaid),
]
if (mode === 'markdown') blocks.push(fence('ClOcK', custom), invalid.fence.replaceAll('\r', ''), examples[2].fence.replaceAll('\r', ''))
const note = ['# Signals', ...blocks, 'End'].join('\n\n')
const options = { customDialogs: true, keybindings: [
  { key: 'f9', command: 'onegayi.vsidian.markdownExport.workspace' },
  { key: 'f10', command: 'onegayi.vsidian.markdownExport.currentDocument' },
] }
const { app, page, dir } = await launchInstalled(workspace => {
  if (mode === 'system') writeFileSync(join(workspace, '..', 'orange.tex'), '\\fill[orange] (0,0) rectangle (3,1);')
  return { 'signals.md': note }
}, options)
const watchdog = setTimeout(() => { console.error('Profile timeout'); process.exit(1) }, 180000)
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), quality: 74, scale: 'css' })
const text = (view, name) => view.getByText(name, { exact: true })
const button = (view, name) => view.getByRole('button', { name, exact: true })
const picker = page.locator('.quick-input-widget:visible')
const field = picker.locator('input[type=text]')
const press = key => page.keyboard.press(key)
const noteTab = page.getByRole('tab').filter({ hasText: 'signals.md' })
let editor, settings

async function waitFor(path) {
  const deadline = Date.now() + 30000
  while (!existsSync(path) && Date.now() < deadline) await delay(100)
  assert.ok(existsSync(path), path)
  return readFileSync(path)
}

async function openSettings() {
  await press('F8')
  settings = await webviewWith(page, 'Add-ons')
  await text(settings, 'Vsidian Block Renderers').first().click()
  await text(settings, 'Renderer types').waitFor()
}

async function portable() {
  const packages = process.env.TIKZ_PACKAGE_DIR
  assert.ok(packages, 'Set TIKZ_PACKAGE_DIR')
  await text(settings, 'Resources & migration').click()
  const root = await settings.locator('.br-directory').textContent()
  const where = relative(dir, root)
  assert.ok(where && !isAbsolute(where) && !where.startsWith('..'))
  cpSync(join(packages, '0.4.0'), join(root, 'tikz', '0.4.0'), { recursive: true })
  await text(settings, 'Portable · Ready').waitFor()
}

async function decode(path, bytes) {
  const svg = path.endsWith('.svg')
  if (svg) assert.match(bytes.toString(), /<svg[\s>]/)
  else assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  const image = await editor.evaluate(async url => {
    const img = new Image()
    img.src = url
    await img.decode()
    const { width, height } = img
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, width, height).data
    let ink = 0, orange = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 60 && (pixels[3] < 60 ||
        Math.abs(pixels[i] + pixels[i + 1] + pixels[i + 2] - pixels[0] - pixels[1] - pixels[2]) > 200)) ink++
      if (Math.abs(pixels[i] - 230) + Math.abs(pixels[i + 1] - 102) + Math.abs(pixels[i + 2] - 25) < 5) orange++
    }
    return { width, height, ink, orange, background: [...pixels.slice(0, 4)] }
  }, 'data:image/' + (svg ? 'svg+xml' : 'png') + ';base64,' + bytes.toString('base64'))
  console.log(relative(dir, path), image)
  assert.ok(image.ink > 100, '需要可见笔画：' + path)
  return image
}

// 只在 launchInstalled 核验过的非交互站中实际按 Ctrl+V，收集粘贴事件的纯文本或 PNG。
async function paste(image) {
  assert.ok(process.env.VSIDIAN_INSTALLED_STATION && !/^winsta0$/i.test(process.env.VSIDIAN_INSTALLED_STATION))
  await editor.evaluate(() => {
    const sink = document.createElement('div')
    sink.contentEditable = 'true'
    document.body.append(sink)
    sink.focus()
    window.received = new Promise(resolve => {
      const timeout = setTimeout(() => { sink.remove(); resolve(null) }, 4000)
      sink.addEventListener('paste', event => {
        event.preventDefault()
        clearTimeout(timeout)
        sink.remove()
        const data = event.clipboardData
        const file = data.files[0]
        if (file?.type !== 'image/png') return resolve({ text: data.getData('text/plain') })
        const reader = new FileReader()
        reader.onload = () => resolve({ data: reader.result })
        reader.readAsDataURL(file)
      })
    })
  })
  await press('Control+v')
  const result = await editor.evaluate(() => window.received)
  if (!image) return result?.text?.replaceAll('\r', '')
  assert.ok(result?.data?.startsWith('data:image/png;base64,'), 'Ctrl+V 应得到 PNG')
  return Buffer.from(result.data.split(',')[1], 'base64')
}

async function images() {
  const items = [
    ['WaveDrom', wave, /CARRY/, editor.locator('img[alt="WaveDrom"]:visible')],
    ['TikZ', figure, mode === 'images' ? /data:image\/svg\+xml/ : /#e66619/i, editor.locator('img[alt="TikZ"]:visible')],
    ['Mermaid', mermaid, /GateB/, editor.locator('svg:visible').filter({ hasText: 'GateB' })],
  ]
  for (const [name, code, marker, graphic] of items) {
    if (mode === 'images-system' && name !== 'TikZ') continue
    console.log('Image actions:', name)
    const original = name !== 'Mermaid' && await graphic.evaluate(async img => {
      await img.decode()
      return [img.naturalWidth, img.naturalHeight]
    })
    async function action(label) {
      await graphic.click({ button: 'right' })
      await text(editor, label).click()
    }
    await action('Copy source')
    assert.equal(await paste(false), code)
    await action('Copy SVG source')
    await text(editor, 'SVG source copied').waitFor()
    const svg = await paste(false)
    assert.match(svg, marker)
    writeFileSync(join(dir, name + '-copied.svg'), svg)
    await action('Copy image')
    await text(editor, 'Image copied').waitFor()
    const bytes = await paste(true)
    const path = join(dir, name + '-pasted.png')
    writeFileSync(path, bytes)
    const pasted = await decode(path, bytes)
    if (original) assert.deepEqual([pasted.width, pasted.height], original.map(n => 2 * n))
    if (name === 'TikZ') {
      assert.ok(pasted.orange > 300)
      assert.equal(pasted.background[3], 255)
      if (mode === 'images-system') assert.deepEqual(original, [1214, 107])
    }
    await action('Open in popup')
    await button(editor, 'Zoom in').waitFor()
    await shot(name + '-popup')
    for (const format of ['svg', 'png']) {
      const dest = join(dir, name + '.' + format)
      await button(editor, 'Export as ' + format.toUpperCase()).click()
      await field.fill(dest)
      await text(picker, 'profile').waitFor()
      assert.equal(await field.inputValue(), dest)
      await text(picker, 'OK').click()
      await picker.waitFor({ state: 'hidden', timeout: 5000 })
      const file = await waitFor(dest)
      const saved = await decode(dest, file)
      if (format === 'svg') {
        assert.match(file.toString(), marker)
        assert.equal(file.toString(), svg)
        assert.equal(saved.width * 2, pasted.width)
        assert.equal(saved.height * 2, pasted.height)
      } else assert.deepEqual(saved, pasted)
    }
    await button(editor, 'Close').click()
    await button(editor, 'Zoom in').waitFor({ state: 'hidden' })
  }
}

async function workspace(name, choose) {
  const dest = join(dir, name)
  mkdirSync(dest)
  await press('F9')
  await field.fill(dest + sep)
  await text(picker, '..').first().waitFor()
  assert.equal(await field.inputValue(), dest + sep)
  await press('Enter')
  if (choose) await choose()
  const bytes = await waitFor(join(dest, 'signals.md'))
  const source = bytes.toString().replaceAll('\r', '')
  const links = [...source.matchAll(/!\[.*?\]\((assets\/[^)]+)\)/g)].map(match => match[1])
  const result = []
  for (const path of links) {
    const file = resolve(dest, decodeURIComponent(path))
    assert.ok(file.startsWith(dest + sep))
    const bytes = readFileSync(file)
    result.push({ path, body: bytes.toString(), paint: await decode(file, bytes) })
  }
  console.log(name, 'source:', source)
  return { source, result }
}

async function programPaths() {
  const bin = process.env.TEXLIVE_BIN
  assert.ok(bin, 'Set TEXLIVE_BIN')
  await text(settings, 'TikZ').first().click()
  await settings.getByRole('radio', { name: 'System LaTeX', exact: true }).check()
  const group = settings.locator('.br-engine').last()
  for (const [i, tool] of ['xelatex', 'dvisvgm'].entries()) {
    const path = resolve(bin, tool + '.exe')
    await button(group, 'Configure').nth(i).click()
    await settings.getByRole('textbox', { name: new RegExp('Full path to ' + tool, 'i') }).fill(path)
    await button(settings, 'Save').click()
    await text(group, 'Path verified').nth(i).waitFor()
  }
  await text(settings, 'System LaTeX · Paths verified').waitFor()
}

// 单图操作独立取图，不把正文的一次性执行授权带入弹窗。
async function allowForTestNote() {
  await button(editor, 'Allow execution').click()
  for (const tool of ['xelatex', 'dvisvgm']) {
    await page.getByText(new RegExp('to run ' + tool + '\\?', 'i')).waitFor()
    const value = await page.locator('body').innerText()
    const path = resolve(process.env.TEXLIVE_BIN, tool + '.exe')
    const shown = pattern => resolve(value.match(pattern)[1]).toLowerCase()
    assert.equal(shown(/Source note: ([^\r\n]+)/), join(dir, 'notes', 'signals.md').toLowerCase())
    assert.equal(shown(/Configured path: ([^\r\n]+)/), path.toLowerCase())
    assert.equal(shown(/Actual program: ([^\r\n]+)/), realpathSync(path).toLowerCase())
    await button(page, 'This note only').click()
  }
}

async function system() {
  const confirm = async allow => {
    const rows = picker.locator('.monaco-list-row')
    const choices = rows.locator('input[type=checkbox]')
    await choices.nth(2).waitFor()
    const info = await rows.allTextContents()
    console.log(info)
    assert.equal(info.length, 3)
    const note = join(dir, 'notes', 'signals.md').toLowerCase()
    assert.ok(info.every(item => item.toLowerCase().includes(note) && /addon:ONEGAYI\.vsidian-block-renderers/i.test(item)))
    const externalFile = join(dir, 'orange.tex').toLowerCase()
    assert.ok(info.some(item => item.toLowerCase().includes(externalFile)))
    for (const tool of ['xelatex', 'dvisvgm']) {
      const path = resolve(process.env.TEXLIVE_BIN, tool + '.exe')
      assert.ok(info.some(item => item.toLowerCase().includes(path.toLowerCase())))
    }
    assert.equal(await rows.locator('input:checked').count(), 0)
    if (allow) for (const choice of await choices.all()) await choice.check()
    await shot(allow ? 'allow' : 'deny')
    await press('Enter')
  }
  const skipped = await workspace('denied', () => confirm(false))
  assert.equal(skipped.result.length, 1)
  assert.match(skipped.result[0].body, /CARRY/)
  assert.ok(skipped.source.includes(blocks[1]))
  const allowed = await workspace('allowed', () => confirm(true))
  assert.equal(allowed.result.length, 2)
  assert.ok(!allowed.source.includes(external))
  assert.match(allowed.result[1].body, /#ff8000|#ff7f00/i)
  assert.doesNotMatch(allowed.result[1].body, /<script|VsidianRun|VsdRender|file:/i)
}

async function markdown() {
  const first = await workspace('svg')
  assert.equal(first.result.length, 3)
  assert.ok(first.source.includes(mermaid) && first.source.includes(custom) && first.source.includes(blocks[4]))
  assert.match(first.result[0].body, /CARRY/)
  assert.equal(first.result[0].paint.background[0], 255)
  assert.match(first.result[1].body, /data:font\/woff2/)
  assert.ok(first.result[1].paint.orange > 150)
  for (const label of examples[2].labels) assert.ok(first.result[2].body.includes('>' + label + '<'), label)
  await shot('svg')
  await openSettings()
  await text(settings, 'Current workspace').first().click()
  const waveGroup = () => settings.locator('details').filter({ has: text(settings, 'WaveDrom') })
  await text(waveGroup(), 'WaveDrom').click()
  const alias = waveGroup().getByRole('textbox')
  await alias.fill('Clock')
  await alias.press('Enter')
  await button(waveGroup(), 'Remove alias Clock').waitFor()
  const options = async () => {
    await text(settings, 'Export').first().click()
    await text(settings, 'Diagram format').waitFor()
  }
  await options()
  const option = label => settings.getByLabel(label, { exact: true })
  await option('Diagram format').selectOption('png')
  await option('Diagram theme').selectOption('dark')
  await option('Render Mermaid').check()
  await shot('settings')
  await noteTab.click()
  const png = await workspace('png')
  assert.equal(png.result.length, 5)
  assert.ok(png.source.includes(blocks[4]))
  assert.deepEqual(png.result.map(item => item.path.slice(-4)), ['.svg', '.svg', '.png', '.svg', '.svg'])
  assert.match(png.result[3].body, /PORT7/)
  assert.equal(png.result[3].paint.background[0], 31)
  assert.equal(png.result[1].paint.background[0], 255)

  await openSettings()
  await text(settings, 'Current workspace').first().click()
  await waveGroup().getByLabel('Enable WaveDrom', { exact: true }).click()
  await text(waveGroup(), 'Off').waitFor()
  await noteTab.click()
  const off = await workspace('wave-off')
  assert.deepEqual(off.result.map(item => item.path.slice(-4)), ['.svg', '.png'])
  assert.ok(off.source.includes(custom) && off.source.includes(wave))
  await openSettings()
  await text(settings, 'Current workspace').first().click()
  await text(waveGroup(), 'WaveDrom').click()
  await button(waveGroup(), 'Reset switch to user default').click()
  await button(waveGroup(), 'Reset switch to user default').waitFor({ state: 'hidden' })
  await button(waveGroup(), 'Remove alias Clock').press('Enter')
  await button(waveGroup(), 'Remove alias Clock').waitFor({ state: 'hidden' })
  await noteTab.click()
  const removed = await workspace('alias-off')
  assert.ok(removed.source.includes(custom) && !removed.source.includes(wave))
  assert.equal(removed.result.length, 4)
  await openSettings()
  await options()
  await option('Convert embedded drawings and add-on diagram blocks').uncheck()
  await noteTab.click()
  const disabled = await workspace('off')
  assert.deepEqual(disabled.result.map(item => item.path.slice(-4)), ['.png'])
  assert.ok(disabled.source.includes(wave) && disabled.source.includes(figure))
  await openSettings()
  await options()
  await option('Convert embedded drawings and add-on diagram blocks').check()
  await noteTab.click()
  await press('F10')
  await field.waitFor()
  const dest = join(dir, 'notes', 'signals.export.md')
  assert.equal((await field.inputValue()).toLowerCase(), dest.toLowerCase())
  await text(picker, 'OK').click()
  const single = (await waitFor(dest)).toString().replaceAll('\r', '')
  assert.ok(!single.includes('!['))
  for (const block of blocks) assert.ok(single.includes(block.slice(3, -3)), block)
  console.log('Single note preserved', blocks.length, 'blocks')
}

try {
  const win = await app.browserWindow(page)
  await win.evaluate((w, height) => { w.unmaximize(); w.setSize(1280, height) }, mode === 'markdown' ? 1300 : 1000)
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await press('F7')
  editor = await webviewWith(page, 'Signals')
  await openSettings()
  if (mode.endsWith('system')) await programPaths()
  else await portable()
  await noteTab.click()
  if (mode === 'images-system') await allowForTestNote()
  await editor.locator('img[alt="WaveDrom"]:visible').first().waitFor()
  if (mode !== 'system') await editor.locator('img[alt="TikZ"]:visible').waitFor()
  await shot('body')
  if (singleImage) await images()
  else if (mode === 'system') await system()
  else await markdown()
  assert.equal(readFileSync(join(dir, 'notes', 'signals.md'), 'utf8'), note)
} catch (error) {
  await shot('failure')
  console.log((await page.locator('body').innerText()).slice(-1300))
  throw error
} finally {
  clearTimeout(watchdog)
  await app.close()
}

// 只核对测试配置内公开的输出通道。
if (!singleImage) {
  const logs = join(dir, 'profile', 'logs')
  const file = readdirSync(logs, { recursive: true }).find(name => name.endsWith('Vsidian Markdown Export.log'))
  assert.ok(file)
  const report = readFileSync(join(logs, file), 'utf8')
  console.log(report)
  if (mode === 'system') {
    assert.match(report, /signals\.md:12 .*kept the source.*not granted/)
    assert.match(report, /allowed\. Files written: 1\/1; skipped: 0; warnings: 0/)
  } else {
    assert.match(report, /signals\.md:30 .*kept the source.*JSON/)
    assert.match(report, /used svg because png was unavailable/i)
  }
}
