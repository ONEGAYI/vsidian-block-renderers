// R00 的独立备选探针。仅接受审核过的上游源码路径、固定输入；不分发引擎。
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { csp, editor, inspect, origin } from './probe.mjs'

const cases = {
  chinese: '\\begin{tikzpicture}\\node[draw] (a) {采样幅度 $A(t)$};\\node[draw] (b) at (3,0) {信号输出};\\draw[->] (a) -- (b);\\end{tikzpicture}',
  missing: '\\input{unavailable-test-file.tex}',
  macro: '\\newcommand{\\level}{x^2+1}\\begin{tikzpicture}\\node[draw,circle] {$\\level$};\\end{tikzpicture}',
}

export async function probeNext(root) {
  const load = file => import(pathToFileURL(resolve(root, 'scripts', file)))
  const { buildWorker } = await load('engine-assets.mjs')
  const { buildStyles } = await load('gen-styles.mjs')
  const { source, assets } = await buildWorker(resolve(root))
  // 平台只允许资源域的字体，不能把 data: 添加到 font-src。
  const fontFiles = new Map()
  const css = buildStyles(resolve(root)).css.replace(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g, (_, bytes) => {
    const url = origin+'/font-'+fontFiles.size+'.woff2'
    fontFiles.set(url, Buffer.from(bytes, 'base64'))
    return url
  })
  const report = {
    workerBytes: Buffer.byteLength(source), payloadBytes: Buffer.byteLength(JSON.stringify(assets)),
    files: Object.keys(assets.files).length, unexpected: [], errors: [], samples: {},
  }
  const dir = 'out/next'
  await mkdir(dir, { recursive: true })
  const browser = await chromium.launch()
  try {
    const ctx = await browser.newContext({
      offline: true, serviceWorkers: 'block', viewport: {width: 510, height: 250}, deviceScaleFactor: 2,
    })
    const page = await ctx.newPage()
    report.offline = await page.goto('https://offline.invalid/').then(() => false,
      e => e.message.includes('ERR_INTERNET_DISCONNECTED'))
    page.on('pageerror', error => report.errors.push(error.message))
    page.on('console', message => {
      if (/Content Security Policy/i.test(message.text())) report.errors.push(message.text().slice(-160))
    })
    await ctx.route('**/*', route => {
      const url = route.request().url()
      if (url === editor) return route.fulfill({ contentType: 'text/html',
        body: '<meta charset="utf-8"><link rel="stylesheet" href="'+origin+'/styles.css"><style>body{margin:14px}section{padding:8px}svg{height:58px;width:auto;max-width:100%}</style><main></main>',
        headers: { 'Content-Security-Policy': csp } })
      if (url === origin+'/styles.css') return route.fulfill({ contentType: 'text/css', body: css })
      if (fontFiles.has(url)) return route.fulfill({contentType:'font/woff2',body:fontFiles.get(url),
        headers:{'Access-Control-Allow-Origin': new URL(editor).origin}})
      report.unexpected.push(url)
      return route.abort()
    })
    await page.goto(editor)
    report.samples = await page.evaluate(async ({source, assets, cases}) => {
      const blob = URL.createObjectURL(new Blob([source], {type:'text/javascript'}))
      const worker = new Worker(blob)
      try {
        async function send(request, types) {
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('worker timeout: '+request.type)), 12000)
            worker.onerror = e => { clearTimeout(timer); reject(new Error(e.message)) }
            worker.onmessage = ({ data }) => {
              if (types.includes(data.type) && data.id === request.id) {
                clearTimeout(timer)
                resolve(data)
              }
            }
            worker.postMessage(request)
          })
        }
        await send({ type:'boot', assets }, ['ready'])
        const results = {}
        let id = 0
        for (const [name, source] of Object.entries(cases)) {
          const msg = await send({type:'render', id:++id, source, options:{captureLog:true}}, ['ok','error'])
          results[name] = { status:msg.type, reason:msg.kind, message:msg.message }
          if (msg.type !== 'ok') continue
          const el = document.createElement('section')
          el.id = name
          // 仅限三个固定合成输入，解析 SVG；不在组件内处理用户内容。
          const svg = new DOMParser().parseFromString(msg.svg,'image/svg+xml').documentElement
          if (svg.localName !== 'svg' || svg.querySelector('script,foreignObject')) throw Error('bad SVG')
          el.append(document.importNode(svg, true))
          document.querySelector('main').append(el)
        }
        await document.fonts.ready
        return results
      } finally {
        worker.terminate()
        URL.revokeObjectURL(blob)
      }
    }, {source, assets, cases})
    report.fonts = await page.evaluate(async () => {
      await document.fonts.ready
      return [...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family)
    })
    for (const [id, sample] of Object.entries(report.samples)) {
      if (sample.status !== 'ok') continue
      const { ink, text } = await inspect(page.locator('#'+id))
      Object.assign(sample, { ink, text })
    }
    await page.screenshot({path:dir+'/page.jpg',quality:80,fullPage:true})
    return report
  } finally {
    await browser.close()
    await writeFile(dir+'/report.json',JSON.stringify(report,null,2))
  }
}
