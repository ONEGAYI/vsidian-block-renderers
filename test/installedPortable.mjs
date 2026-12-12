import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { launchInstalled, webviewWith } from './vscode.mjs'
import { inspectWave } from './paint.mjs'

const example = readFileSync('examples/tikz/portable.md', 'utf8')
const wave = readFileSync('examples/wavedrom/timing.md', 'utf8').match(/```wavedrom[\s\S]*?```/)[0]
const { app, page, dir } = await launchInstalled({ 'portable.md': example + '\n' + wave })
const mobile = process.env.TIKZ_PACKAGE_DIR
const versionsOnly = process.argv.includes('--versions')
const copyOnly = process.argv.includes('--copy')
const kill = setTimeout(() => { console.error('Isolated profile timed out'); process.exit(1) }, 120000)
page.on('console', message => { if (message.type() === 'error') console.log('console:', message.text().slice(-250)) })
page.on('pageerror', error => console.log('page error:', error.message.slice(-250)))
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 74 })
let settings, editor
const archives = join(dir, 'archives')
mkdirSync(archives)
const single = join(archives, 'single.zip')
const all = join(archives, 'all.zip')
const custom = join(dir, 'local-folder')
mkdirSync(custom)
// 只替代 VS Code 主进程的原生对话框选择；V06 仍负责文件、归档和删除确认。
async function dialogs(path, confirm = false) {
  await app.evaluate(({ dialog }, { path, confirm }) => {
    globalThis.answers = []
    dialog.showSaveDialog = async () => {
      answers.push({ save: path })
      return { canceled: false, filePath: path }
    }
    dialog.showOpenDialog = async () => {
      answers.push('open')
      return { canceled: false, filePaths: [path] }
    }
    dialog.showMessageBox = async (...args) => {
      const { message, buttons, cancelId } = args.at(-1)
      answers.push({ message, buttons, confirm })
      const i = buttons.findIndex(item => /remove|移除/i.test(item))
      return { response: confirm && i >= 0 ? i : cancelId ?? 1, checkboxChecked: false }
    }
  }, { path, confirm })
}
async function until(check, timeout = 10000) {
  for (let i = 0; i < timeout / 100; ++i) {
    if (await check()) return
    await delay(100)
  }
  throw Error('No change: ' + check)
}
function folder(root) {
  const where = relative(dir, root)
  assert.ok(where && !isAbsolute(where) && !where.startsWith('..'))
  return join(root, 'tikz')
}
try {
  await dialogs(single)
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  editor = await webviewWith(page, 'TikZ · 离线绘图')
  const open = editor.getByRole('button', { name: 'Go to TikZ settings' })
  const waves = editor.locator('img[alt="WaveDrom"]:visible')
  const image = editor.locator('img[alt="TikZ"]:visible')
  await open.waitFor()
  assert.match(await editor.locator('body').innerText(), /Missing TikZ runtime/)
  assert.ok((await waves.first().evaluate(inspectWave)).ink > 500)
  await shot('missing')
  await open.click()
  settings = await webviewWith(page, 'Renderer types')
  let pack = settings.locator('.br-pack')
  await pack.waitFor({ timeout: 3000 })
  assert.match(await pack.innerText(), /TikZ runtime/)
  await settings.getByText('Download the TikZ runtime or import an offline package.', { exact: true }).waitFor()
  assert.ok(await pack.evaluate(el => el.closest('details')?.open))
  await shot('located')
  console.log('Located:', await pack.innerText())
  const download = pack.getByRole('button', { name: 'Download', exact: true })
  const ready = settings.getByText('Portable · Ready', { exact: true })
  const remove = pack.getByRole('button', { name: 'Remove', exact: true })
  let copied
  if (mobile) {
    await settings.getByText('Resources & migration', { exact: true }).click()
    const root = await settings.locator('.br-directory').textContent()
    console.log('Component folder', root)
    copied = join(folder(root), '0.4.0')
    cpSync(join(mobile, '0.4.0'), copied, { recursive: true })
  } else await download.click()
  await ready.waitFor({ timeout: 45000 })
  console.log('Download:', await pack.innerText())
  await remove.waitFor()
  await shot('installed')
  await page.keyboard.press('Control+w')
  async function painted(name) {
    await image.waitFor({ timeout: 12000 })
    await until(() => image.evaluate(el => el.complete && el.naturalWidth > 0))
    const result = await image.evaluate(inspectWave)
    console.log(name, result)
    assert.ok(result.labels.includes('采样幅度') && result.labels.includes('信号输出'))
    assert.ok(result.ink > 1000)
    assert.ok((await waves.first().evaluate(inspectWave)).ink > 500)
    await shot(name)
  }
  await painted('live')
  async function damage(directory) {
    const file = join(directory, 'styles.css')
    const bytes = readFileSync(file)
    bytes[0] ^= 1
    writeFileSync(file, bytes)
    await editor.getByText('Damaged TikZ runtime', { exact: true }).waitFor()
    assert.equal(await image.count(), 0)
    assert.ok((await waves.first().evaluate(inspectWave)).ink > 500)
    await shot('corrupt')
  }
  if (copied && versionsOnly) {
    await damage(copied)
    cpSync(join(mobile, '0.4.0', 'styles.css'), join(copied, 'styles.css'))
    await painted('repaired')
  }
  const manage = async () => {
    await page.keyboard.press('F8')
    settings = await webviewWith(page, 'Add-ons')
    await settings.getByText('Vsidian Block Renderers', { exact: true }).first().click()
    await settings.getByText('TikZ', { exact: true }).click()
    pack = settings.locator('.br-pack')
    await pack.waitFor()
    await settings.getByText('Resources & migration', { exact: true }).click()
  }
  const panel = () => settings.locator('.br-migration')
  const action = (name, target = panel()) => target.getByRole('button', { name, exact: true }).click()
  const root = async () => folder(await settings.locator('.br-directory').textContent())
  const version = () => pack.locator('select')
  const using = v => until(async () => (await pack.innerText()).includes(v + ' · In use'))
  const toggle = () => settings.getByLabel('Enable TikZ', { exact: true })
  const save = async (name, path) => {
    await dialogs(path)
    await action(name)
    await until(() => existsSync(path) && statSync(path).size > 6000000)
    await until(async () => (await panel().innerText()).includes('Done.'))
    console.log(name, statSync(path).size, 'bytes')
  }
  await manage()
  await using('0.4.0')
  const customSource = async version => {
    const select = panel().locator('select')
    await select.selectOption('custom')
    const address = panel().getByRole('textbox', { name: 'Custom HTTPS mirror URL' })
    await address.fill('http://invalid.example.org/')
    await action('Save')
    await panel().getByText(/Choose a source/).waitFor()
    await address.fill('https://github.com/JackVinati/tikzjax-next/releases/download/' + version + '/')
    await action('Save')
    await panel().getByText('Done.', { exact: true }).waitFor()
    await panel().scrollIntoViewIfNeeded()
    await shot('custom')
  }
  await customSource('0.4.0')
  if (!versionsOnly && !copyOnly) await save('Export current version as ZIP', single)
  await toggle().click()
  await settings.getByText('Off', { exact: true }).waitFor()
  if (mobile) cpSync(join(mobile, '0.3.0'), join(await root(), '0.3.0'), { recursive: true })
  else {
    await customSource('0.3.0')
    await version().selectOption({ index: 1 })
    await action('Download', pack)
  }
  await until(async () => /0\.3\.0 · (?:Installed|In use)/.test(await pack.innerText()), 45000)
  console.log('Two versions', await pack.innerText())
  if (!versionsOnly && !copyOnly) {
    await save('Export all versions as ZIP', all)
    assert.ok(statSync(all).size > 13000000)
    const damaged = join(archives, 'broken.zip')
    const data = readFileSync(single)
    data[4096] ^= 1
    writeFileSync(damaged, data)
    await dialogs(damaged)
    await action('Import ZIP')
    await panel().getByText('Invalid or incompatible ZIP.', { exact: true }).waitFor()
    await using('0.4.0')
    await shot('bad-zip')
  }
  await panel().scrollIntoViewIfNeeded()
  await shot('migration')
  await version().selectOption({ index: 1 })
  console.log('Selecting old version', await pack.innerText())
  if (!(await pack.innerText()).includes('0.3.0 · In use')) await action('Use version', pack)
  await using('0.3.0')
  await toggle().click()
  await pack.scrollIntoViewIfNeeded()
  await shot('version')
  await page.keyboard.press('Control+w')
  await painted('older')
  await manage()
  if (!versionsOnly) {
    await dialogs(custom)
    await action('Change')
    await until(async () => (await root()).toLowerCase().startsWith(custom.toLowerCase()))
    const target = await root()
    await until(async () => (await pack.innerText()).includes('0.4.0 · Not installed'))
    if (copyOnly) {
      cpSync(join(mobile, '0.4.0', 'main.js'), join(target, '0.4.0', 'main.js'))
      await until(async () => (await settings.locator('.br-types').innerText()).includes('Damaged TikZ runtime'))
      console.log('Incomplete:', await pack.innerText())
      cpSync(join(mobile, '0.4.0', 'styles.css'), join(target, '0.4.0', 'styles.css'))
    } else {
      await dialogs(single)
      await action('Import', pack)
    }
    await using('0.4.0')
    await page.keyboard.press('Control+w')
    await painted('import')
    await damage(join(target, '0.4.0'))
    await open.click()
    settings = await webviewWith(page, 'Renderer types')
    pack = settings.locator('.br-pack')
    await pack.waitFor()
    console.log('Corrupt:', await pack.innerText())
    await settings.getByText('Resources & migration', { exact: true }).click()
    if (copyOnly) cpSync(mobile, target, { recursive: true })
    else {
      await dialogs(all)
      await action('Import ZIP')
    }
    await until(async () => (await pack.innerText()).includes('In use'))
    console.log('Imported:', await pack.innerText())
  }
  for (const [confirm, count] of [[false, 2], [true, 1], [true, 0]]) {
    await dialogs(single, confirm)
    await action('Remove', pack)
    await until(async () => (await app.evaluate(() => answers.length)) > 0)
    const [dialog] = await app.evaluate(() => answers)
    assert.match(dialog.message, /Remove tikz 0\.[34]\.0/)
    assert.deepEqual(dialog.buttons, ['Remove', 'Cancel'])
    console.log('Dialog:', dialog)
    await until(async () => {
      const text = await pack.innerText()
      return text.includes('0.4.0') && (text.match(/ · (?:In use|Installed)/g) ?? []).length === count
    })
    console.log('Remaining:', await pack.innerText())
  }
  await settings.getByText('Missing TikZ runtime', { exact: true }).waitFor()
  assert.ok(await toggle().isChecked())
  await page.keyboard.press('Control+w')
  await open.waitFor()
  await shot('removed')
  if (!mobile) {
    await open.click()
    settings = await webviewWith(page, 'Renderer types')
    pack = settings.locator('.br-pack')
    await pack.waitFor()
    await toggle().click()
    await settings.getByText('Off', { exact: true }).waitFor()
    await settings.getByText('Resources & migration', { exact: true }).click()
    await customSource('0.4.0')
    await action('Download all')
    await until(async () => (await pack.innerText()).includes('0.4.0 · In use'), 45000)
    assert.ok(!await toggle().isChecked())
    await shot('prepared')
    console.log('Prepared:', await pack.innerText())
  }
} catch (error) {
  console.log('step failed', error)
  console.log('Dialogs', await app.evaluate(() => answers))
  await shot('failure')
  for (const frame of [editor, settings]) {
    if (frame && !frame.isDetached()) console.log((await frame.locator('body').innerText()).slice(-2000))
  }
  throw error
} finally {
  await app.close()
  clearTimeout(kill)
}
