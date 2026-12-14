import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { appearance, documentSource, drawings, preamble, specialist } from './inputSamples.mjs'
import { displayPaint, inspectWave } from './paint.mjs'
import { checkProgramGroup, checkSystemPrompt, launchInstalled, webviewWith } from './vscode.mjs'

// 必须预先指定可执行文件的可信目录；自动识别到别的安装时不批准执行。
const bin = process.env.TEXLIVE_BIN
assert.ok(bin, 'Set TEXLIVE_BIN to the trusted TeX Live 2025 binary folder')
const file = name => join(bin, name + (process.platform === 'win32' ? '.exe' : ''))
const normalized = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)
const once = process.argv.includes('--once')
const full = { name: 'full', source: documentSource }
const colors = process.argv.includes('--appearance')
const workspace = process.argv.includes('--workspace')
const mixedSizes = { name: 'gate', labels: ['AND'], source: String.raw`\usepackage[american]{circuitikz}
\usetikzlibrary{positioning,fit,backgrounds,matrix}
\setsansfont{lmsans10-regular.otf}
\begin{document}
\begin{circuitikz}[font=\small]
  \node[and port] (gate) at (0,0) {};
  \node[above=3pt of gate.north, font=\scriptsize\bfseries] (title) {AND};
  \node[draw=blue,dashed,fit=(gate)(title),inner sep=4pt] {};
  \node[below=6pt of gate.south,font=\sffamily] {C2};
  \draw (gate.in 1) -- ++(-1,0) node[left] {Input A};
  \draw (gate.in 2) -- ++(-1,0) node[left] {Input B};
  \draw (gate.out) -- ++(1,0) node[right] {Output};
\end{circuitikz}
\end{document}` }
const glyphs = process.argv.includes('--glyphs')
const diagnostics = process.argv.includes('--inventory')
const samples = diagnostics || glyphs ? [mixedSizes, full] : workspace ? [drawings.find(item => item.name === 'lab'), full]
  : colors ? [{ name: 'timeline', source: appearance }, full]
  : once || process.argv.includes('--pair') ? [drawings[0], full] : [...drawings, full, ...specialist]
const fence = sample => ['```tikz', sample.source, '```'].join('\n')
const failures = diagnostics ? [
  { source: '\\usetikzlibrary{brmissing}\\draw (0,0) circle(1);', expected: /tikzlibrarybrmissing\.code\.tex was not found/ },
  { source: '\\usepackage{lipsum}\\draw (0,0) circle(1);', expected: /lipsum\.sty is installed but not on/ },
  { source: '\\setmainfont{brmissing.otf}\\draw (0,0) circle(1);', expected: /brmissing\.otf was not found/ },
] : []
const note = ['# Drawings', ...samples.map(fence), ...failures.map(fence), 'End'].join('\n\n')
const { app, page, dir } = await launchInstalled({ 'drawings.md': note }, { customDialogs: true })
const watchdog = setTimeout(() => { console.error('Profile timeout'); process.exit(1) }, 180000)
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 74, scale: 'css' })
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const text = (parent, name) => parent.getByText(name, { exact: true })
let editor, settings
try {
  const window = await app.browserWindow(page)
  await window.evaluate(win => { win.unmaximize(); win.setSize(1340, 1340) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, 'Drawings')
  const allow = button(editor, 'Allow execution')
  const images = editor.locator('img[alt="TikZ"]:visible')
  await button(editor, 'Go to system LaTeX settings').first().click()
  settings = await webviewWith(page, 'Renderer types')
  const system = settings.getByRole('radio', { name: 'System LaTeX', exact: true })
  const summary = settings.locator('.br-types summary').first()
  assert.ok(await settings.getByRole('radio', { name: 'Portable engine' }).isChecked())
  assert.match(await summary.innerText(), /Missing TikZ runtime/)
  const programs = settings.locator('.br-engine').last()
  await programs.scrollIntoViewIfNeeded()
  await shot('portable')
  await system.check()
  await text(summary, 'Configure XeLaTeX path').waitFor()
  await shot('system')
  const noteTab = page.getByRole('tab').filter({ hasText: 'drawings.md' })
  await noteTab.click()
  const open = button(editor, 'Go to system LaTeX settings').first()
  await text(editor, 'Configure the XeLaTeX path.').first().waitFor()
  assert.equal(await allow.count(), 0)
  await open.click()
  settings = await webviewWith(page, 'Renderer types')
  const tools = settings.locator('.br-engine').last()
  await tools.waitFor()
  console.log('Located:', await tools.innerText())
  await shot('located')

  for (const [index, name] of ['xelatex', 'dvisvgm'].entries()) {
    const configure = button(tools, 'Configure').nth(index)
    const field = settings.getByRole('textbox', { name: new RegExp('Full path to the ' + name, 'i') })
    await configure.click()
    await field.fill('draft')
    await button(settings, 'Auto-detect').click()
    await settings.getByText(/Candidate path filled in.*save to apply/i).waitFor()
    const candidate = await field.inputValue()
    assert.equal(normalized(candidate), normalized(file(name)))
    await shot(name + '-detected')
    await button(settings, 'Revert').click()
    assert.equal(await field.inputValue(), 'draft')
    await button(settings, 'Cancel').click()
    await configure.click()
    assert.equal(await field.inputValue(), '')
    if (index === 0) await button(settings, 'Auto-detect').click()
    else await field.fill(file(name))
    if (!index) await settings.getByText(/Candidate path filled in.*save to apply/i).waitFor()
    await button(settings, 'Save').click()
    await text(tools, 'Path verified').nth(index).waitFor()
    await button(tools, 'Check again').nth(index).click()
    await configure.click()
    const saved = await field.inputValue()
    assert.equal(normalized(saved), normalized(file(name)))
    await field.fill('not-saved')
    await button(settings, 'Cancel').click()
    await configure.click()
    assert.equal(await field.inputValue(), saved)
    await button(settings, 'Cancel').click()
    console.log('Verified:', saved)
  }
  await text(settings, 'System LaTeX · Paths verified').waitFor()
  if (colors) await settings.getByRole('combobox', { name: 'TikZ · Appearance' }).selectOption('dark')
  assert.equal(await button(tools, 'Open folder').count(), 2)
  assert.equal(await button(tools, 'Remove').count(), 0)
  for (const [label, value] of [['Portable preamble', '\\PortableOnly'],
    ['System LaTeX preamble', preamble('系统线路')]]) {
    await text(settings, label).click()
    await settings.getByRole('textbox', { name: label, exact: true }).fill(value)
    await button(settings, label === 'Portable preamble' ? 'Save portable preamble' : 'Save system LaTeX preamble').click()
    await text(settings, 'Saved.').last().waitFor()
    await text(settings, label).click()
  }
  await tools.scrollIntoViewIfNeeded()
  await shot('verified')
  await noteTab.click()
  await allow.first().waitFor()
  assert.equal(await images.count(), 0)
  await shot('pending')

  async function answer(choice) {
    await checkSystemPrompt(page, join(dir, 'notes', 'drawings.md'), file)
    await shot('chain-permission')
    console.log('Confirming xelatex → dvisvgm:', choice)
    await button(page, choice).click()
  }
  await allow.first().click()
  await answer('Cancel')
  await text(editor, 'System LaTeX execution was not approved.').waitFor()
  assert.equal(await images.count(), 0)
  await allow.first().click()
  await answer(once ? 'Run once' : 'Always allow for this note')
  await images.first().waitFor({ timeout: 40000 })
  if (once) assert.equal(await allow.count(), 1)
  else await images.nth(samples.length - 1).waitFor({ timeout: 90000 })
  for (const [index, sample] of (once ? samples.slice(0, 1) : samples).entries()) {
    const image = images.nth(index)
    const result = await image.evaluate(inspectWave)
    const details = await image.evaluate(el => {
      const raw = decodeURIComponent(el.src.split(',')[1])
      const doc = new DOMParser().parseFromString(raw, 'image/svg+xml')
      return {
        paths: doc.querySelectorAll('path').length, uses: doc.querySelectorAll('use').length,
        colors: [...new Set([...doc.querySelectorAll('[stroke]')].map(e => e.getAttribute('stroke')))],
        privatePath: /VsdRender|VsidianRun|vsidian-run-|file:\/\/|\b[A-Z]:[\\/]/i.test(raw),
      }
    })
    console.log(sample.name, result.ink, details)
    if (colors) {
      const paint = await image.evaluate(displayPaint)
      console.log(sample.name, paint)
      assert.deepEqual(paint.background, [31, 31, 31, 255])
      assert.ok(paint.ink > 80, '深底上需有可见笔画')
      if (index === 0) assert.ok(paint.orange > 100 && paint.overflow === 0 && paint.width < paint.naturalWidth)
    }
    assert.ok(result.ink > 80 && !details.privatePath)
    if (sample === mixedSizes) assert.ok(details.colors.includes('#00f'), 'fit 边框未画出')
    if (sample.math || sample.labels) assert.ok(details.uses >= 4)
    if (sample.name === 'circuitikz') {
      assert.ok(details.colors.some(c => /^#(?:00f|0000ff)$/i.test(c)) && details.colors.some(c => /^#(?:f00|ff0000)$/i.test(c)))
    }
    if (sample.name === 'pgfplots') assert.ok(details.colors.includes('#008080') && details.uses >= 11)
  }
  await shot('rendered')
  if (diagnostics) {
    const errors = editor.locator('strong:visible')
    await editor.locator('details:visible').nth(failures.length - 1).waitFor({ timeout: 90000 })
    console.log('Diagnostics:', await errors.allTextContents())
    await shot('inventory')
    for (const [i, { expected }] of failures.entries()) {
      const actual = await errors.nth(i).innerText()
      if (!expected.test(actual)) console.log('Compiler output:', (await editor.locator('details').nth(i).textContent()).slice(-1800))
      assert.match(actual, expected)
    }
  }
  if (glyphs) {
    await page.keyboard.press('F8')
    settings = await webviewWith(page, 'Renderer types')
    await button(settings, 'Permissions').click()
    const revokeGroup = await checkProgramGroup(settings, file)
    await settings.getByRole('combobox', { name: 'External programs: filter by consumer' }).selectOption({ index: 1 })
    await shot('permissions')
    await revokeGroup.click()
    await text(settings, 'No external programs have been approved.').waitFor()
    await noteTab.click()
    await allow.nth(1).waitFor()
    assert.equal(await images.count(), 0)
    console.log('Revoked both programs together')
  }
  if (workspace) {
    // 系统图中的汉字为字形轮廓。换成更长的标签，核对解码宽度；完整文档不吃设置导言区。
    const initial = await images.first().evaluate(displayPaint)
    const triangle = await images.last().evaluate(displayPaint)
    const preambleLabel = 'System LaTeX preamble'
    await page.getByRole('tab').filter({ hasText: 'Vsidian Settings' }).click()
    settings = await webviewWith(page, 'Renderer types')
    await text(settings, 'Current workspace').first().click()
    if (!await text(settings, preambleLabel).isVisible()) await text(settings, 'TikZ').first().click()
    const field = settings.getByRole('textbox', { name: preambleLabel, exact: true })
    if (!await field.isVisible()) await text(settings, preambleLabel).click()
    assert.equal(await field.inputValue(), preamble('系统线路'))
    await field.fill(preamble('当前工作区的系统线路'))
    await button(settings, 'Save system LaTeX preamble').click()
    await button(settings, 'Reset system LaTeX preamble to user default').waitFor()
    await noteTab.click()
    await editor.waitForFunction(width => {
      const note = [...document.querySelectorAll('img[alt="TikZ"]')].filter(img => img.offsetWidth)
      return note.length === 2 && note[0].naturalWidth > width + 50
    }, initial.naturalWidth, { timeout: 45000 })
    await images.nth(1).waitFor({ timeout: 45000 })
    const project = await images.first().evaluate(displayPaint)
    const currentTriangle = await images.last().evaluate(displayPaint)
    assert.deepEqual([currentTriangle.naturalWidth, currentTriangle.ink], [triangle.naturalWidth, triangle.ink])
    console.log('System label widths:', initial.naturalWidth, project.naturalWidth, 'triangle:', currentTriangle.naturalWidth)
    await shot('workspace')
  }
  if (colors) {
    await images.first().hover()
    await button(editor, 'Open in popup').click()
    const diagram = editor.locator('svg[viewBox]:visible').filter({ has: editor.locator('defs path') })
    await diagram.waitFor({ timeout: 40000 })
    const info = await diagram.evaluate(el => ({
      paths: el.querySelectorAll('path').length, glyphs: el.querySelectorAll('use').length,
      width: el.getBoundingClientRect().width, viewBox: el.getAttribute('viewBox'),
      orange: [...el.querySelectorAll('path, use')].some(node => getComputedStyle(node).fill === 'rgb(230, 102, 25)'),
    }))
    console.log('System popup:', info)
    assert.equal(info.viewBox, await images.first().evaluate(el =>
      new DOMParser().parseFromString(decodeURIComponent(el.src.split(',')[1]), 'image/svg+xml').documentElement.getAttribute('viewBox')))
    assert.ok(info.width > 500 && info.glyphs > 5 && info.orange)
    await shot('popup')
    await page.keyboard.press('Escape')
  }
  if (!once && !glyphs) {
    await images.last().scrollIntoViewIfNeeded()
    await shot('rendered-tail')
  }
} catch (error) {
  console.error(error)
  await shot('failure')
  console.log('Main:', (await page.locator('body').innerText()).slice(-1400))
  for (const view of [settings, editor]) {
    if (view && !view.isDetached()) console.log('View:', (await view.locator('body').innerText()).slice(-2400))
  }
  throw error
} finally {
  await app.close()
  clearTimeout(watchdog)
}
