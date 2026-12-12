import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareTikz, inputOrigin, systemDocument } from '../src/tikzInput.mts'
import { drawings, documentSource } from './inputSamples.mjs'
import { withTikzAppearance } from '../src/appearance.mts'

test('设置默认笔色的行只算生成行，原始配色不注入声明', () => {
  for (const sample of [drawings[0].source, documentSource]) {
    const plain = prepareTikz(sample, '\\def\\Author{Ada}')
    assert.equal(withTikzAppearance(plain, 'original'), plain)
    for (const palette of ['dark', 'light']) {
      const result = withTikzAppearance(plain, palette)
      assert.deepEqual(inputOrigin(result, 1), { kind: 'generated' })
      assert.ok(result.source.endsWith('\n' + plain.source))
      assert.deepEqual(result.origins.slice(1), plain.origins)
      const sys = systemDocument(result)
      assert.equal(sys.origins.length, sys.source.split('\n').length)
      assert.deepEqual(sys.origins.slice(-plain.origins.length), plain.origins)
    }
  }
})

test('系统片段加类、字体和驱动；完整文档只加四行驱动，不覆盖自己的导言和行号', () => {
  for (const sample of [...drawings.map(d => d.source), documentSource]) {
    const input = systemDocument(prepareTikz(sample, '\\def\\Stamp{123}'))
    assert.ok(input.source.startsWith('\\def\\pgfsysdriver{pgfsys-dvisvgm.def}\n'))
    assert.match(input.source, /dvisvgm:img/)
    for (const token of ['\\documentclass', '\\begin{document}', '\\begin{tikzpicture}']) {
      assert.equal(input.source.split(token).length, 2, sample)
    }
    const text = input.source.split('\n')
    assert.equal(text.length, input.origins.length)
    for (const [index, line] of text.entries()) {
      const origin = inputOrigin(input, index + 1)
      if (origin.kind === 'block') assert.equal(line, sample.replace(/\r/g, '').split('\n')[origin.line - 1])
      if (index < 4) assert.equal(origin.kind, 'generated')
    }
    if (sample === documentSource) {
      assert.equal(text.slice(4).join('\n'), documentSource.replace(/\r/g, ''))
      assert.deepEqual(inputOrigin(input, 5), { kind: 'block', line: 1 })
    } else {
      assert.ok(input.source.includes('FandolSong-Regular.otf'))
      assert.deepEqual(inputOrigin(input, text.indexOf('\\def\\Stamp{123}') + 1), { kind: 'settings', line: 1 })
    }
  }
})

test('自动包裹裸指令，不重复包裹带参数的绘图环境或文档', () => {
  const draw = '\\draw (0,0) circle (1cm);'
  const picture = '\\begin{tikzpicture}[scale=2]\n' + draw + '\n\\end{tikzpicture}'
  const plain = prepareTikz(draw)
  assert.equal(plain.kind, 'commands')
  assert.equal(plain.source, '\\begin{document}\n\\begin{tikzpicture}\n' + draw + '\n\\end{tikzpicture}\n\\end{document}')
  const present = prepareTikz(picture)
  assert.equal(present.kind, 'picture')
  assert.equal(present.source, '\\begin{document}\n' + picture + '\n\\end{document}')
  const body = '\\begin{document}\n' + picture + '\n\\end{document}'
  assert.equal(prepareTikz(body).source, body)
  const full = '% header\n\\documentclass [tikz]{standalone}\n' + body
  const complete = prepareTikz(full, '\\invalid')
  assert.equal(complete.kind, 'document')
  assert.equal(complete.source, full)
  assert.deepEqual(inputOrigin(complete, 5), { kind: 'block', line: 5 })
})

test('跳过注释、转义与宏定义内的假开头；同一行声明和正文都可回溯', () => {
  const head = '% \\documentclass{ignored}\n\\usepackage{amsmath}\n\\newcommand{\\segment}{\\draw (0,0) -- (1,0);}'
  const raw = prepareTikz(head + '\\segment')
  assert.equal(raw.kind, 'preamble')
  assert.equal(raw.source, head + '\n\\begin{document}\n\\begin{tikzpicture}\n\\segment\n\\end{tikzpicture}\n\\end{document}')
  assert.deepEqual(inputOrigin(raw, 3), { kind: 'block', line: 3 })
  assert.deepEqual(inputOrigin(raw, 6), { kind: 'block', line: 3 })
  assert.equal(prepareTikz('% \\begin{tikzpicture}\n\\node{20\\%};').kind, 'commands')
  assert.equal(prepareTikz('\\\\documentclass{literal}\n\\draw (0,0)--(1,1);').kind, 'commands')
  assert.equal(prepareTikz('\\newcommand{\\hint}{\\documentclass{not-real}}\n\\node{A};').kind, 'preamble')
  assert.equal(prepareTikz('\\% \\documentclass{article}').kind, 'document')
})

test('用户导言、声明、包装与原正文分开记录；行号从 Worker 的 bodyLine 折算', () => {
  const settings = '\\usepackage{amsmath}\r\n% main'
  const source = '\\usetikzlibrary{positioning}\n\\begin{tikzpicture}\n  \\node{输入};\n\\end{tikzpicture}'
  const input = prepareTikz(source, settings)
  assert.equal(input.kind, 'preamble')
  assert.equal(input.source, '\\usepackage{amsmath}\n% main\n\\usetikzlibrary{positioning}\n\\begin{document}\n' +
    '\\begin{tikzpicture}\n  \\node{输入};\n\\end{tikzpicture}\n\\end{document}')
  assert.deepEqual(inputOrigin(input, 4, 3), { kind: 'settings', line: 2 })
  assert.deepEqual(inputOrigin(input, 5, 3), { kind: 'block', line: 1 })
  assert.deepEqual(inputOrigin(input, 6, 3), { kind: 'generated' })
  assert.deepEqual(inputOrigin(input, 8, 3), { kind: 'block', line: 3 })
  assert.deepEqual(inputOrigin(input, 10, 3), { kind: 'generated' })
  for (const line of [0, 2, 11, 1.5, undefined]) assert.equal(inputOrigin(input, line, 3), undefined)
})
