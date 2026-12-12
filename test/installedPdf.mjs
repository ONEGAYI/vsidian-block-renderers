import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { launchInstalled, webviewWith } from './vscode.mjs'
import { inspectPdf } from './pdfEvidence.mjs'

const notes = ['mixed.md', 'data/channel-b.md']
const files = [...notes, 'trace.tex', 'data/trace.tex']
const main = ['waveform', 'gate', 'mermaid', 'a']
const channelB = ['b', 'draft']
const both = [...main, ...channelB]
const sample = name => readFileSync(join('examples', name), 'utf8')
const commands = ['selection', 'currentDocument', 'batch', 'merge']
const tools = ['xelatex', 'dvisvgm']
const toolFile = name => join(process.env.TEXLIVE_BIN, name + (process.platform === 'win32' ? '.exe' : ''))
const { app, page, dir } = await launchInstalled(root => {
  mkdirSync(join(root, 'data'))
  return Object.fromEntries(files.map(name => [name, sample(name)]))
}, {
  theme: 'Default Light Modern', customDialogs: true,
  keybindings: commands.map((mode, i) => ({ key: 'ctrl+alt+' + (i + 1), command: 'onegayi.vsidian.pdfExport.' + mode })),
})
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 72, scale: 'css' })
const text = (scope, name) => scope.getByText(name, { exact: true })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const key = chord => page.keyboard.press(chord)
const picker = page.locator('.quick-input-widget')
const long = { timeout: 60000 }
const watchdog = setTimeout(() => { console.error('PDF test timed out'); process.exit(1) }, 240000)
let editor, settings, modal

async function installPortable() {
  const mobile = process.env.TIKZ_PACKAGE_DIR
  assert(mobile, 'Set TIKZ_PACKAGE_DIR to the folder containing 0.4.0/')
  await text(settings, 'Resources & migration').click()
  const root = await settings.locator('.br-directory').textContent()
  const where = relative(dir, root)
  assert(where && !isAbsolute(where) && !where.startsWith('..'))
  cpSync(join(mobile, '0.4.0'), join(root, 'tikz', '0.4.0'), { recursive: true })
  await text(settings, 'Portable · Ready').waitFor(long)
  console.log('TikZ 0.4.0 ready')
  await key('Control+w')
  await editor.locator('img[alt="TikZ"]:visible').first().waitFor()
  console.log('TikZ in mixed.md')
}

async function configureSystem() {
  assert(process.env.TEXLIVE_BIN, 'Set TEXLIVE_BIN to a trusted TeX Live 2025 binary folder')
  await settings.getByRole('radio', { name: 'System LaTeX', exact: true }).check()
  for (const [i, tool] of tools.entries()) {
    await button(settings, 'Configure').nth(i).click()
    await settings.getByRole('textbox', { name: new RegExp('Full path to ' + tool, 'i') }).fill(toolFile(tool))
    await button(settings, 'Save').click()
    await text(settings, 'Path verified').nth(i).waitFor()
  }
  await text(settings, 'System LaTeX · Paths verified').waitFor()
  await key('Control+w')
  await button(editor, 'Allow execution').first().waitFor()
  console.log('System LaTeX ready, no permissions')
}

async function editMain() {
  await text(editor, '绿色区间左闭右开，取第 2、3 两个时刻。').click()
  await key('End')
  await page.keyboard.insertText(' DraftA')
}

async function editEmbedded() {
  await key('Control+p')
  await picker.getByRole('combobox').fill('channel-b.md')
  await text(picker, 'channel-b.md').first().waitFor()
  await key('Enter')
  await page.getByRole('tab', { selected: true }).filter({ hasText: 'channel-b.md' }).waitFor()
  const embedded = await webviewWith(page, '第二次采样比第一次低。')
  await text(embedded, '第二次采样比第一次低。').click()
  // 草稿中还在柱形下方补一条洋红横线；只检查段落不能排除转换器另读磁盘。
  await key('Control+a')
  await page.keyboard.insertText(sample('data/channel-b.md').replace('低。', '低。 DraftB')
    .replace('\\input{trace.tex}', '\\input{trace.tex}\n\\fill[magenta] (0,-0.3) rectangle (2,-0.1);'))
  await embedded.getByText(/DraftB/).first().waitFor()
  await page.getByRole('tab').filter({ hasText: 'mixed.md' }).click()
  editor = await webviewWith(page, '一次触发，两路采样')
  await editor.getByText(/DraftA/).first().waitFor()
  console.log('Both drafts open')
}

async function grant(name, partial = false) {
  await picker.getByText(/Diagram export/).waitFor(long)
  const rows = picker.locator('.monaco-list-row')
  await rows.nth(3).waitFor()
  console.log('Preflight:', await picker.innerText())
  assert.equal(await rows.count(), 4, 'one approval per program and source')
  await text(picker, '0 Selected').waitFor()
  for (const note of notes) {
    for (const tool of tools) {
      const row = rows.filter({ hasText: join(note) + ' · Run ' + tool })
      const details = (await row.innerText()).toLowerCase().split('\n').at(-1).split(' ← ')
      assert.equal(details[0], realpathSync(toolFile(tool)).toLowerCase())
      assert.equal(details.at(-1), join(dir, 'notes', note).toLowerCase())
      if (!partial || note === 'mixed.md') await row.click()
    }
  }
  await text(picker, partial ? '2 Selected' : '4 Selected').waitFor()
  await shot(name + '-permissions')
  await key('Enter')
  await picker.waitFor({ state: 'hidden' })
}

async function enter(mode) {
  await key('Control+Alt+' + (commands.indexOf(mode) + 1))
  modal = await webviewWith(page, 'Paper size')
  console.log('Export:', mode)
}

async function choose(path) {
  const input = picker.getByRole('combobox')
  await text(picker, '..').waitFor(long)
  console.log('Choosing', path)
  // 先切到测试目录。直接粘上带文件名的完整路径时，列表有时还停在默认目录。
  await input.fill(dir + sep)
  await text(picker, 'profile').waitFor()
  if (path.endsWith(sep)) {
    await text(picker, basename(path)).click()
    await text(picker, 'profile').waitFor({ state: 'hidden' })
  } else {
    await input.fill(path)
  }
  assert.equal((await input.inputValue()).toLowerCase(), path.toLowerCase())
  await button(picker, 'OK').click()
  await input.waitFor({ state: 'hidden' })
}

async function save(name) {
  const file = join(dir, name + '.pdf')
  await choose(file)
  await modal.getByText(/Saved to /).first().waitFor(long)
  return file
}

async function selection() {
  await installPortable()
  await editMain()
  await key('Control+Shift+Home')
  console.log('Draft selected')
  await shot('selection')
  await enter('selection')
  await button(modal, 'Export').click()
  const content = inspectPdf(await save('selected'), ['waveform', 'gate'])
  assert.match(content, /DraftA/)
  assert.doesNotMatch(content, /通道|trace\.tex|检查使能/)
}

function checkBoth(file) {
  const content = inspectPdf(file, both)
  assert.match(content, /DraftA.*DraftB/)
  assert.doesNotMatch(content, /trace\.tex/)
}

async function current() {
  await enter('currentDocument')
  await button(modal, 'Export').click()
  await grant('partial', true)
  await button(modal, 'Continue export').waitFor(long)
  const warnings = await modal.locator('body').innerText()
  console.log('Warning:', warnings.split('\n').filter(row => row.includes('source code retained')))
  assert.match(warnings, /channel-b\.md:5.*permissions were not granted.*source code retained/)
  assert.equal(warnings.split('source code retained').length, 2)
  await shot('warning')
  await button(modal, 'Continue export').click()
  const partial = inspectPdf(await save('partial'), main)
  assert.match(partial, /DraftA.*DraftB.*\\input\{trace\.tex\}.*\\fill\[magenta\]/)
  assert.equal(partial.split('\\input{trace.tex}').length, 2)
  await button(modal, 'Export').click()
  await grant('full')
  checkBoth(await save('current'))
  await key('Control+w')
}

async function list(mode) {
  await enter(mode)
  for (const note of notes) {
    const entry = text(modal, basename(note)).first()
    if (await entry.isVisible()) continue
    await button(modal, 'Add files').click()
    await picker.getByRole('combobox').fill(join(dir, 'notes', dirname(note)) + sep)
    await text(picker, basename(note)).click()
    await entry.waitFor()
  }
}

async function batch() {
  await list('batch')
  const out = join(dir, 'batch')
  mkdirSync(out)
  await button(modal, 'Batch export…').click()
  await choose(out + sep)
  await button(modal, 'Start export').click()
  await grant('batch')
  await modal.getByText(/2 succeeded · 0 failed/).first().waitFor(long)
  await shot('results')
  checkBoth(join(out, 'mixed.pdf'))
  const content = inspectPdf(join(out, 'channel-b.pdf'), channelB)
  assert.match(content, /DraftB/)
  assert.doesNotMatch(content, /DraftA|trace\.tex/)
  await key('Control+w')
}

async function merge() {
  await list('merge')
  await button(modal, 'Move up').last().click()
  await modal.getByRole('checkbox', { name: 'Start each document on a new page' }).check()
  await button(modal, 'Merge export…').click()
  await grant('merged')
  const content = inspectPdf(await save('merged'), channelB, both)
  assert.match(content, /DraftB.*DraftA.*DraftB/)
  assert.doesNotMatch(content, /trace\.tex/)
}

try {
  await (await app.browserWindow(page)).evaluate(win => { win.unmaximize(); win.setSize(1480, 1260) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await key('F7')
  editor = await webviewWith(page, '一次触发，两路采样')
  await button(editor, 'Go to TikZ settings').first().click()
  settings = await webviewWith(page, 'Renderer types')
  if (process.argv.includes('--system')) {
    await configureSystem()
    await editMain()
    await editEmbedded()
    await current()
    await batch()
    await merge()
  } else await selection()
  for (const file of files) assert.equal(readFileSync(join(dir, 'notes', file), 'utf8'), sample(file))
} catch (error) {
  console.error(error)
  await shot('failure')
  for (const frame of [editor, settings, modal]) {
    if (frame && !frame.isDetached()) console.error((await frame.locator('body').innerText()).slice(-1400))
  }
  throw error
} finally {
  await app.close()
  clearTimeout(watchdog)
}
