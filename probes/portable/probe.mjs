import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'

export const editor = 'https://editor.invalid/'
export const origin = 'https://resources.invalid'
// Vsidian aa19c02 · 编辑器 CSP；编辑器与本地资源分域。
export const csp = [
  "default-src 'none'",
  'img-src ' + origin + ' https: data:',
  "script-src " + origin + " 'nonce-b2ZmbGluZQ==' 'wasm-unsafe-eval'",
  "style-src " + origin + " 'unsafe-inline' https:",
  'font-src ' + origin + ' https:',
  'connect-src ' + origin,
  'worker-src blob:',
  'frame-src ' + origin + ' https:',
  'media-src ' + origin + ' https:',
].join('; ')

async function resources(stock) {
  const files = new Map()
  for (const file of ['wavedrom.min.js', 'skins/default.js']) {
    files.set('/' + file, 'node_modules/wavedrom/' + file)
  }
  const cjk = 'node_modules/@fontsource-variable/noto-sans-sc/'
  files.set('/cjk/index.css', cjk + 'index.css')
  for (const file of ['noto-sans-sc-118-wght-normal.woff2', 'noto-sans-sc-119-wght-normal.woff2']) {
    files.set('/cjk/files/' + file, cjk + 'files/' + file)
  }
  const root = 'node_modules/@rod2ik/tikzjax/dist/'
  for (const file of [
    'run-tex.js', 'tex.wasm.gz', 'core.dump.gz',
    'tex_files/l3backend-dvips.def.gz',
    'tex_files/tikzlibraryarrows.meta.code.tex.gz',
    'tex_files/pgflibraryarrows.meta.code.tex.gz',
    'fonts.min.css', 'fonts/cmmi10.woff2', 'fonts/cmr7.woff2', 'fonts/cmr10.woff2', 'fonts/cmbx10.woff2',
  ]) {
    files.set('/' + file, root + file)
  }
  if (stock) {
    files.set('/tikzjax.min.js', root + 'tikzjax.min.js')
    files.set('/assets/broken-image.svg', root + 'assets/broken-image.svg')
  } else {
    const { metafile } = await build({
      entryPoints: ['single-worker.js'], bundle: true, minify: true, metafile: true, outfile: 'out/single.js',
    })
    await writeFile('out/bundle.json', JSON.stringify(metafile, null, 2))
    files.set('/single.js', 'out/single.js')
  }
  return files
}

export async function inspect(section) {
  const svg = section.locator('svg:not(.tikzjax-broken-image)').first()
  if (!(await svg.isVisible())) return { status: 'missing' }

  // 对浏览器实际绘制的截图计深色像素，不将 SVG 节点或错误占位图算作成功。
  const png = await svg.screenshot()
  const ink = await svg.evaluate(async (_, base64) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] + pixels[i + 1] + pixels[i + 2] < 480) count++
    }
    return count
  }, png.toString('base64'))
  const text = await svg.locator('text').allTextContents()
  return { status: 'svg', ink, text: text.join('').replace(/\s/g, '') }
}

export async function probe({ stock = false } = {}) {
  const out = stock ? 'out/stock/' : 'out/'
  await mkdir(out, { recursive: true })
  const files = await resources(stock)
  const html = await readFile('probe.html', 'utf8')
  const browser = await chromium.launch()
  let page
  const report = {
    node: process.version, platform: process.platform, chromium: browser.version(),
    loaded: [], workers: [], denied: [], errors: [], drawings: {},
  }
  const log = []
  try {
    const context = await browser.newContext({
      offline: true, serviceWorkers: 'block',
      viewport: { width: 640, height: 760 }, deviceScaleFactor: 2,
    })
    // route.fulfill 后 Chromium 可能把 navigator.onLine 报为 true；
    // 先用没有匹配路由的空请求验证网络栈确实离线。
    const control = await context.newPage()
    try {
      await control.goto('https://offline.invalid/')
    } catch (error) {
      report.offline = error.message.includes('net::ERR_INTERNET_DISCONNECTED')
    }
    await control.close()
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.href === editor) {
        return route.fulfill({
          body: stock ? html : html.replace('/tikzjax.min.js', '/single.js'),
          contentType: 'text/html',
          headers: { 'Content-Security-Policy': csp },
        })
      }
      const path = url.origin === origin && files.get(url.pathname)
      if (!path) {
        report.denied.push(url.href)
        return route.abort()
      }
      report.loaded.push(url.pathname)
      return route.fulfill({ path, headers: { 'Access-Control-Allow-Origin': new URL(editor).origin } })
    })
    page = await context.newPage()
    page.on('worker', worker => report.workers.push(new URL(worker.url()).protocol))
    page.on('pageerror', error => report.errors.push(error.message))
    page.on('console', message => {
      log.push(message.type() + ': ' + message.text())
      if (/Content Security Policy/i.test(message.text())) report.errors.push(message.text())
    })
    await page.goto(editor)
    await page.waitForFunction(() => ['math', 'macro', 'chinese', 'cjk'].every(id => {
      const wrapper = document.getElementById(id)
      return wrapper.dataset.ready || wrapper.querySelector('.tikzjax-broken-image')
    }), null, { timeout: 65000 })
    report.fonts = await page.evaluate(async () => {
      await document.fonts.ready
      return [...document.fonts].filter(face => face.status === 'loaded').map(face => face.family)
    })
    for (const section of await page.locator('section').all()) {
      const id = await section.getAttribute('id')
      report.drawings[id] = await inspect(section)
    }
    const inventory = []
    for (const [url, path] of files) {
      inventory.push({ path, bytes: (await stat(path)).size, used: report.loaded.includes(url) })
    }
    await writeFile(out + 'inventory.json', JSON.stringify(inventory, null, 2))
    return report
  } finally {
    try {
      await writeFile(out + 'console.log', log.join('\n'))
      await writeFile(out + 'report.json', JSON.stringify(report, null, 2))
      if (page) await page.screenshot({ path: out + 'page.jpg', quality: 76, fullPage: true, scale: 'css' })
    } finally {
      await browser.close()
    }
  }
}
