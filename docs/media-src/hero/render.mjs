import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..')
const compUrl = pathToFileURL(resolve(here, 'hero.html')).href

const stillsOnly = process.argv.includes('--stills')
const outGif = resolve(repoRoot, 'docs/images/readme/hero.gif')
const outStills = resolve(here, 'stills.jpg')
const tmpDir = resolve(here, '.render-tmp')

// Linear-light 180° shutter integration directly in browser (uniform RGBA PNGs, fast!)
async function captureShutterFrame(page, t, dt, samples) {
  if (samples <= 1) {
    const dataUrl = await page.evaluate(async time => {
      await window.__seek(time)
      return document.getElementById('c').toDataURL('image/png')
    }, t)
    return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  }
  const dataUrl = await page.evaluate(async ({ t, dt, samples }) => {
    const src = document.getElementById('c')
    const w = src.width, h = src.height
    if (!window.__acc) {
      window.__acc = new Float32Array(w * h * 3)
      window.__out = document.createElement('canvas')
      window.__out.width = w
      window.__out.height = h
      window.__octx = window.__out.getContext('2d')
      window.__sctx = src.getContext('2d')
      // sRGB <-> linear LUTs for fast physical light integration
      window.__toLin = new Float32Array(256)
      for (let i = 0; i < 256; i++) {
        const v = i / 255
        window.__toLin[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
      }
      window.__toSrgb = new Uint8ClampedArray(4096)
      for (let i = 0; i < 4096; i++) {
        const v = i / 4095
        const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
        window.__toSrgb[i] = Math.round(Math.max(0, Math.min(1, s)) * 255)
      }
    }
    const acc = window.__acc
    acc.fill(0)
    const toLin = window.__toLin
    const toSrgb = window.__toSrgb
    const half = dt * 0.25 // 180-deg shutter = half frame interval centered on t
    for (let k = 0; k < samples; k++) {
      const tk = t - half + (2 * half) * ((k + 0.5) / samples)
      await window.__seek(tk)
      const data = window.__sctx.getImageData(0, 0, w, h).data
      for (let p = 0, q = 0; p < data.length; p += 4, q += 3) {
        acc[q]     += toLin[data[p]]
        acc[q + 1] += toLin[data[p + 1]]
        acc[q + 2] += toLin[data[p + 2]]
      }
    }
    const outImg = window.__octx.createImageData(w, h)
    const dst = outImg.data
    const inv = 4095 / samples
    for (let p = 0, q = 0; p < dst.length; p += 4, q += 3) {
      dst[p]     = toSrgb[Math.min(4095, Math.round(acc[q] * inv))]
      dst[p + 1] = toSrgb[Math.min(4095, Math.round(acc[q + 1] * inv))]
      dst[p + 2] = toSrgb[Math.min(4095, Math.round(acc[q + 2] * inv))]
      dst[p + 3] = 255
    }
    window.__octx.putImageData(outImg, 0, 0)
    return window.__out.toDataURL('image/png')
  }, { t, dt, samples })
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
}

async function renderStills(browser, page) {
  const times = [0.60, 1.55, 2.00, 3.00, 4.15, 5.10, 6.45, 7.20, 9.20]
  const tiles = []
  for (const t of times) {
    await page.evaluate(time => window.__seek(time), t)
    const b64 = await page.evaluate(() => document.getElementById('c').toDataURL('image/jpeg', 0.9))
    tiles.push({ t, b64 })
  }
  const sheet = await browser.newPage({ viewport: { width: 1860, height: 870 } })
  await sheet.setContent(`
    <body style="margin:0;padding:18px;background:#1d1917;font-family:Consolas,monospace;color:#f3ebe1">
      <div style="display:grid;grid-template-columns:repeat(3,600px);gap:12px">
        ${tiles.map(({ t, b64 }) => `
          <div style="position:relative">
            <img src="${b64}" style="width:600px;height:260px;display:block;border-radius:6px">
            <div style="position:absolute;left:8px;top:8px;background:rgba(29,25,23,.82);padding:2px 8px;border-radius:4px;font-size:12px">t = ${t.toFixed(2)}s</div>
          </div>
        `).join('')}
      </div>
    </body>
  `)
  await sheet.screenshot({ path: outStills, type: 'jpeg', quality: 82 })
  await sheet.close()
  console.log('Wrote contact sheet:', outStills, statSync(outStills).size, 'bytes')
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 520 }, deviceScaleFactor: 1 })
  await page.goto(compUrl, { waitUntil: 'load' })
  await page.evaluate(() => window.__ready)

  if (stillsOnly) {
    await renderStills(browser, page)
  } else {
    const meta = await page.evaluate(() => window.__meta)
    const totalFrames = Math.round(meta.dur * meta.fps)
    const dt = 1 / meta.fps
    rmSync(tmpDir, { recursive: true, force: true })
    mkdirSync(tmpDir, { recursive: true })
    mkdirSync(dirname(outGif), { recursive: true })

    let stillFrames = 0
    let blurredFrames = 0
    let totalCaptures = 0

    for (let i = 0; i < totalFrames; i++) {
      const t = i * dt
      const travel = await page.evaluate(([a, b]) => window.__motion(a, b), [Math.max(0, t - dt * 0.25), Math.min(meta.dur, t + dt * 0.25)])
      const samples = travel < 1.2 ? 1 : Math.min(10, Math.max(4, Math.ceil(travel / 5)))
      if (samples === 1) stillFrames++
      else blurredFrames++
      totalCaptures += samples
      const png = await captureShutterFrame(page, t, dt, samples)
      writeFileSync(resolve(tmpDir, `frame-${String(i).padStart(4, '0')}.png`), png)
    }
    console.log(`Rendered ${totalFrames} frames (${stillFrames} still, ${blurredFrames} shutter-blurred, ${totalCaptures} captures). Encoding GIF...`)

    const palette = resolve(tmpDir, 'palette.png')
    const inputPattern = resolve(tmpDir, 'frame-%04d.png')
    execFileSync('ffmpeg', [
      '-y', '-framerate', String(meta.fps), '-i', inputPattern,
      '-vf', 'format=rgba,scale=920:-1:flags=lanczos,palettegen=max_colors=160:stats_mode=diff',
      '-frames:v', '1', '-update', '1',
      palette,
    ], { stdio: 'inherit' })
    execFileSync('ffmpeg', [
      '-y', '-framerate', String(meta.fps), '-i', inputPattern, '-i', palette,
      '-lavfi', '[0:v]format=rgba,scale=920:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
      '-loop', '0',
      outGif,
    ], { stdio: 'inherit' })

    rmSync(tmpDir, { recursive: true, force: true })
    console.log('Wrote hero GIF:', outGif, (statSync(outGif).size / 1024).toFixed(1), 'KB')
  }
} finally {
  await browser.close()
}
