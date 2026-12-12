import type { Width } from './renderers'

export function applyWidth(image: HTMLImageElement, width: Width) {
  image.style.maxWidth = width === 'fit' ? '100%' : 'none'
}

// 各图使用独立图片文档，样式、字体和片段引用不会进入笔记 DOM。
// 只约束正文画布；弹窗和导出始终拿带完整 viewBox 的 SVG。
export function showDiagram(
  container: HTMLElement, alt: string, svg: string, width: Width, failed: () => void,
) {
  const image = document.createElement('img')
  image.alt = alt
  image.style.cssText = 'display:block;height:auto;margin-inline:auto'
  applyWidth(image, width)
  image.onerror = () => { if (container.contains(image)) failed() }
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  const viewport = document.createElement('div')
  viewport.style.cssText = 'contain:inline-size;overflow-x:auto'
  viewport.append(image)
  container.replaceChildren(viewport)
  return image
}
