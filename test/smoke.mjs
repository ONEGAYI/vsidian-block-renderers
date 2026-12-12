import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inspectWave } from './paint.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const note = readFileSync('examples/wavedrom/timing.md', 'utf8')
const timing = note.match(/```wavedrom[\s\S]*?```/)[0]
const mermaid = '```mermaid\ngraph LR\n  Write --> Read\n```'
const { app, page, dir } = await launchInstalled({
  'main.md': ['# Main', timing, mermaid, '![[ref.md]]', '[[ref]]', 'End'].join('\n\n'),
  'ref.md': '### Reference\n\n' + timing.replace('3C', 'B2'),
})
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 72 })

try {
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  const frame = await webviewWith(page, 'Main')
  const waves = frame.locator('img[alt="WaveDrom"]:visible')
  const mermaidSvg = frame.locator('svg:visible').filter({ hasText: 'Write' }).first()
  async function verifyMermaid() {
    await mermaidSvg.waitFor()
    assert.ok(await mermaidSvg.evaluate(svg =>
      svg.textContent.includes('Read') && [...svg.querySelectorAll('path')].some(path => path.getTotalLength() > 10)))
  }
  async function verifyWaves(mode, expected) {
    await waves.nth(expected.length - 1).waitFor()
    const paint = []
    for (let i = 0; i < expected.length; i++) {
      const wave = await waves.nth(i).evaluate(inspectWave)
      paint.push(wave)
      assert.ok(wave.ink > 500)
      for (const label of ['clk', 'valid', 'data', 'A5', ...expected[i]]) {
        assert.ok(wave.labels.includes(label), mode + ': missing ' + label)
      }
    }
    console.log(mode, paint)
    await verifyMermaid()
    await shot(mode)
  }
  await verifyWaves('live', [['3C'], ['B2']])

  // 编辑时只观察标准 DOM 的挂载与图片变化，不调用 Vsidian 测试钩子。
  const imageCount = await frame.evaluateHandle(() => {
    let added = 0
    const matches = 'img[alt="WaveDrom"][src*="%3E3C%3C"]'
    const observer = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(matches) || node.querySelector(matches))) added++
        }
      }
    })
    observer.observe(document.body, { subtree: true, childList: true })
    return () => { observer.disconnect(); return added }
  })
  await waves.first().hover()
  await frame.getByRole('button', { name: 'Edit source', exact: true }).first().click()
  await frame.getByText('```wavedrom', { exact: true }).first().waitFor()
  // 「编辑源码」会选中整段，先折叠到开头，再将光标移到第一行的左花括号后。
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  assert.equal(await frame.evaluate(() => getSelection().anchorNode.textContent.trim()), '{')
  await page.keyboard.insertText('"head":{"text":"edited"},')
  await frame.getByText('{"head":{"text":"edited"},', { exact: false }).first().waitFor()
  await shot('source')
  assert.equal(await imageCount.evaluate(stop => stop()), 0)
  console.log('source: no main waveform mounted during editing')
  await page.keyboard.press('Control+Home')
  await frame.locator('img[alt="WaveDrom"][src*="edited"]:visible').first().waitFor()
  await page.keyboard.press('Control+s')
  await verifyWaves('updated', [['3C', 'edited'], ['B2']])

  await page.keyboard.press('F6')
  await frame.getByRole('button', { name: 'Switch to live preview', exact: true }).waitFor()
  await verifyWaves('reading', [['3C', 'edited'], ['B2']])
  await frame.getByText('ref', { exact: true }).last().hover()
  await verifyWaves('hover', [['3C', 'edited'], ['B2'], ['B2']])

  await page.keyboard.press('Escape')
  await page.keyboard.press('F8')
  const settings = await webviewWith(page, 'Add-ons')
  await settings.getByText('Add-ons', { exact: true }).first().click()
  console.log(await settings.getByText(/Add-on API version/).textContent())
  await settings.getByRole('button', { name: 'Disable', exact: true }).click()
  await settings.getByRole('button', { name: 'Enable', exact: true }).waitFor()
  await page.keyboard.press('Control+w')
  await frame.getByText('wavedrom', { exact: true }).filter({ visible: true }).first().waitFor()
  assert.equal(await waves.count(), 0)
  assert.match(await frame.locator('body').innerText(), /"signal"/)
  await verifyMermaid()
  await shot('disabled')
  console.log('disabled: source and built-in Mermaid visible')
} catch (error) {
  await shot('failure')
  throw error
} finally {
  await app.close()
}
