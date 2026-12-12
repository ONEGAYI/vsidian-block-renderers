import * as vscode from 'vscode'

// 开发期仅声明当前消费的公开宿主契约（ONEGAYI/vsidian@4f2e3c47）。
interface Vsidian {
  registerAddon(owner: { id: string }, definition: {
    enable(context: { pages: { registerEditor(page: { entry: string }): void } }): void
  }): { ok: true; dispose(): void } | { ok: false; reason: string }
}

export function activate(context: vscode.ExtensionContext) {
  const host = vscode.extensions.getExtension<Vsidian>('onegayi.vsidian')?.exports
  if (!host) return
  const registration = host.registerAddon(context.extension, {
    enable(ctx) {
      ctx.pages.registerEditor({ entry: 'dist/editor.js' })
    },
  })
  if (registration.ok) context.subscriptions.push(registration)
}
