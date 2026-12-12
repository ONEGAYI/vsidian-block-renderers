import type { EditorSdk, MountContext, Renderer } from 'vsidian-addon-sdk'
import parse from 'json5/lib/parse.js'
import renderAny from 'wavedrom/render-any'
import skin from 'wavedrom/skins/default.js'
import dark from 'wavedrom/skins/dark.js'
import stringify from 'onml/stringify.js'
import { showFailure, type EditorLabels } from './diagnostics'
import { resolveAppearance, type Palette } from './appearance.mjs'
import { applyWidth, showDiagram } from './diagram'
import { types, type Snapshot, type Width } from './renderers'
import { lookup, type CacheEntry } from './renderCache'
import { devDependencies } from '../package.json'

type Data = Record<string, unknown>

function isRecord(value: unknown): value is Data {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// JSON5 的数字还包括 Infinity、NaN。递归进入引擎前也限制分组、富文本和逻辑树深度。
function checkData(value: unknown, depth = 0): number {
  if (depth > 32) throw new RangeError('depth')
  if (typeof value === 'string' && value.length > 16384) throw new RangeError('text')
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('number')
  if (!value || typeof value !== 'object') return 1
  if (Object.hasOwn(value, '__proto__')) throw new TypeError('key')
  let count = 1
  for (const child of Object.values(value)) {
    count += checkData(child, depth + 1)
    if (count > 8192) throw new RangeError('nodes')
  }
  return count
}

function checkTiming(signal: unknown[], config: Data) {
  // 3.11.1 在页面线程按 period × hscale 展开波形，再按 phase + hbounds[0]
  // 逐格移除。短输入也可能产生无界循环；按所有分组的展开量限额。
  const { hbounds = [0, 0], hscale = 1 } = config
  if (!Array.isArray(hbounds) || !hbounds.every(Number.isFinite) || typeof hscale !== 'number') {
    throw new TypeError('config')
  }
  const scale = Math.min(100, Math.max(1, Math.round(hscale)))
  let cycles = 0
  for (const lane of signal.flat(Infinity)) {
    if (!isRecord(lane) || typeof lane.wave !== 'string') continue
    const { period = 1, phase = 0 } = lane
    if (typeof period !== 'number' || period <= 0 || typeof phase !== 'number') throw new TypeError('period/phase')
    cycles += Math.max(1, lane.wave.length) * Math.max(1, period * scale)
      + Math.abs(phase) + Math.abs(hbounds[0] ?? 0)
    if (cycles > 16384) throw new RangeError('timing diagram too large')
  }
  if (!cycles) throw new TypeError('wave')
}

function positiveInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new TypeError('bits/lanes')
  return value
}

function checkRegister(fields: unknown[], config: Data) {
  // bit-field 对每一行重画跨行字段，数字标签还会按字段位宽逐位展开。
  const { lanes = 1 } = config
  const rows = positiveInt(lanes)
  let total = 0
  let cells = 0
  for (const field of fields) {
    if (!isRecord(field)) throw new TypeError('field')
    const bits = positiveInt(field.bits)
    total += bits
    const labels = Array.isArray(field.attr) ? field.attr.length : Number(field.attr !== undefined)
    cells += bits * (1 + labels)
  }
  const width = config.bits === undefined ? total : positiveInt(config.bits)
  if (rows * Math.max(width, cells) > 16384) throw new RangeError('register')
  if (width < total || rows > width) throw new TypeError('bits/lanes')
}

function checkLogic(tree: unknown, root = true) {
  // logidrom 的节点是 [名称, 可选属性, ...输入]，叶节点还可直接写线名。
  if (!Array.isArray(tree) || typeof tree[0] !== 'string') throw new TypeError('gate')
  const start = isRecord(tree[1]) ? 2 : 1
  if (root && tree.length <= start) throw new TypeError('assignment')
  for (let i = start; i < tree.length; i++) {
    if (typeof tree[i] !== 'string') checkLogic(tree[i], false)
  }
}

// 3.11.1 允许数据带富文本节点。弹窗不是隔离图片文档：只接收静态元素和片段引用，
// 样式表仅允许引擎直接生成的根模板，并限定作用域，避免 text 规则影响相邻图表。
const elements = new Set('defs g path line rect polygon polyline circle ellipse marker use text tspan title'.split(' '))
function checkGraphic(node: unknown[], template: boolean, prefix: string) {
  if (template && node[0] === 'style') {
    const css = node.at(-1)
    if (typeof css !== 'string') throw new TypeError('skin')
    // <use> 在独立树中绘制时序字形，无法匹配 svg.WaveDrom 祖先选择器。
    // 仅为锁版皮肤的 .s1 等字形类加独立前缀；否则时钟实心、水平线消失。
    node[node.length - 1] = css.replace(/(^|})([^{}]+){/g, (_, before, selector) =>
      before + (/^\.s\d+$/.test(selector) ? '.' + prefix + selector.slice(1) : 'svg.WaveDrom ' + selector) + '{')
    return
  }
  if (!elements.has(String(node[0]))) throw new TypeError('element')
  if (isRecord(node[1])) {
    if (typeof node[1].class === 'string' && /^s\d+$/.test(node[1].class)) node[1].class = prefix + node[1].class
    for (const [key, value] of Object.entries(node[1])) {
      if (/^xmlns|^on|^xml:base/i.test(key)) throw new TypeError('attribute')
      if (/href$/i.test(key) && (node[0] !== 'use' || !/^#[\w.-]+$/.test(String(value)))) {
        throw new TypeError('reference')
      }
      const text = Array.isArray(value) ? value.join(' ') : String(value)
      if (key !== 'field' && /[\\&{}]|url\s*\(|\/\*/i.test(text.replace(/url\(#[\w.-]+\)/g, ''))) {
        throw new TypeError('attribute')
      }
    }
  }
  for (const child of node) if (Array.isArray(child)) checkGraphic(child, false, prefix)
}

const sourceLimit = 128 * 1024
const formattedSourceLimit = sourceLimit.toLocaleString('en-US')

export function renderWaveDrom(code: string, appearance: Palette): string {
  if (code.length > sourceLimit) throw new RangeError('source')
  // 直接解析数据，不走 WaveDrom 的 evaSource 或 JSON5 浏览器包的动态代码回退。
  const source = parse<unknown>(code)
  checkData(source)
  if (!isRecord(source)) throw new TypeError('root')
  const { config = {} } = source
  const kinds = ['signal', 'reg', 'assign'].filter(key => Object.hasOwn(source, key))
  const data = source[kinds[0]]
  if (!isRecord(config) || kinds.length !== 1 || !Array.isArray(data) || !data.length) throw new TypeError('diagram')
  const [kind] = kinds
  if (kind === 'signal') checkTiming(data, config)
  else if (kind === 'reg') checkRegister(data, config)
  else for (const tree of data) checkLogic(tree)

  const chosen = config.skin === 'dark' || config.skin === 'default'
    ? config.skin : appearance === 'dark' ? 'dark' : 'default'
  const svg = renderAny(0, { ...source, config: { ...config, skin: chosen } }, chosen === 'dark' ? dark : skin)
  if (svg[0] !== 'svg' || !isRecord(svg[1])) throw new TypeError('svg')
  const { width, height } = svg[1]
  if (typeof width !== 'number' || typeof height !== 'number' || !(width > 0 && height > 0)) {
    throw new TypeError('dimensions')
  }
  if (width * height > 32 * 1024 * 1024) throw new RangeError('image')
  for (const node of svg.slice(2)) if (Array.isArray(node)) checkGraphic(node, true, 'br-wave-' + chosen + '-')
  // 时序图自带底色；寄存器和电路图默认透明，需补上与引擎笔画匹配的底色。
  if (kind !== 'signal') {
    svg.splice(2, 0, ['rect', { width, height, fill: chosen === 'dark' ? '#1f1f1f' : 'white' }])
  }
  return stringify(svg)
}

const graphicErrors = new Set(['skin', 'element', 'attribute', 'reference', 'svg', 'dimensions'])

const waveDetails: Record<string, { en: string; 'zh-cn': string }> = {
  source: {
    en: 'WaveDrom source exceeds the ' + formattedSourceLimit + '-character limit (measured by string length).',
    'zh-cn': 'WaveDrom 源码超过 ' + sourceLimit + ' 字符上限（按字符串长度计算）。',
  },
  depth: {
    en: 'Data nesting depth exceeds the limit (32 levels).',
    'zh-cn': '数据嵌套层数超过上限（32 层）。',
  },
  text: {
    en: 'A text field exceeds the 16,384-character limit.',
    'zh-cn': '单个文本字段超过 16,384 字符上限。',
  },
  nodes: {
    en: 'Total data entries exceed the limit (8,192).',
    'zh-cn': '数据节点总数超过上限（8,192 个）。',
  },
  'timing diagram too large': {
    en: 'Expanded timing diagram exceeds the size limit (16,384 cycles).',
    'zh-cn': '时序图展开后的周期数超过上限（16,384 格）。',
  },
  register: {
    en: 'Register bit-field layout exceeds the size limit (16,384 cells).',
    'zh-cn': '寄存器位域展开后的单元格超过上限（16,384 个）。',
  },
  image: {
    en: 'Generated image dimensions exceed the maximum pixel area.',
    'zh-cn': '生成的图形尺寸超过最大像素面积限制。',
  },
  number: {
    en: 'Numbers must be finite (Infinity and NaN are not allowed).',
    'zh-cn': '数值必须为有限数字（不支持 Infinity 或 NaN）。',
  },
  key: {
    en: 'The property name "__proto__" is not allowed.',
    'zh-cn': '不允许使用属性名 "__proto__"。',
  },
  root: {
    en: 'Top-level value must be a JSON/JSON5 object ({ ... }).',
    'zh-cn': '顶层数据必须是一个 JSON/JSON5 对象（{ ... }）。',
  },
  diagram: {
    en: 'Top-level object must contain exactly one non-empty array among signal, reg, or assign, and config (if present) must be an object.',
    'zh-cn': '顶层必须且只能包含 signal、reg 或 assign 之一（且为非空数组），若提供 config 则必须为对象。',
  },
  config: {
    en: 'Timing config.hbounds must be an array of finite numbers and config.hscale must be a number.',
    'zh-cn': '时序图 config.hbounds 必须为有限数字数组，config.hscale 必须为数字。',
  },
  'period/phase': {
    en: 'Each signal lane requires a positive period and a numeric phase.',
    'zh-cn': '信号通道的 period 必须为正数，phase 必须为数字。',
  },
  wave: {
    en: 'No valid wave string was found in signal.',
    'zh-cn': 'signal 中未找到有效的 wave 波形字符串。',
  },
  field: {
    en: 'Each entry in reg must be a field object.',
    'zh-cn': 'reg 数组中的每一项必须是对象。',
  },
  'bits/lanes': {
    en: 'Register bits and lanes must be positive integers, with total bits covering all fields and lanes <= bits.',
    'zh-cn': '寄存器 bits 和 lanes 必须为正整数，总位宽不能小于各字段位宽之和，且行数不能超过总位宽。',
  },
  gate: {
    en: 'Logic gate node must be an array starting with a gate or wire name string.',
    'zh-cn': '逻辑电路节点必须是以名称字符串开头的数组。',
  },
  assignment: {
    en: 'Each top-level assign entry needs an output name and at least one input.',
    'zh-cn': '顶层 assign 条目至少需要一个输出名称和一个输入。',
  },
  skin: {
    en: 'Built-in WaveDrom skin stylesheet is invalid.',
    'zh-cn': '内置 WaveDrom 皮肤样式表无效。',
  },
  element: {
    en: 'Unsupported SVG element was blocked for safety.',
    'zh-cn': '为保证安全，已阻止不支持的 SVG 元素。',
  },
  attribute: {
    en: 'Unsupported SVG attribute or style value was blocked for safety.',
    'zh-cn': '为保证安全，已阻止不支持的 SVG 属性或样式值。',
  },
  reference: {
    en: 'External or invalid SVG href reference was blocked for safety.',
    'zh-cn': '为保证安全，已阻止外部或无效的 SVG 链接引用。',
  },
  svg: {
    en: 'WaveDrom did not produce a valid SVG root element.',
    'zh-cn': 'WaveDrom 未生成有效的 SVG 根元素。',
  },
  dimensions: {
    en: 'Generated SVG is missing valid positive width or height.',
    'zh-cn': '生成的 SVG 缺少有效的正数宽高。',
  },
}

export function describeError(error: unknown, zh: boolean) {
  if (error instanceof SyntaxError) return zh
    ? 'WaveDrom：请检查 JSON 或 JSON5 语法，不支持函数和表达式。'
    : 'WaveDrom: Use JSON or JSON5 data, not functions or expressions.'
  if (error instanceof RangeError) {
    if (error.message === 'source') return zh
      ? 'WaveDrom：源码过长（上限 ' + sourceLimit + ' 字符），请拆分为多个代码块。'
      : 'WaveDrom: Source too long (limit: ' + formattedSourceLimit + ' characters). Split it into several code blocks.'
    return zh
      ? 'WaveDrom：图形过大，请减少数据量或拆分为多个代码块。'
      : 'WaveDrom: Diagram too large. Reduce the data or split it into several code blocks.'
  }
  if (error instanceof TypeError && graphicErrors.has(error.message)) return zh
    ? 'WaveDrom：包含不支持的图形元素或属性，请移除外部链接、脚本或自定义样式。'
    : 'WaveDrom: Unsupported graphic element or attribute. Remove external links, scripts, or custom styles.'
  return zh
    ? 'WaveDrom：请使用 signal、reg 或 assign 其中一种，并检查图形参数。'
    : 'WaveDrom: Use one of signal, reg or assign and check the diagram settings.'
}

export function describeLog(error: unknown, zh: boolean) {
  if (error instanceof SyntaxError) return error.message || error.toString()
  if (error instanceof Error) {
    const detail = waveDetails[error.message]
    if (detail) return detail[zh ? 'zh-cn' : 'en']
    return error.message || error.toString()
  }
  return zh ? '无法解码生成的 SVG 图形。' : 'Cannot decode the generated SVG diagram.'
}

export function waveDrom(sdk: EditorSdk, labels: EditorLabels) {
  type Job = { code: string; ctx: MountContext; abort: AbortController; image?: HTMLImageElement }
  let palette: Palette = 'light'
  let width: Width = types.wavedrom.width
  const mounted = new Map<HTMLElement, Job>()
  sdk.onDispose(() => {
    for (const job of mounted.values()) job.abort.abort()
    mounted.clear()
  })
  const renderer: Renderer = {
    rendererId: 'wavedrom',
    label: 'WaveDrom',
    languages: ['wavedrom'],
    aliases: ['wavejson'],
    caseInsensitive: true,
    modes: ['live', 'reading'],
    usesSource: true,
    exportFormats: ['svg'],
    async exportSvg(code) { return renderWaveDrom(code, palette) },

    mount: function mount(container, code, ctx) {
      labels.clear(container)
      mounted.get(container)?.abort.abort()
      const controller = new AbortController()
      const { signal } = controller
      // 等待缓存时也要纳入主题更新，旧配色的迟到响应由这一轮信号拦截。
      const job: Job = { code, ctx, abort: controller }
      mounted.set(container, job)
      const showError = (error?: unknown) => {
        if (signal.aborted) return
        controller.abort()
        mounted.delete(container)
        // JSON5 2.2.3 的 SyntaxError 附带行号。图形参数错误没有位置信息。
        const line = error instanceof SyntaxError && 'lineNumber' in error ? error.lineNumber : undefined
        showFailure(container, ctx, code, labels, {
          message: zh => describeError(error, zh),
          log: zh => describeLog(error, zh),
          origin: typeof line === 'number' && Number.isInteger(line) && line > 0 && line <= code.split('\n').length
            ? { kind: 'block', line } : undefined,
        }, () => mount(container, code, ctx))
      }
      const paint = (entry?: CacheEntry) => {
        if (signal.aborted) return
        try {
          const svg = entry?.svg ?? renderWaveDrom(code, palette)
          job.image = showDiagram(container, 'WaveDrom', svg, width, showError)
          job.image.onload = () => entry?.save(svg)
        } catch (error) {
          showError(error)
        }
      }
      const refs = sdk.renderers?.references
      if (!ctx.source || !refs?.cachePartition || code.length > sourceLimit) return paint()
      container.replaceChildren()
      const sub = refs.onDidInvalidate(ctx.source, () => {
        if (signal.aborted) return
        controller.abort()
        mounted.delete(container)
        container.replaceChildren()
      })
      signal.addEventListener('abort', () => sub.dispose(), { once: true })
      void lookup(sdk, ctx.source, signal, {
        engine: 'wavedrom', engineVersion: devDependencies.wavedrom + '/glyphs-2', code, palette,
      }).then(paint)
    },

    release(container) {
      labels.clear(container)
      mounted.get(container)?.abort.abort()
      mounted.delete(container)
      container.replaceChildren()
    },
  }
  return {
    renderer,
    update({ effective: { wavedrom } }: Snapshot) {
      const next = resolveAppearance(wavedrom.appearance, sdk.themeEnvironment?.get().dark ? 'dark' : 'light')
      const repaint = next !== palette
      if (!repaint && width === wavedrom.width) return
      palette = next
      width = wavedrom.width
      if (!wavedrom.enabled) return
      mounted.forEach(({ code, ctx, image }, container) => {
        if (repaint) renderer.mount(container, code, ctx)
        else if (image) applyWidth(image, width)
      })
    },
  }
}
