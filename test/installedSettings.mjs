import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const block = (lang, name) => ['```' + lang, JSON.stringify({ signal: [{ name, wave: '0101' }] }), '```'].join('\n')
const note = ['# Demo', block('WaVeJsOn', 'original'), block('cLoCk', 'custom'), block('JSON', 'json')].join('\n\n')
const light = process.argv.includes('--light')
const theme = light ? 'Default Light Modern' : 'Default Dark Modern'
// 只供 Windows 配置窗识别：两份同名占位文件、零个转换器，无保存或执行。
function candidates(dir) {
  const bins = ['2024', '2025'].map(year => {
    const bin = join(dir, 'TeX Live', year, 'bin', 'windows')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'xelatex.exe'), 'not executable')
    return bin
  })
  return [...bins, join(process.env.SystemRoot, 'System32'), process.env.SystemRoot].join(';')
}
const testPath = light && process.platform === 'win32' ? candidates : undefined
const { app, page, dir } = await launchInstalled({ 'render.md': note }, { theme, testPath })
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 72, scale: 'css' })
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
      const heading = el.querySelector('.br-heading').getBoundingClientRect()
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
    const manage = settings.getByRole('button', { name: '管理权限', exact: true })
    if (await manage.count()) {
      await manage.scrollIntoViewIfNeeded()
      await shot('permissions-zh')
    }
    if (testPath) {
      const system = tikz().getByRole('radio', { name: '系统 LaTeX', exact: true })
      const click = name => settings.getByRole('button', { name, exact: true }).click()
      await settings.getByText('当前工作区', { exact: true }).first().click()
      await system.check()
      await tikz().getByText('请配置 XeLaTeX 路径', { exact: true }).waitFor()
      await window.evaluate(win => { win.setSize(740, 1390) })
      await system.evaluate(el => el.scrollIntoView({ block: 'center' }))
      assert.equal(await settings.locator('.br-types').evaluate(el => el.scrollWidth - el.clientWidth), 0)
      await shot('system-zh')
      const configure = tikz().getByRole('button', { name: '配置', exact: true })
      const path = tool => settings.getByRole('textbox', { name: tool + ' 的完整路径' })
      await configure.first().click()
      await click('自动识别')
      await settings.getByText('请选择一个安装位置').waitFor()
      assert.equal(await path('xelatex').inputValue(), '')
      const expected = year => join(dir, 'TeX Live', year, 'bin', 'windows', 'xelatex.exe')
      for (const year of ['2024', '2025']) {
        assert.ok((await settings.locator('body').innerText()).includes('安装目录版本：' + year + '\n' + expected(year)))
      }
      await shot('candidates')
      await settings.getByText(expected('2024')).click()
      assert.equal(await path('xelatex').inputValue(), expected('2024'))
      await click('取消')
      await configure.last().click()
      const manual = join(dir, 'target', 'dvisvgm.exe')
      await path('dvisvgm').fill(manual)
      await click('自动识别')
      await settings.getByText('未找到程序，请手动填写路径。').waitFor()
      assert.equal(await path('dvisvgm').inputValue(), manual)
      await shot('manual')
      await click('取消')
      assert.equal(await tikz().getByText('未配置', { exact: true }).count(), 2)
      await click('引擎恢复用户默认')
      await settings.getByRole('button', { name: '引擎恢复用户默认' }).waitFor({ state: 'hidden' })
      assert.ok(!await system.isChecked())
      await settings.getByText('用户默认', { exact: true }).first().click()
    }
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
      ['TIKZJAX', 'Another renderer uses this tag.'], ['JSON', 'Reserved language tag (latex, tex, json, mermaid); cannot be used as an alias.']]) {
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
    await button('Reset switch to user default').waitFor()
    await button('Reset switch to user default').scrollIntoViewIfNeeded()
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
    await button('Reset switch to user default').click()
    await button('Reset switch to user default').waitFor({ state: 'hidden' })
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
