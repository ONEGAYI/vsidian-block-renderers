// ONEGAYI/vsidian@0c548401 docs/addons/api-reference.md 的最小消费面。
// aliases、caseInsensitive、locale 和 revealLine 需要包含相应增量的开发版。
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
    exportSvg?(code: string, language: string, context?: MountContext): Promise<string>
    usesSource?: true
    mount(container: HTMLElement, code: string, ctx: MountContext): void
    release?(container: HTMLElement): void
  }

  interface Source { readonly id: string }
  interface DependencyChange {
    readonly kind: 'changed' | 'deleted' | 'inaccessible'
    readonly visible: boolean
  }
  interface MountContext {
    language: string
    mode: Mode
    readonly source?: Source
    /** usesSource 的实时预览：相对围栏正文，首行为 1，同步提交原始手势。 */
    revealLine?(line: number, event: Event): boolean
  }
  type ReferenceFailure = 'no-source' | 'expired' | 'permission-required' | 'denied' | 'not-found'
    | 'inaccessible' | 'too-large'
  type ReferenceRead = { status: 'allowed'; bytes: Uint8Array } | { status: ReferenceFailure }
  type ExecutionInput = { name: string } & ({ text: string } | { bytes: Uint8Array } | { reference: string })
  interface ExecutionJob {
    inputs: readonly ExecutionInput[]
    steps: readonly { tool: string; outputs: readonly string[] }[]
  }
  interface Diagnostic { tool: string; exitCode?: number; stdout: string; stderr: string }
  type ExecutionFailure = ReferenceFailure | 'restricted' | 'unconfigured' | 'unavailable'
    | 'timeout' | 'cancelled' | 'error' | 'limit' | 'missing-output'
  type ExecutionResult = { diagnostics: readonly Diagnostic[] } & (
    { status: 'ok'; engineKey?: string; outputs: readonly { name: string; bytes: Uint8Array }[] } |
    { status: ExecutionFailure; tool?: string; reference?: string }
  )

  interface RendererHandle {
    dispose(): void
    updateAliases?(aliases: readonly string[]): boolean
  }

  interface PageSdk {
    readonly channel: {
      request(topic: string, payload: unknown, opts?: { timeoutMs?: number }): Promise<
        { ok: true; result: unknown } | { ok: false; reason: 'timeout' | 'rejected' | 'released' }
      >
    }
    readonly locale?: {
      get(): string
      onChange(listener: () => void): () => void
    }
    onDispose(callback: () => void): void
  }

  interface EditorSdk extends PageSdk {
    readonly themeEnvironment?: {
      get(): { readonly dark: boolean }
      onChange(listener: () => void): () => void
    }
    readonly settingsNavigation?: {
      open(target: Target, toast?: { severity: 'neutral' | 'warning' | 'error'; text: Text }): boolean
    }
    readonly renderers?: {
      register(renderer: Renderer): RendererHandle
      readonly references?: {
        query(source: Source, reference: string): Promise<{ status: 'allowed' | ReferenceFailure }>
        read(source: Source, reference: string): Promise<ReferenceRead>
        request(source: Source, reference: string, event: Event): Promise<ReferenceRead>
        onDidInvalidate(source: Source, listener: () => void): { dispose(): void }
        watch?(source: Source, reference: string, listener: (change: DependencyChange) => void): { dispose(): void }
        cachePartition?(source: Source): Promise<string | undefined>
      }
      readonly execution?: {
        query(source: Source, tools: readonly string[]): Promise<
          { status: 'allowed'; engineKey?: string } | { status: ExecutionFailure; tool?: string }
        >
        run(source: Source, job: ExecutionJob, options: { signal: AbortSignal; event?: Event }): Promise<ExecutionResult>
      }
    }
  }

  type Text = string | { en: string; 'zh-cn': string }
  interface Expandable {
    label: Text
    status: { tone: 'neutral' | 'ready' | 'warning'; text: Text }
    toggle?: { checked: boolean; label: Text; onChange(checked: boolean): void }
  }
  interface Package {
    kind: 'package'
    label: Text
    description?: Text
    resource: string
    source?: string
    required?: boolean
    onState?(state: import('./runtime').State): void
  }
  interface Target { kind: 'def' | 'group'; key: string }
  interface Tool {
    kind: 'tool'
    tool: string
    label: Text
    description: Text
    required: boolean
  }
  interface SettingsSdk extends PageSdk {
    mountRoot(): HTMLElement | null
    readonly settingsContext?: {
      scopeState(): { scope: 'user' | 'workspace'; hasWorkspace: boolean }
      onScopeChange(listener: () => void): () => void
      onLocateTarget(listener: (target: Target | null) => void): () => void
      revealTarget?(target: Target, element: HTMLElement): boolean
    }
    readonly settingsControls?: {
      readonly toolPicker?: true
      /** 按当前装载身份定位本组件，不推断授权状态。 */
      managePermissions?(): void
      expandable(options: Expandable): {
        element: HTMLDetailsElement
        content: HTMLElement
        update(options: Expandable): void
      }
      resource(options: { kind: 'bundled'; label: Text }): { element: HTMLElement }
      resource(options: Package): { element: HTMLElement; update(options: Package): void }
      resource(options: Tool): { element: HTMLElement; update(options: Tool): void }
    }
  }
  export function defineAddonPage<S extends PageSdk = EditorSdk>(addonId: string, factory: (sdk: S) => void): void
}
