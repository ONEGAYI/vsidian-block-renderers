import { readFileSync } from 'node:fs'

function samples(name) {
  const note = readFileSync('examples/tikz/' + name + '.md', 'utf8')
  return [...note.matchAll(/^```tikz(?:jax)?\r?\n([\s\S]*?)\r?\n```/gmi)].map(match => match[1])
}

const [circle, rectangle, formula, full, typo] = samples('basic')
export const diagnosticSource = typo
const [signal, lab] = samples('chinese')
export const documentSource = full
export const appearance = samples('appearance')[0]
export const specialist = ['circuitikz', 'pgfplots'].map(name => ({ name, source: samples(name)[0] }))
export const drawings = [
  { name: 'circle', source: circle, paths: 1 },
  { name: 'rectangle', source: rectangle, paths: 2 },
  { name: 'formula', source: formula, math: true },
  { name: 'signal', source: signal, math: true, labels: ['采样', '滤波'] },
  { name: 'lab', source: lab, labels: ['默认线路'] },
]
export const preamble = label => '\\newcommand{\\LabLabel}{' + label + '}'
