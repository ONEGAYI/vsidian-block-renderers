import type { Engine } from './runtime'
import { inputOrigin, type TikzInput, type Origin } from './tikzInput.mjs'

export interface TexFailure {
  message: string
  log: string[]
  origin?: Origin
}

// 每个 Worker 独占一个 WASM 堆。由页面串行调度，单图完成、取消或超时即销毁。
export function compile(engine: Engine, input: TikzInput, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted || input.kind === 'document') return reject()
    const url = URL.createObjectURL(new Blob([engine.worker], { type: 'text/javascript' }))
    let worker: Worker
    try {
      worker = new Worker(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    const abort = () => finish()
    const timer = setTimeout(() => finish(undefined, 'timeout'), 12000)
    function finish(svg?: string, reason?: 'timeout' | TexFailure) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
      if (svg) resolve(svg)
      else reject(reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = e => { e.preventDefault(); finish() }
    worker.onmessageerror = abort
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        worker.postMessage({ type: 'render', id: 1, source: input.source, options: { wrap: 'never', captureLog: true } })
      } else if (data.type === 'error' || data.type === 'ok' && data.firstError) {
        // nonstopmode 可能带着宏包错误给出缺了一部分的 SVG，不能当作成功。
        finish(undefined, {
          message: data.firstError ?? data.message,
          log: data.log,
          origin: data.bodyLine ? inputOrigin(input, data.line, data.bodyLine) : undefined,
        })
      } else if (data.type === 'ok' && data.id === 1) finish(data.svg)
    }
    try {
      worker.postMessage({ type: 'boot', assets: engine.assets })
    } catch {
      finish()
    }
  })
}

const namespace = 'http://www.w3.org/2000/svg'
const elements = new Set(('svg g defs path rect circle ellipse line polyline polygon text tspan ' +
  'linearGradient radialGradient stop clipPath pattern marker').split(' '))
const attributes = new Set(('version viewBox width height preserveAspectRatio id transform x y x1 y1 x2 y2 ' +
  'cx cy r rx ry d points dx dy rotate textLength lengthAdjust text-anchor alignment-baseline dominant-baseline ' +
  'font-family font-size font-weight font-style stroke stroke-width stroke-dasharray stroke-dashoffset ' +
  'stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity fill fill-rule fill-opacity opacity color ' +
  'gradientTransform gradientUnits offset stop-color stop-opacity clip-path clip-rule clipPathUnits ' +
  'patternUnits patternTransform patternContentUnits markerWidth markerHeight marker-end orient refX refY').split(' '))

// dvisvgm 的 raw special 能写任意 XML。只接受静态绘制子集，拒绝脚本、外部资源、
// 未识别的命名空间和 CSS；即使通过检查也只作独立图片，不插入页面 DOM。
function safeValue(value: string) {
  return !/[\\/'";:{}]/.test(value) && !value
    .replace(/url\(#[\w.-]+\)/g, '')
    .replace(/(?:rgb|rgba|matrix|translate|rotate|scale|skewX|skewY)\([0-9.,%+eE\s-]+\)/g, '')
    .includes('(')
}

export function portableImage(svg: string, fonts: Engine['fonts']): string {
  if (svg.length > 4_000_000 || /<!|<\?/.test(svg)) throw Error()
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg') throw Error()
  const used = new Set<string>()
  for (const element of doc.querySelectorAll('*')) {
    if (element.namespaceURI !== namespace || element.prefix || !elements.has(element.localName)) throw Error()
    for (const attr of element.attributes) {
      if (attr.name === 'xmlns' && attr.value === namespace) continue
      if (attr.name === 'xmlns:xlink' && attr.value === 'http://www.w3.org/1999/xlink') continue
      if (!attributes.has(attr.name) || !safeValue(attr.value)) throw Error()
      if (attr.name === 'font-family' && Object.hasOwn(fonts, attr.value)) used.add(attr.value)
    }
  }
  // 只把本图用到的锁版 WOFF2 写进 SVG 图片文档；不放宽编辑器 font-src。
  if (used.size) {
    const style = doc.createElementNS(namespace, 'style')
    style.textContent = Array.from(used, name =>
      '@font-face{font-family:' + name + ';src:url(data:font/woff2;base64,' + fonts[name] + ') format("woff2")}').join('')
    root.prepend(style)
  }
  const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (!box || box.length !== 4 || !box.every(Number.isFinite) || box.slice(2).some(n => n <= 0 || n > 16384)) throw Error()
  // 原始颜色配白底。按 TeX 坐标扩大显示，给描边留边，防止紧贴边界被裁掉。
  const [x, y, w, h] = box
  const scale = Math.min(2, 4096 / Math.max(w + 12, h + 12))
  root.setAttribute('viewBox', [x - 6, y - 6, w + 12, h + 12].join(' '))
  root.setAttribute('width', String(Math.ceil((w + 12) * scale)))
  root.setAttribute('height', String(Math.ceil((h + 12) * scale)))
  return new XMLSerializer().serializeToString(root)
}
