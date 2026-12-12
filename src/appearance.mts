import type { Appearance } from './renderers'
import type { TikzInput } from './tikzInput.mjs'

export type Palette = Exclude<Appearance, 'editor'>

// 导出时传本次请求的主题，不读取当前活动编辑器。
export function resolveAppearance(choice: Appearance, theme: 'light' | 'dark'): Palette {
  return choice === 'editor' ? theme : choice
}

// 引擎输出的显式 black 与默认黑可能完全相同。编译时先给出默认笔色，
// 让用户自己的文档钩子、绘图属性和宏继续覆盖，不猜测成图中的颜色。
export function withTikzAppearance(input: TikzInput, palette: Palette): TikzInput {
  if (palette === 'original') return input
  const ink = palette === 'dark' ? '0.92,0.91,0.88' : '0.13,0.16,0.2'
  const setup = '\\AtBeginDocument{\\ifdefined\\color\\color[rgb]{' + ink + '}\\fi}'
  return {
    kind: input.kind, source: setup + '\n' + input.source,
    origins: [{ kind: 'generated' }, ...input.origins],
  }
}
