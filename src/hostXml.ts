import { DOMParser as Parser, onWarningStopParsing } from '@xmldom/xmldom'

// 仅在宿主构建注入这两个 XML 接口，编辑器继续用浏览器原生实现。
// 解析器不得自动修复不完整 XML 后交付。SVG 白名单、尺寸和字体处理共用 svg.ts。
export class DOMParser extends Parser {
  constructor() { super({ onError: onWarningStopParsing }) }
}
export { XMLSerializer } from '@xmldom/xmldom'
