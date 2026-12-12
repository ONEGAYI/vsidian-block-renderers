import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { probe } from './probe.mjs'

const result = await probe()

test('只取本地资源，未放宽 CSP，Blob Worker 载入了 WASM 和格式快照', async () => {
  assert.equal(result.offline, true)
  assert.deepEqual(result.denied, [])
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.workers, ['blob:'])
  const inventory = JSON.parse(await readFile('out/inventory.json', 'utf8'))
  assert.deepEqual(inventory.filter(file => !file.used), [])
  for (const font of ['cmmi10', 'cmr7', 'cmr10', 'cmbx10', 'Noto Sans SC Variable']) {
    assert.ok(result.fonts.includes(font), font)
  }
  for (const path of [
    '/tex.wasm.gz', '/core.dump.gz', '/run-tex.js',
    '/fonts/cmmi10.woff2', '/fonts/cmr7.woff2', '/fonts/cmr10.woff2', '/fonts/cmbx10.woff2',
    '/tex_files/pgflibraryarrows.meta.code.tex.gz',
  ]) {
    assert.ok(result.loaded.includes(path), path)
  }
})

for (const [id, labels] of Object.entries({
  timing: ['clk', 'data', 'A', 'B'],
  register: ['DATA', 'MODE', 'EN'],
  logic: ['A', 'B', 'C', 'Y'],
  math: ['x', '2', '+', '1'],
  macro: ['IN', 'OUT'],
  cjk: ['中文'],
})) {
  test(id + '：有实际笔画，标签无缺失', () => {
    const drawing = result.drawings[id]
    assert.equal(drawing.status, 'svg')
    assert.ok(drawing.ink > 40, JSON.stringify(drawing))
    // 此版 dvi2html 的这几个 Computer Modern 字形放在 U+F000 + ASCII 位置。
    const actual = drawing.text.replace(/[\uf020-\uf07e]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xf000))
    for (const label of labels) {
      assert.ok(actual.includes(label), JSON.stringify(drawing))
    }
  })
}

test('原生中文对照：失败在 inputenc 的 U+4E2D，未产出 DVI', async () => {
  assert.equal(result.drawings.chinese.status, 'missing')
  const log = await readFile('out/console.log', 'utf8')
  assert.match(log, /chinese: TikZJax: TeX did not produce input\.dvi/)
  assert.match(log, /inputenc Error: Unicode character .*U\+4E2D/)
})

test('原版加载器对照：二次导入 Blob 失败，未进入 WASM 编译', async () => {
  const stock = await probe({ stock: true })
  assert.equal(stock.offline, true)
  assert.deepEqual(stock.denied, [])
  assert.match(stock.errors.join('\n'), /importScripts.*blob:/)
  assert.ok(!stock.loaded.includes('/tex.wasm.gz'))
  assert.equal(stock.drawings.math.status, 'missing')
})
