// 长日志展开后，错误本身应在滚动区内可见。
export function errorInView() {
  const node = [...document.querySelectorAll('details[open] span')]
    .find(el => el.textContent === 'Undefined control sequence.')
  if (!node) return false
  const body = node.parentElement.getBoundingClientRect()
  const line = node.getBoundingClientRect()
  return line.top >= body.top && line.bottom <= body.bottom
}

// 供纯页面和已安装扩展共用。每次从浏览器实际解码的图片取标签和像素。
export async function inspectWave(img) {
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let ink = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] && pixels[i] + pixels[i + 1] + pixels[i + 2] < 480) ink++
  }
  const viewport = img.parentElement
  const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(',')[1]), 'image/svg+xml')
  return {
    labels: Array.from(svg.querySelectorAll('text'), node => node.textContent),
    opaque: pixels[3] === 255,
    lines: svg.querySelectorAll('line').length,
    gates: svg.querySelectorAll('path.gate').length,
    wires: svg.querySelectorAll('path.wire').length,
    ink,
    scrollable: viewport.scrollWidth > viewport.clientWidth && getComputedStyle(viewport).overflowX === 'auto',
  }
}

// 同时检查解码后的实际色值和正文中的 CSS 尺寸；深色底本身不能算笔画。
export async function displayPaint(img) {
  if (!img.complete) await Promise.race([
    img.decode(), new Promise((_, reject) => setTimeout(() => reject(Error('Image decode timeout')), 5000)),
  ])
  if (!img.naturalWidth) throw new Error('The diagram did not decode')
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let ink = 0, orange = 0
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    if (Math.abs(r + g + b - data[0] - data[1] - data[2]) > 300) ink++
    if (Math.abs(r - 230) + Math.abs(g - 102) + Math.abs(b - 25) < 5) orange++
  }
  const view = img.parentElement
  const { width, height } = img.getBoundingClientRect()
  return {
    width, height, naturalWidth: canvas.width, naturalHeight: canvas.height, column: view.clientWidth,
    background: [...data.slice(0, 4)], ink, orange, overflow: view.scrollWidth - view.clientWidth,
  }
}
