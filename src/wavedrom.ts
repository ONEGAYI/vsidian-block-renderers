import type { EditorSdk, Renderer } from 'vsidian-addon-sdk'
import renderAny from 'wavedrom/render-any'
import skin from 'wavedrom/skins/default.js'
import stringify from 'onml/stringify.js'

function renderTiming(code: string): string {
  const source = JSON.parse(code)
  if (!Array.isArray(source?.signal) || !source.signal.length) throw new TypeError('signal')

  // 3.11.1 在页面线程按 period × hscale 展开波形，再按 phase + hbounds[0]
  // 逐格移除。短输入也可能产生无界循环；按所有分组的展开量限额。
  const { hbounds = [0, 0], hscale = 1 } = source.config ?? {}
  if (!Array.isArray(hbounds) || !hbounds.every(Number.isFinite) || !Number.isFinite(hscale)) {
    throw new TypeError('config')
  }
  const scale = Math.min(100, Math.max(1, Math.round(hscale)))
  let cycles = 0
  for (const lane of source.signal.flat(Infinity)) {
    if (typeof lane?.wave !== 'string') continue
    const { period = 1, phase = 0 } = lane
    if (!Number.isFinite(period) || period <= 0 || !Number.isFinite(phase)) throw new TypeError('period/phase')
    cycles += Math.max(1, lane.wave.length) * Math.max(1, period * scale)
      + Math.abs(phase) + Math.abs(hbounds[0] ?? 0)
    if (cycles > 16384) throw new RangeError('timing diagram too large')
  }
  if (!cycles) throw new TypeError('wave')
  return stringify(renderAny(0, source, skin))
}

export function waveDrom(sdk: EditorSdk): Renderer {
  return {
    rendererId: 'wavedrom',
    label: 'WaveDrom',
    languages: ['wavedrom'],
    aliases: ['wavejson'],
    caseInsensitive: true,
    modes: ['live', 'reading'],
    exportFormats: [],

    mount(container, code) {
      const showError = () => {
        const message = document.createElement('strong')
        message.textContent = sdk.locale?.get().startsWith('zh')
          ? 'WaveDrom：无法绘制时序图，请检查 JSON、波形参数和图形大小。'
          : 'WaveDrom: Check the JSON, waveform settings and diagram size.'
        const source = document.createElement('pre')
        source.textContent = code
        container.replaceChildren(message, source)
      }
      try {
        const svg = renderTiming(code)
        // 每图独立的 SVG 图片文档：皮肤的 text 规则、重复 ID 和笔记中的富文本不进入页面 DOM。
        const image = document.createElement('img')
        image.alt = 'WaveDrom'
        image.onerror = () => { if (container.contains(image)) showError() }
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
        image.style.cssText = 'display:block;margin-inline:auto;max-width:none'
        const viewport = document.createElement('div')
        viewport.style.overflowX = 'auto'
        viewport.append(image)
        container.replaceChildren(viewport)
      } catch {
        showError()
      }
    },

    release(container) {
      container.replaceChildren()
    },
  }
}
