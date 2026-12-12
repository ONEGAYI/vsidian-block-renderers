import type { Runtime } from './runtime'

// 同一组身份同时用于设置、搜索定位和提供者登记。
export const types = {
  tikz: { name: 'TikZ', alias: 'tikzjax', appearance: 'original', width: 'fit' },
  wavedrom: { name: 'WaveDrom', alias: 'wavejson', appearance: 'editor', width: 'scroll' },
} as const
export type Type = keyof typeof types
export const ids = Object.keys(types) as Type[]
export type Scope = 'user' | 'workspace'
export const engines = ['portable', 'system'] as const
export type EngineChoice = typeof engines[number]
export const programs = ['xelatex', 'dvisvgm'] as const
export type Program = typeof programs[number]
export type ToolStatus = 'unconfigured' | 'available' | 'unavailable' | 'changed'
export type ToolStates = Record<Program, ToolStatus | 'checking'>
export const preambles = ['portablePreamble', 'systemPreamble'] as const
export type Preamble = typeof preambles[number]
export const maxPreamble = 16384
export const displayOptions = {
  appearance: ['editor', 'light', 'dark', 'original'],
  width: ['fit', 'scroll'],
} as const
export type Appearance = typeof displayOptions.appearance[number]
export type Width = typeof displayOptions.width[number]
export type Preferences = Record<Type, {
  enabled: boolean; aliases: readonly string[]; appearance: Appearance; width: Width
}> & {
  tikz: Record<Preamble, string> & { engine: EngineChoice }
}
export interface Snapshot {
  revision: number
  runtime?: Runtime
  tools?: ToolStates
  toolsRevision: number
  effective: Preferences
  user: Preferences
  overrides: string[]
}

// V10：一个主标识和最多 31 个别名；比较不区分大小写，保留输入的拼写。
export const maxAliases = 31
export const maxLength = 64
const reserved = new Set(['latex', 'tex', 'json', 'mermaid'])
const normalize = (input: string) => input.trim().toLowerCase()

export function aliasProblem(id: Type, raw: string, prefs: Preferences, previous = prefs[id].aliases) {
  const key = normalize(raw)
  if (!key) return 'empty'
  if (raw.trim().length > maxLength) return 'long'
  if (reserved.has(key)) return 'reserved'
  if (key === id || previous.some(alias => normalize(alias) === key)) return 'duplicate'
  if (ids.some(other => other !== id &&
    (other === key || prefs[other].aliases.some(alias => normalize(alias) === key)))) return 'conflict'
  if (previous.length >= maxAliases) return 'full'
}

// 基础设置表单也能保存数组。含非法项时保留可用别名，但不为冲突双方抢占围栏。
export function resolveAliases(id: Type, prefs: Preferences) {
  const aliases: string[] = []
  const errors = prefs[id].aliases.map(raw => {
    const error = aliasProblem(id, raw, prefs, aliases)
    if (!error) aliases.push(raw.trim())
    return error
  })
  return { aliases, errors }
}
