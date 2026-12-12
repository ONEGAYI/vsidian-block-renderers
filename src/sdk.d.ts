// ONEGAYI/vsidian@4f2e3c47 docs/addons/api-reference.md 的最小消费面。
// aliases、caseInsensitive 和 locale 需要包含相应增量的开发版。
declare module 'vsidian-addon-sdk' {
  type Mode = 'live' | 'reading'

  interface Renderer {
    rendererId: string
    label: string
    languages: readonly string[]
    aliases?: readonly string[]
    caseInsensitive?: boolean
    modes: readonly Mode[]
    exportFormats: readonly 'svg'[]
    mount(container: HTMLElement, code: string, ctx: { language: string; mode: Mode }): void
    release?(container: HTMLElement): void
  }

  interface EditorSdk {
    readonly locale?: { get(): string }
    readonly renderers?: {
      register(renderer: Renderer): { dispose(): void; updateAliases?(aliases: readonly string[]): boolean }
    }
    onDispose(callback: () => void): void
  }

  export function defineAddonPage(addonId: string, factory: (sdk: EditorSdk) => void): void
}
