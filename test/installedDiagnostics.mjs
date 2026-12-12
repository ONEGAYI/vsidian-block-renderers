import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { diagnosticSource, drawings } from './inputSamples.mjs'
import { examples, invalid, verifyPaint } from './waveExamples.mjs'
import { errorInView, inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const recovery = process.argv.includes('--recovery')
const system = recovery || process.argv.includes('--system')
const legacy = process.argv.includes('--legacy')
const tikz = code => ['```tikz', code, '```'].join('\n')
const broken = recovery ? readFileSync('examples/tikz/external-data.md', 'utf8')
  .match(/^```tikz[\s\S]*?^```/m)[0].replace(/^.*\\input\{.*\}\r?\n/m, '') : tikz(diagnosticSource)
const note = ['# Diagnostics', examples[0].fence, invalid.fence, tikz(drawings[0].source), broken, 'End'].join('\n\n')
const { app, page, dir } = await launchInstalled({ 'errors.md': note }, {
  customDialogs: true, theme: system ? 'Default Dark Modern' : 'Default Light Modern',
})
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 74, scale: 'css' })
const button = (view, name) => view.getByRole('button', { name, exact: true })
const text = (view, label) => view.getByText(label, { exact: true })
const bin = process.env.TEXLIVE_BIN
const executable = name => join(bin, name + (process.platform === 'win32' ? '.exe' : ''))
const normalize = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)
let editor
const preamble = system ? 'System LaTeX preamble' : 'Portable preamble'
async function savePreamble(settings, value) {
  const field = settings.getByRole('textbox', { name: preamble, exact: true })
  if (!await text(settings, preamble).isVisible()) await text(settings, 'TikZ').click()
  if (!await field.isVisible()) await text(settings, preamble).click()
  await field.fill(value)
  await button(settings, system ? 'Save system LaTeX preamble' : 'Save portable preamble').click()
  await text(settings, 'Saved.').last().waitFor()
}

async function configure(settings) {
  if (system) {
    assert.ok(bin, 'Set TEXLIVE_BIN to the trusted TeX Live 2025 binary folder')
    await settings.getByRole('radio', { name: 'System LaTeX', exact: true }).check()
    if (recovery && process.platform === 'win32') {
      // 占位程序只用于复核安装清单；未配置转换器，绝不批准执行占位文件。
      const partial = join(dir, 'partial', 'bin', 'windows')
      mkdirSync(partial, { recursive: true })
      const path = join(partial, 'xelatex.exe')
      writeFileSync(path, 'Not an executable')
      await button(settings, 'Configure').first().click()
      const field = settings.getByRole('textbox', { name: /Full path to xelatex/i })
      await field.fill(path)
      await button(settings, 'Save').click()
      await field.waitFor({ state: 'hidden' })
      await page.getByRole('tab').filter({ hasText: 'errors.md' }).click()
      await editor.getByText(/TeX Live 2025 is completely installed/).first().waitFor()
      assert.equal(await button(editor, 'Allow execution').count(), 0)
      await shot('incomplete')
      await button(editor, 'Go to system LaTeX settings').first().click()
      settings = await webviewWith(page, 'Renderer types')
    }
    const tools = settings.locator('.br-engine').last()
    for (const [i, name] of ['xelatex', 'dvisvgm'].entries()) {
      await button(tools, 'Configure').nth(i).click()
      const field = settings.getByRole('textbox', { name: new RegExp('Full path to ' + name, 'i') })
      await button(settings, 'Auto-detect').click()
      await settings.getByText(/Path filled in\. Save to apply it\./).waitFor()
      assert.equal(normalize(await field.inputValue()), normalize(executable(name)))
      await shot('path-' + name)
      await button(settings, 'Save').click()
      await text(tools, 'Path verified').nth(i).waitFor()
      await button(tools, 'Check again').nth(i).click()
      await button(tools, 'Configure').nth(i).click()
      assert.equal(normalize(await field.inputValue()), normalize(executable(name)))
      await button(settings, 'Cancel').click()
      console.log('Verified:', executable(name))
    }
    await text(settings, 'System LaTeX · Paths verified').waitFor()
  } else {
    const packages = process.env.TIKZ_PACKAGE_DIR
    assert.ok(packages, 'Set TIKZ_PACKAGE_DIR to the folder containing 0.4.0/')
    await text(settings, 'Resources & migration').click()
    const root = await settings.locator('.br-directory').textContent()
    const where = relative(dir, root)
    assert.ok(where && !isAbsolute(where) && !where.startsWith('..'))
    cpSync(join(packages, '0.4.0'), join(root, 'tikz', '0.4.0'), { recursive: true })
    await text(settings, 'Portable · Ready').waitFor()
  }
  await savePreamble(settings, '\\def\\Marker{test}')
  console.log('Setup:', await settings.locator('.br-types summary').first().innerText())
  await shot('configured')
}

async function approve() {
  await button(editor, 'Allow execution').first().click()
  for (const name of ['xelatex', 'dvisvgm']) {
    await page.getByText(new RegExp('to run ' + name + '\\?', 'i')).waitFor()
    const prompt = await page.locator('body').innerText()
    assert.equal(normalize(prompt.match(/Source note: ([^\r\n]+)/)[1]), normalize(join(dir, 'notes', 'errors.md')))
    assert.equal(normalize(prompt.match(/Configured path: ([^\r\n]+)/)[1]), normalize(executable(name)))
    assert.equal(normalize(prompt.match(/Actual program: ([^\r\n]+)/)[1]), normalize(realpathSync(executable(name))))
    await button(page, 'This note only').click()
  }
}

async function repair(index, before, after) {
  await button(editor, 'Locate error').nth(index).click()
  await text(editor, index ? '```tikz' : '```wavedrom').first().waitFor()
  // 只用键盘和标准选区核对实际落点，不通过日志显示的相对行号代替验证。
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  const selected = await editor.evaluate(() => getSelection().toString())
  console.log('Selected:', selected)
  assert.equal(selected, before)
  await shot('selected-' + index)
  await page.keyboard.insertText(after)
  await page.keyboard.press('Control+Home')
}

async function verifyRecovery() {
  const figures = editor.locator('img[alt="TikZ"]:visible')
  await figures.first().waitFor({ timeout: 45000 })
  await text(editor, 'TikZ file not found:').waitFor()
  await text(editor, 'points.csv').waitFor()
  await text(editor, 'Render log').nth(0).click()
  await text(editor, 'Render log').nth(1).click()
  await editor.getByText(/Check the reference in the source note/).waitFor()
  const circle = await figures.first().evaluateHandle(el => el)
  await shot('missing')
  await page.getByRole('tab').filter({ hasText: 'Vsidian Settings' }).click()
  const settings = await webviewWith(page, 'General')
  await text(settings, 'General').first().click()
  await settings.locator('select').filter({ hasText: '简体中文' }).selectOption('zh-cn')
  await text(settings, '常规').first().waitFor()
  await page.getByRole('tab').filter({ hasText: 'errors.md' }).click()
  await text(editor, '找不到 TikZ 引用的文件：').waitFor()
  await editor.getByText(/WaveDrom：请检查 JSON/).waitFor()
  const logs = text(editor, '详细日志')
  assert.equal(await logs.count(), 2)
  for (const i of [0, 1]) assert.ok(await logs.nth(i).evaluate(el => el.parentElement.open))
  assert.ok(await circle.evaluate(el => el.isConnected), '切换语言不重画邻图')
  await shot('missing-zh')
  writeFileSync(join(dir, 'notes', 'points.csv'), readFileSync('examples/tikz/points.csv'))
  await button(editor, '重新渲染').nth(1).click()
  await figures.nth(1).waitFor({ timeout: 45000 })
  const chart = await figures.nth(1).evaluate(inspectWave)
  assert.ok(chart.ink > 500)
  assert.equal(await logs.count(), 1)
  assert.ok(await circle.evaluate(el => el.isConnected))
  console.log('Restored points.csv:', chart.ink, 'ink; retained adjacent figure and expanded WaveDrom log')
  await shot('restored')
}

// 只在 launchInstalled 已核验的独立窗口站操作剪贴板，不触碰交互桌面。
async function verifyCopy(index, expected) {
  assert.ok(process.env.VSIDIAN_INSTALLED_STATION && !/^winsta0$/i.test(process.env.VSIDIAN_INSTALLED_STATION))
  const copy = button(editor, 'Copy log').nth(index)
  const [left, right] = await Promise.all([button(editor, 'Render again').nth(index).boundingBox(), copy.boundingBox()])
  assert.ok(left.x + left.width <= right.x && Math.abs(left.y - right.y) < 1, '复制日志应紧跟重新渲染')
  await copy.click()
  await text(editor, 'Copied').first().waitFor()
  const field = await editor.evaluateHandle(() => {
    const sink = document.createElement('textarea')
    document.body.append(sink)
    sink.focus({ preventScroll: true })
    return sink
  })
  try {
    await page.keyboard.press('Control+v')
    const pasted = await field.evaluate(el => el.value)
    assert.equal(pasted, expected.replaceAll('\r\n', '\n'))
    console.log('Pasted log:', index, pasted.length, 'characters')
  } finally {
    await field.evaluate(el => el.remove())
    await field.dispose()
  }
}

async function verifyDiagnostics() {
  const waves = editor.locator('img[alt="WaveDrom"]:visible')
  const figures = editor.locator('img[alt="TikZ"]:visible')
  const logs = text(editor, 'Render log').filter({ visible: true })
  const locate = button(editor, 'Locate error')
  async function checkNeighbours(mode) {
    await logs.nth(1).waitFor({ timeout: 60000 })
    await figures.first().waitFor({ timeout: 60000 })
    const wave = await waves.first().evaluate(inspectWave)
    const circle = await figures.first().evaluate(inspectWave)
    verifyPaint(examples[0], wave)
    assert.ok(circle.ink > 80)
    console.log(mode, 'neighbours:', wave.ink, circle.ink, 'locate:', await locate.count())
    const sources = await editor.locator('pre:visible').allTextContents()
    for (const source of [invalid.code, diagnosticSource]) {
      assert.ok(sources.some(value => value.trim() === source.replace(/\r/g, '')), source)
    }
    await shot(mode)
  }
  await checkNeighbours('live')
  for (const [i, expected] of [/JSON5: invalid/, /Undefined control sequence/].entries()) {
    await logs.nth(i).click()
    if (i) await editor.waitForFunction(errorInView)
    const log = await logs.nth(i).evaluate(el => {
      const body = el.nextElementSibling
      return { height: body.getBoundingClientRect().height, value: body.innerText }
    })
    assert.ok(log.height > 0)
    writeFileSync(join(dir, 'log-' + i + '.txt'), log.value)
    assert.match(log.value, expected)
    console.log('Log:', log.height, log.value.split('\n').filter(line => expected.test(line)))
    await shot('log-' + i)
    if (process.platform === 'win32') {
      await verifyCopy(i, log.value)
      assert.ok(await logs.nth(i).evaluate(el => el.parentElement.open))
      if (i) await editor.waitForFunction(errorInView)
    }
    await button(editor, 'Render again').nth(i).click()
    await logs.nth(1).waitFor({ timeout: 45000 })
    assert.ok(await logs.nth(i).evaluate(el => !el.parentElement.open))
  }
  await text(editor, 'Line 1').first().waitFor()
  await text(editor, 'Line 3').first().waitFor()
  assert.equal(await locate.count(), legacy ? 0 : 2)
  await page.keyboard.press('F6')
  await button(editor, 'Switch to live preview').waitFor()
  await checkNeighbours('reading')
  assert.equal(await locate.count(), 0)
  if (!legacy) {
    await page.keyboard.press('F7')
    await locate.nth(1).waitFor({ timeout: 60000 })
    const typo = diagnosticSource.split('\n')[2]
    await repair(1, typo, typo.replace('\\draww', '\\draw'))
    await figures.nth(1).waitFor({ timeout: 60000 })
    const fixed = await figures.nth(1).evaluate(inspectWave)
    await repair(0, invalid.code, invalid.code.replace("'01'.repeat(4)", "'01010101'"))
    const clock = await waves.nth(1).evaluate(inspectWave)
    await figures.nth(1).waitFor({ timeout: 60000 })
    assert.ok(clock.labels.includes('clk') && clock.ink > 100 && fixed.ink > 80)
    assert.equal(await logs.count(), 0)
    console.log('Repaired:', clock.ink, fixed.ink)
    await shot('repaired')
    await page.getByRole('tab').filter({ hasText: 'Vsidian Settings' }).click()
    await savePreamble(await webviewWith(page, 'Renderer types'), '\\def\\Marker{test}\n\\BadPreamble')
    await page.getByRole('tab').filter({ hasText: 'errors.md' }).click()
    await text(editor, 'Settings preamble · Line 2').nth(1).waitFor({ timeout: 60000 })
    assert.equal(await locate.count(), 0)
    assert.equal(await figures.count(), 0)
    verifyPaint(examples[0], await waves.first().evaluate(inspectWave))
    console.log('Two invalid preambles; locate:', await locate.count())
    await shot('preamble')
  }
}

try {
  const win = await app.browserWindow(page)
  await win.evaluate(window => { window.unmaximize(); window.setSize(1270, 1180) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, 'Diagnostics')
  await button(editor, 'Go to TikZ settings').first().click()
  await configure(await webviewWith(page, 'Renderer types'))
  await page.getByRole('tab').filter({ hasText: 'errors.md' }).click()
  if (system) await approve()
  if (recovery) await verifyRecovery()
  else await verifyDiagnostics()
} catch (error) {
  await shot('failure')
  if (editor && !editor.isDetached()) console.log('Editor:', (await editor.locator('body').innerText()).slice(-1500))
  throw error
} finally {
  await app.close()
}
