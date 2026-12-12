import assert from 'node:assert/strict'
import { join } from 'node:path'
import { inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const block = (lang, name) => ['```' + lang, JSON.stringify({ signal: [{ name, wave: '0101' }] }), '```'].join('\n')
const note = ['# Demo', block('WaVeJsOn', 'original'), block('cLoCk', 'custom'), block('JSON', 'json')].join('\n\n')
const light = process.argv.includes('--light')
const theme = light ? 'Default Light Modern' : 'Default Dark Modern'
const { app, page, dir } = await launchInstalled({ 'render.md': note }, { theme })
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 72 })
let settings

try {
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  const editor = await webviewWith(page, 'Demo')
  const waves = editor.locator('img[alt="WaveDrom"]:visible')
  async function paint(name) {
    await waves.first().waitFor()
    const wave = await waves.first().evaluate(inspectWave)
    assert.ok(wave.labels.includes(name), JSON.stringify(wave))
    assert.equal(await waves.count(), 1)
    assert.ok(wave.ink > 100)
    console.log(name, wave)
    await shot(name)
  }
  await paint('original')
  async function open() {
    await page.keyboard.press('F8')
    settings = await webviewWith(page, 'Add-ons')
    await settings.getByText('Vsidian Block Renderers', { exact: true }).first().click()
    await settings.getByText('Renderer types', { exact: true }).waitFor()
  }
  const row = name => settings.locator('details').filter({ has: settings.getByText(name, { exact: true }) })
  const wave = () => row('WaveDrom')
  const tikz = () => row('TikZ')
  const button = name => wave().getByRole('button', { name, exact: true })
  const input = () => wave().getByRole('textbox')
  const toggle = () => wave().getByLabel('Enable WaveDrom', { exact: true })
  const expand = async () => {
    await wave().getByText('WaveDrom', { exact: true }).click()
    await input().waitFor()
  }
  await open()
  async function captureSettings(name) {
    const area = settings.locator('.br-types')
    await area.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const layout = await area.evaluate(el => {
      const box = el.getBoundingClientRect()
      const heading = el.querySelector('h3').getBoundingClientRect()
      const input = el.querySelector('input[type=text]').getBoundingClientRect()
      return {
        width: box.width, background: getComputedStyle(el).backgroundColor,
        heading: heading.width, overflow: el.scrollWidth - el.clientWidth, input: input.width,
      }
    })
    console.log(name, layout)
    assert.ok(Math.abs(layout.width - layout.heading - 2) < 1)
    assert.equal(layout.overflow, 0)
    assert.ok(layout.input > 70)
    await shot(name)
  }
  if (light) {
    await settings.getByText('General', { exact: true }).first().click()
    await settings.locator('select').filter({ hasText: '简体中文' }).selectOption('zh-cn')
    await settings.getByText('常规', { exact: true }).first().waitFor()
    await settings.getByText('Vsidian Block Renderers', { exact: true }).first().click()
    await settings.getByText('渲染类型', { exact: true }).waitFor()
    await tikz().getByText('TikZ', { exact: true }).click()
    await tikz().getByRole('textbox').fill('WAVEJSON')
    await tikz().getByRole('textbox').press('Enter')
    await tikz().getByText('该标识已被另一种渲染类型使用。', { exact: true }).waitFor()
    await expand()
    await wave().getByText('已内置', { exact: true }).first().waitFor()
    const window = await app.browserWindow(page)
    await window.evaluate(win => { win.unmaximize(); win.setSize(740, 760) })
    await captureSettings('light-zh')
    await tikz().getByText('便携导言区', { exact: true }).click()
    const preamble = tikz().getByRole('textbox', { name: '便携导言区', exact: true })
    await preamble.fill('\\newcommand{\\LabLabel}{用户线路}')
    await preamble.evaluate(el => el.scrollIntoView({ block: 'center' }))
    assert.equal(await settings.locator('.br-types').evaluate(el => el.scrollWidth - el.clientWidth), 0)
    await shot('preamble-zh')
    await settings.getByText('资源与迁移', { exact: true }).click()
    const files = settings.locator('.br-migration')
    await files.getByRole('button', { name: '下载全部' }).waitFor()
    await files.scrollIntoViewIfNeeded()
    assert.equal(await files.evaluate(el => el.scrollWidth - el.clientWidth), 0)
    await shot('migration-zh')
  } else {
    await page.keyboard.press('Control+b')
    assert.ok(await toggle().isChecked())
    await toggle().click()
    await wave().getByText('Off', { exact: true }).waitFor()
    assert.equal(await wave().evaluate(node => node.open), false)
    assert.ok(await tikz().getByLabel('Enable TikZ', { exact: true }).isChecked())
    await expand()
    await wave().getByText('WaveDrom engine', { exact: true }).waitFor()
    console.log(await wave().innerText())
    for (const [alias, problem] of [[' ', 'Enter an alias.'], ['WaVeJsOn', 'This tag is already in use.'],
      ['TIKZJAX', 'Another renderer uses this tag.'], ['JSON', 'Reserved for standard code blocks.']]) {
      await input().fill(alias)
      await button('Add').click()
      await wave().getByText(problem, { exact: true }).waitFor()
    }
    await shot('conflicts')
    await button('Remove alias wavejson').click()
    await button('Remove alias wavejson').waitFor({ state: 'detached' })
    await input().fill('Clock')
    await input().press('Enter')
    await button('Remove alias Clock').waitFor()
    await toggle().click()
    await wave().getByText('Built in', { exact: true }).first().waitFor()
    assert.ok(await input().isVisible())
    await captureSettings('types')
    await page.keyboard.press('Control+w')
    await paint('custom')
    await open()
    await settings.getByText('Current workspace', { exact: true }).first().click()
    await expand()
    await toggle().click()
    await button('Inherit switch').waitFor()
    await button('Inherit switch').scrollIntoViewIfNeeded()
    await shot('workspace')
    await page.keyboard.press('Control+w')
    await waves.first().waitFor({ state: 'hidden' })
    assert.match(await editor.locator('body').innerText(), /"custom"/)
    await shot('off')
    await open()
    await settings.getByText('User default', { exact: true }).first().click()
    await expand()
    await wave().getByText('Switch overridden in workspace', { exact: true }).waitFor()
    assert.ok(await toggle().isChecked())
    await settings.getByText('Current workspace', { exact: true }).first().click()
    await button('Inherit switch').click()
    await button('Inherit switch').waitFor({ state: 'hidden' })
    assert.ok(await toggle().isChecked())
    await page.keyboard.press('Control+w')
    await paint('custom')
    // 保持类型开启，单独更新别名，不重开笔记。
    await open()
    await expand()
    await button('Remove alias Clock').click()
    await button('Remove alias Clock').waitFor({ state: 'detached' })
    await input().fill('WaveJson')
    await input().press('Enter')
    await button('Remove alias WaveJson').waitFor()
    await page.keyboard.press('Control+w')
    await paint('original')
  }
} catch (error) {
  await shot('failure')
  if (settings && !settings.isDetached()) console.log(await settings.locator('body').innerText())
  throw error
} finally {
  await app.close()
}
