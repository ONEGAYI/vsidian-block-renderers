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
