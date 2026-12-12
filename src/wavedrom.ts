import type { EditorSdk, Renderer } from 'vsidian-addon-sdk'
import parse from 'json5/lib/parse.js'
import renderAny from 'wavedrom/render-any'
import skin from 'wavedrom/skins/default.js'
import stringify from 'onml/stringify.js'
import { showFailure } from './diagnostics'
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

function renderWaveDrom(code: string): string {
  if (code.length > 128 * 1024) throw new RangeError('source')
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

  const svg = renderAny(0, source, skin)
  if (svg[0] !== 'svg' || !isRecord(svg[1])) throw new TypeError('svg')
  const { width, height } = svg[1]
  if (typeof width !== 'number' || typeof height !== 'number' || !(width > 0 && height > 0)) {
    throw new TypeError('dimensions')
  }
  if (width * height > 32 * 1024 * 1024) throw new RangeError('image')
  // 时序图自带底色；寄存器和电路图默认透明，需补上与引擎笔画匹配的底色。
  if (kind !== 'signal') {
    svg.splice(2, 0, ['rect', { width, height, fill: config.skin === 'dark' ? '#1f1f1f' : 'white' }])
  }
  return stringify(svg)
}

function describeError(error: unknown, zh: boolean) {
  if (error instanceof SyntaxError) return zh
    ? 'WaveDrom：请检查 JSON 或 JSON5 语法，不支持函数和表达式。'
    : 'WaveDrom: Use JSON or JSON5 data, not functions or expressions.'
  if (error instanceof RangeError) return zh
    ? 'WaveDrom：图形过大，请减少数据量或拆分为多个代码块。'
    : 'WaveDrom: Diagram too large. Reduce the data or split it into several blocks.'
  return zh
    ? 'WaveDrom：请使用 signal、reg 或 assign 其中一种，并检查图形参数。'
    : 'WaveDrom: Use one of signal, reg or assign and check the diagram settings.'
}

export function waveDrom(sdk: EditorSdk): Renderer {
  const pending = new Map<HTMLElement, AbortController>()
  sdk.onDispose(() => {
    for (const job of pending.values()) job.abort()
    pending.clear()
  })
  return {
    rendererId: 'wavedrom',
    label: 'WaveDrom',
    languages: ['wavedrom'],
    aliases: ['wavejson'],
    caseInsensitive: true,
    modes: ['live', 'reading'],
    usesSource: true, exportFormats: [],

    mount: function mount(container, code, ctx) {
      pending.get(container)?.abort()
      const controller = new AbortController()
      const { signal } = controller
      pending.set(container, controller)
      const showError = (error?: unknown) => {
        if (signal.aborted) return
        const zh = sdk.locale?.get().startsWith('zh') ?? false
        // JSON5 2.2.3 的 SyntaxError 附带行号。图形参数错误没有位置信息。
        const line = error instanceof SyntaxError && 'lineNumber' in error ? error.lineNumber : undefined
        showFailure(container, ctx, code, zh, {
          message: describeError(error, zh),
          log: error instanceof Error ? error.toString() : (zh ? '无法解码 SVG。' : 'Cannot decode SVG.'),
          origin: typeof line === 'number' && Number.isInteger(line) && line > 0 && line <= code.split('\n').length
            ? { kind: 'block', line } : undefined,
        }, () => mount(container, code, ctx))
      }
      const paint = (entry?: CacheEntry) => {
        if (signal.aborted) return
        try {
          const svg = entry?.svg ?? renderWaveDrom(code)
          // 每图独立的 SVG 图片文档：皮肤的 text 规则、重复 ID 和笔记中的富文本不进入页面 DOM。
          const image = document.createElement('img')
          image.alt = 'WaveDrom'
          image.onerror = () => { if (container.contains(image)) showError() }
          image.onload = () => entry?.save(svg)
          image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
          image.style.cssText = 'display:block;margin-inline:auto;max-width:none'
          const viewport = document.createElement('div')
          // 只让画布内部滚动，避免超宽图片把居中的宿主挂载区也撑到同样宽。
          viewport.style.cssText = 'contain:inline-size;overflow-x:auto'
          viewport.append(image)
          container.replaceChildren(viewport)
        } catch (error) {
          showError(error)
        }
      }
      const refs = sdk.renderers?.references
      if (!ctx.source || !refs?.cachePartition || code.length > 128 * 1024) return paint()
      container.replaceChildren()
      const sub = refs.onDidInvalidate(ctx.source, () => {
        if (signal.aborted) return
        controller.abort()
        container.replaceChildren()
      })
      signal.addEventListener('abort', () => sub.dispose(), { once: true })
      void lookup(sdk, ctx.source, signal, {
        engine: 'wavedrom', engineVersion: devDependencies.wavedrom, code, palette: 'light',
      }).then(paint)
    },

    release(container) {
      pending.get(container)?.abort()
      pending.delete(container)
      container.replaceChildren()
    },
  }
}
