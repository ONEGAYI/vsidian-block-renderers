// 同一台机器上独立配置。运行包来自「全部导出为 ZIP」，不模拟文件选择和渲染。
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { diagnosticSource, documentSource, drawings, specialist, preamble } from './inputSamples.mjs'
import { displayPaint, inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'
import { examples, invalid, verifyPaint } from './waveExamples.mjs'

const upgrade = process.argv.includes('--upgrade')
const archive = process.env.TIKZ_OFFLINE_ZIP
const old = process.env.BLOCK_RENDERERS_OLD_VSIX
assert.ok(archive && existsSync(archive), 'Set TIKZ_OFFLINE_ZIP to the ZIP exported with both versions')
if (upgrade) assert.ok(old && existsSync(old), 'Set BLOCK_RENDERERS_OLD_VSIX to the pre-converter development VSIX')
const version = upgrade ? '0.3.0' : '0.4.0'
const label = upgrade ? '迁移线路' : '默认线路'
const files = ['mixed.md', 'trace.tex', 'data/channel-b.md', 'data/trace.tex']
const samples = [...drawings, ...specialist]
const unsupported = readFileSync('examples/tikz/external-data.md', 'utf8').match(/^```tikz[\s\S]*?^```/m)[0]
const fence = code => ['```tikz', code, '```'].join('\n')
const notes = root => {
  mkdirSync(join(root, 'data'))
  return {
    'portable.md': ['# Portable', ...samples.map(({ source }) => fence(source)), 'End'].join('\n\n'),
    'waves.md': ['# Waves', ...examples.map(item => item.fence), invalid.fence, 'End'].join('\n\n'),
    'limits.md': ['# Limits', fence(documentSource), unsupported, fence(diagnosticSource), 'End'].join('\n\n'),
    ...Object.fromEntries(files.map(name => [name, readFileSync(join('examples', name))])),
  }
}
const text = (scope, name) => scope.getByText(name, { exact: true })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const shot = ({ page, dir }, name) => page.screenshot({ path: join(dir, name + '.jpg'), quality: 75, scale: 'css' })
let previousDir

async function open({ app, page, extensions }, current) {
  const installed = readdirSync(extensions).filter(folder => /^onegayi\.vsidian-block-renderers-/i.test(folder))
  assert.equal(installed.length, 1)
  const addon = join(extensions, installed[0])
  console.log(current ? 'Current' : 'Previous', addon)
  assert.ok(existsSync(join(addon, 'dist', 'extension.cjs')))
  assert.equal(existsSync(join(addon, 'examples', 'mixed.md')), current)
  await app.context().setOffline(true)
  await (await app.browserWindow(page)).evaluate(win => { win.unmaximize(); win.setSize(1370, 1550) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  const editor = await webviewWith(page, 'Portable')
  assert.equal(await editor.evaluate(() => navigator.onLine), false)
  return editor
}

async function addonSettings(page) {
  await page.keyboard.press('F8')
  const home = await webviewWith(page, 'Add-ons')
  await text(home, 'Vsidian Block Renderers').first().click()
  await text(home, 'Renderer types').waitFor()
  return home
}

async function configure(session, editor, importZip) {
  const { page, dir } = session
  if (importZip) {
    await button(editor, 'Go to TikZ settings').first().click()
  } else {
    const home = await addonSettings(page)
    await text(home, 'TikZ').first().click()
  }
  const settings = await webviewWith(page, 'Renderer types')
  await text(settings, 'Resources & migration').click()
  const pack = settings.locator('.br-pack')
  if (importZip) {
    copyFileSync(archive, join(dir, 'runtime.zip'))
    await button(settings, 'Import ZIP').click()
    const picker = page.locator('.quick-input-widget:visible')
    const input = picker.getByRole('combobox')
    await input.fill(dir + sep)
    await text(picker, 'runtime.zip').click()
    await text(settings, 'Done.').waitFor({ timeout: 45000 })
    await text(settings, 'Portable · Ready').waitFor()
    if (upgrade) {
      await pack.locator('select').selectOption(version)
      await button(pack, 'Use version').click()
    }
  }
  await pack.getByText(version + ' · In use', { exact: true }).first().waitFor({ state: 'attached' })
  assert.equal(await pack.locator('select').inputValue(), version)
  assert.match(await pack.innerText(), /0\.3\.0 · (?:In use|Installed)/)
  assert.match(await pack.innerText(), /0\.4\.0 · (?:In use|Installed)/)
  console.log(importZip ? 'Imported' : 'Retained', await pack.innerText())
  await pack.scrollIntoViewIfNeeded()
  await shot(session, importZip ? 'import' : 'retained')
  if (upgrade) {
    await text(settings, 'Current workspace').first().click()
    await text(settings, 'Portable preamble').click()
    const field = settings.getByRole('textbox', { name: 'Portable preamble', exact: true })
    if (importZip) {
      await field.fill(preamble(label))
      await button(settings, 'Save portable preamble').click()
      await text(settings, 'Saved.').last().waitFor()
    }
    assert.equal(await field.inputValue(), preamble(label))
    await button(settings, 'Reset portable preamble to user default').waitFor()
  }
  await page.keyboard.press('Control+w')
}

async function paint(session, editor, name) {
  const images = editor.locator('img[alt="TikZ"]:visible')
  await images.nth(samples.length - 1).waitFor({ timeout: 45000 })
  for (const [i, sample] of samples.entries()) {
    const image = images.nth(i)
    const result = await image.evaluate(inspectWave)
    const paths = await image.evaluate(el => {
      const doc = new DOMParser().parseFromString(decodeURIComponent(el.src.split(',')[1]), 'image/svg+xml')
      return doc.querySelectorAll('path').length
    })
    console.log(name, sample.name, result.labels, result.ink, 'paths:', paths)
    assert.ok(result.ink > 80 && paths >= (sample.paths ?? 1))
    for (const value of sample.name === 'lab' ? [label] : sample.labels ?? []) assert.ok(result.labels.includes(value))
    if (specialist.includes(sample)) assert.ok(paths >= 5 && result.ink > 500)
  }
  await shot(session, name)
}

async function prepare(previous) {
  previousDir = previous.dir
  const editor = await open(previous, false)
  await configure(previous, editor, true)
  await paint(previous, editor, 'before')
}

async function showNote(file, title) {
  await page.keyboard.press('Control+p')
  const picker = page.locator('.quick-input-widget:visible')
  await picker.getByRole('combobox').fill(file)
  await text(picker, file).first().waitFor()
  await page.keyboard.press('Enter')
  const editor = await webviewWith(page, title)
  assert.equal(await editor.evaluate(() => navigator.onLine), false)
  return editor
}

async function checkExamples() {
  const waves = await showNote('waves.md', 'Waves')
  const images = waves.locator('img[alt="WaveDrom"]:visible')
  for (const [i, example] of examples.entries()) {
    const image = images.nth(i)
    const paint = await image.evaluate(inspectWave)
    verifyPaint(example, paint)
    const { ink } = await image.evaluate(displayPaint)
    assert.ok(ink > 100)
    console.log('WaveDrom:', paint.labels, ink, 'contrast pixels')
  }
  await waves.getByText(/WaveDrom: .*JSON5.*expressions/).filter({ visible: true }).waitFor()
  await shot(session, 'waves')
  const limits = await showNote('limits.md', 'Limits')
  await button(limits, 'Go to system LaTeX settings').nth(1).waitFor()
  await text(limits, 'Line 3').first().waitFor()
  assert.equal(await limits.locator('img[alt="TikZ"]:visible').count(), 0)
  const source = await limits.locator('pre:visible').allTextContents()
  assert.ok(source.some(value => value.includes('points.csv')))
  assert.ok(source.some(value => value.includes('\\draww')))
  console.log('Both full documents kept as source; typo on line 3')
  await shot(session, 'limits')
}

async function checkMixed() {
  const title = '一次触发，两路采样'
  let editor = await showNote('mixed.md', title)
  async function verify(name, background) {
    const trigger = editor.locator('img[alt="WaveDrom"]:visible')
    if (background !== undefined) {
      const { labels } = await trigger.evaluate(inspectWave)
      const paint = await trigger.evaluate(displayPaint)
      console.log(name, labels, paint.background, paint.ink, 'contrast pixels')
      assert.ok(labels.includes('TRIGGER') && paint.ink > 300)
      assert.equal(paint.background[0], background)
    } else {
      await trigger.waitFor({ state: 'hidden' })
      assert.match(await editor.locator('body').innerText(), /TRIGGER/)
    }
    const gate = await editor.locator('img[alt="TikZ"]:visible').evaluate(inspectWave)
    assert.ok(gate.labels.includes('采样窗口') && gate.ink > 300)
    const mermaid = editor.locator('svg:visible').filter({ hasText: '检查使能' }).first()
    assert.ok(await mermaid.evaluate(svg => [...svg.querySelectorAll('path')].some(node => node.getTotalLength() > 10)))
    await editor.locator('pre:visible').filter({ hasText: '\\input{trace.tex}' }).nth(1).waitFor()
    await shot(session, name)
  }
  await verify('mixed-dark', 31)
  // 重载窗口和扩展宿主，核对当前可见的 mixed.md 的两张组件图。
  await page.keyboard.press('F1')
  await page.getByRole('combobox').first().fill('>Developer: Reload Window')
  await text(page, 'Developer: Reload Window').first().waitFor()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 150 && !editor.isDetached(); ++i) await delay(100)
  assert.ok(editor.isDetached())
  editor = await webviewWith(page, title)
  assert.equal(await editor.evaluate(() => navigator.onLine), false)
  await verify('reopened', 31)
  const settings = await addonSettings(page)
  await text(settings, 'Resources & migration').click()
  const cache = settings.locator('.br-cache')
  await cache.getByText(/Disk cache hits: 2$/).waitFor()
  console.log('Reloaded mixed.md:', await cache.innerText())
  await cache.scrollIntoViewIfNeeded()
  await shot(session, 'cache')
  await settings.getByLabel('Enable WaveDrom', { exact: true }).click()
  await text(settings, 'Off').first().waitFor()
  await page.keyboard.press('Control+w')
  await verify('mixed-disabled')
  const profile = join(dir, 'profile', 'User', 'settings.json')
  writeFileSync(profile, JSON.stringify({
    ...JSON.parse(readFileSync(profile, 'utf8')), 'workbench.colorTheme': 'Default Light Modern',
  }))
  const light = await addonSettings(page)
  await light.getByLabel('Enable WaveDrom', { exact: true }).click()
  await text(light, 'Built in').first().waitFor()
  await page.keyboard.press('Control+w')
  await verify('mixed-light', 255)
}

// 升级前的 VSIX 还没有目录转换器。验证新版确实在运行，并读取已选旧运行包和工作区宏。
async function exportWorkspace() {
  const dest = join(dir, 'markdown')
  mkdirSync(dest)
  await page.keyboard.press('F9')
  const picker = page.locator('.quick-input-widget:visible')
  const input = picker.getByRole('combobox')
  await input.fill(dest + sep)
  await text(picker, '..').first().waitFor()
  assert.equal(await input.inputValue(), dest + sep)
  await page.keyboard.press('Enter')
  const read = async (file, count) => {
    const path = join(dest, file)
    for (let i = 0; i < 300 && !existsSync(path); ++i) await delay(100)
    const source = readFileSync(path, 'utf8')
    const links = [...source.matchAll(/!\[.*?\]\((assets\/[^)]+\.svg)\)/g)]
    console.log(file, links.length, 'exported SVG')
    assert.equal(links.length, count, file)
    const svg = links.map(([, link]) => {
      const asset = resolve(dest, decodeURIComponent(link))
      assert.ok(asset.startsWith(dest + sep))
      const vector = readFileSync(asset, 'utf8')
      assert.match(vector, /<svg[\s>]/)
      return vector
    })
    return { source, svg }
  }
  const portable = await read('portable.md', samples.length)
  assert.ok(portable.svg.some(svg => svg.includes(label)))
  const waves = await read('waves.md', examples.length)
  assert.ok(waves.source.includes(invalid.code))
  for (const [i, example] of examples.entries()) {
    for (const value of example.labels) assert.ok(waves.svg[i].includes('>' + value + '<'), value)
  }
  const mixed = await read('mixed.md', 2)
  assert.match(mixed.svg[0], /TRIGGER/)
  assert.match(mixed.svg[1], /采样窗口/)
  assert.ok(mixed.source.includes('flowchart LR') && mixed.source.includes('\\input{trace.tex}'))
  assert.match((await read('data/channel-b.md', 0)).source, /\\input\{trace\.tex\}/)
  assert.match((await read('limits.md', 0)).source, /\\draww/)
}

const session = await launchInstalled(notes, {
  customDialogs: true, upgradeFrom: upgrade ? { vsix: old, prepare } : undefined,
  keybindings: [{ key: 'f9', command: 'onegayi.vsidian.markdownExport.workspace' }],
})
const { page, app, dir } = session
const watchdog = setTimeout(() => { console.error('Profile timeout'); process.exit(1) }, 120000)
try {
  if (upgrade) assert.equal(dir, previousDir, '必须先安装旧版并保留它的配置和工作区')
  const editor = await open(session, true)
  await configure(session, editor, !upgrade)
  await paint(session, editor, 'portable')
  await checkExamples()
  await checkMixed()
  if (upgrade) await exportWorkspace()
  for (const file of files) assert.ok(readFileSync(join(dir, 'notes', file)).equals(readFileSync(join('examples', file))))
} catch (error) {
  console.error(error)
  await shot(session, 'failure')
  throw error
} finally {
  await app.close()
  clearTimeout(watchdog)
}
