import assert from 'node:assert/strict'
import { join } from 'node:path'
import { inspectWave } from './paint.mjs'
import { examples, invalid, verifyPaint } from './waveExamples.mjs'
import { launchInstalled, webviewWith } from './vscode.mjs'

const fences = examples.map(example => example.fence)
fences.splice(2, 0, invalid.fence)
const note = ['# WaveDrom samples', ...fences].join('\n\n')
const { app, page, dir } = await launchInstalled({ 'samples.md': note })
const shot = name => page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg', quality: 75, scale: 'css' })

try {
  const window = await app.browserWindow(page)
  // 诊断区加入详细日志后，原来的视口容不下最后一张按需加载的半加器。
  await window.evaluate(win => { win.unmaximize(); win.setSize(1170, 1430) })
  await page.locator('[aria-label*="Vsidian"]').first().waitFor()
  await page.keyboard.press('F7')
  const editor = await webviewWith(page, 'WaveDrom samples')
  const images = editor.locator('img[alt="WaveDrom"]:visible')
  for (const mode of ['live', 'reading']) {
    if (mode === 'reading') {
      await page.keyboard.press('F6')
      await editor.getByRole('button', { name: 'Switch to live preview', exact: true }).waitFor()
    }
    const message = editor.getByText(/WaveDrom: .*JSON5.*expressions/).filter({ visible: true })
    await message.waitFor()
    const source = editor.locator('pre:visible').filter({ hasText: invalid.code })
    assert.equal((await source.innerText()).trim(), invalid.code)
    console.log(mode, await message.innerText(), invalid.code)
    await images.nth(examples.length - 1).waitFor()
    assert.equal(await images.count(), examples.length)
    for (const [i, example] of examples.entries()) {
      const image = images.nth(i)
      const paint = await image.evaluate(inspectWave)
      console.log(mode, paint)
      verifyPaint(example, paint)
      if (example.scroll) {
        if (mode === 'live') await shot('start')
        await image.hover({ position: { x: 120, y: 30 } })
        await page.mouse.wheel(3000, 0)
        const { offset, max } = await image.evaluate(async img => {
          const view = img.parentElement
          const max = view.scrollWidth - view.clientWidth
          const end = performance.now() + 2000
          while (view.scrollLeft < max - 1 && performance.now() < end) {
            await new Promise(resolve => requestAnimationFrame(resolve))
          }
          return { offset: view.scrollLeft, max }
        })
        console.log(mode, 'horizontal scroll', offset, '/', max)
        assert.ok(offset >= max - 1)
      }
    }
    await shot(mode)
  }
} catch (error) {
  await shot('failure')
  throw error
} finally {
  await app.close()
}
