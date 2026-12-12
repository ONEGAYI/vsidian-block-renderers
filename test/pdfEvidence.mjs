import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const poppler = (tool, ...args) => execFileSync(tool, args, { windowsHide: true, maxBuffer: 12000000 })

// mixed.md 各图的标识色与最低像素数。B 草稿才有洋红线。
const colors = {
  waveform: [191, 35, 124, 10],
  gate: [0, 148, 87, 100],
  mermaid: [99, 67, 186, 300],
  a: [232, 104, 25, 300],
  b: [27, 116, 207, 300],
  draft: [255, 0, 255, 100],
}

// 96 dpi、默认 100% 缩放。标题下的第二行是 en：至少有两条相隔约 20 px 的长横线。
// 样式丢失时，时钟变成黑三角，en 的高低电平消失；只看标题色或整图墨量发现不了。
function levels(pixels, width, caption) {
  const rows = []
  for (let y = caption + 40; y < caption + 85; y++) {
    let run = 0
    for (let x = 0; x < width; x++) {
      const j = (y * width + x) * 3
      run = Math.max(pixels[j], pixels[j + 1], pixels[j + 2]) < 200 ? run + 1 : 0
      if (run > 40) { rows.push(y); break }
    }
  }
  return rows.at(-1) - rows[0] > 12
}

function inspectPage(file, page, expected) {
  const ppm = poppler('pdftoppm', '-r', '96', '-singlefile', '-f', String(page), file)
  const header = ppm.subarray(0, 64).toString('ascii').match(/^P6\s+(\d+)\s+(\d+)\s+255\s/)
  const width = Number(header[1])
  const pixels = ppm.subarray(header[0].length)
  assert.equal(pixels.length, width * Number(header[2]) * 3)
  const counts = {}
  let caption
  for (const [name, [r, g, b, minimum]] of Object.entries(colors)) {
    let count = 0
    for (let j = 0; j < pixels.length; j += 3) {
      if (Math.abs(pixels[j] - r) < 6 && Math.abs(pixels[j + 1] - g) < 6 && Math.abs(pixels[j + 2] - b) < 6) {
        count++
        if (name === 'waveform') caption = Math.floor(j / 3 / width)
      }
    }
    counts[name] = count
    assert(expected.includes(name) ? count >= minimum : count === 0,
      file + ' p.' + page + ': ' + name + ' = ' + count + ' px, expected ' + expected.join(', '))
  }
  console.log('Page', page, counts)
  if (caption) assert(levels(pixels, width, caption), 'missing high and low waveform lines: ' + file)
}

// 原码也含颜色字符串，只有图形真正画在纸上才有对应色块。每页另存中等质量预览供人工复核。
export function inspectPdf(file, ...pages) {
  const info = poppler('pdfinfo', file).toString()
  assert.equal(Number(info.match(/^Pages:\s+(\d+)/m)[1]), pages.length, file)
  const content = poppler('pdftotext', '-enc', 'UTF-8', file, '-').toString().replace(/\s/g, '')
  poppler('pdftoppm', '-r', '84', '-jpeg', '-jpegopt', 'quality=74', file, file.slice(0, -4))
  console.log(file, content)
  assert.doesNotMatch(content, /signal:|definecolor|flowchart/)
  pages.forEach((expected, i) => inspectPage(file, i + 1, expected))
  return content
}
