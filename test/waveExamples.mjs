import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 无头测试和双 VSIX 实装都消费样例里的原围栏，按图核对文字、结构与像素。
function blocks(name) {
  const note = readFileSync('examples/wavedrom/' + name + '.md', 'utf8')
  return [...note.matchAll(/```(wavedrom|wavejson)\r?\n([\s\S]*?)\r?\n```/g)]
    .map(([fence, language, code]) => ({ fence, language, code }))
}

const [timing, frame, invalid] = blocks('timing')
const [register, counter] = blocks('register')
const [logic, adder] = blocks('logic')

export { invalid }
export const examples = [
  { ...timing, labels: ['clk', 'valid', 'data', 'A5', '3C'] },
  { ...frame, labels: ['clk', 'tx', 'Start', 'Data', 'Stop'], scroll: true },
  { ...register, labels: ['DATA', 'MODE', 'EN', 'R/W', 'R', '0', '7', '8', '14', '15'], bits: 16 },
  { ...counter, labels: ['COUNT', 'SRC', 'FLAG', 'TAG', '0', '15', '16', '31'], bits: 32 },
  { ...logic, labels: ['A', 'B', 'C', 'Y'], wires: 5 },
  { ...adder, labels: ['A', 'B', 'SUM', 'CARRY'], wires: 6 },
]

export function verifyPaint(example, paint) {
  for (const label of example.labels) assert.ok(paint.labels.includes(label), '缺少 ' + label)
  assert.ok(paint.ink > 200, '图中应有笔画')
  assert.ok(paint.opaque, '默认配色不能将黑色笔画直接画在深色笔记上')
  if (example.scroll) assert.ok(paint.scrollable, '长波形应横滚')
  if (example.bits) assert.ok(paint.lines >= example.bits, '位域刻度和边框')
  if (example.wires) {
    assert.equal(paint.gates, 2)
    assert.equal(paint.wires, example.wires)
  }
}
