import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createSdkBridgePlugin } from './tools/sdkBridge.mjs'

// 两端只打包 3.11.1 的纯数据入口，避免引入浏览器扫描和求值分支。
const alias = { 'wavedrom/render-any': fileURLToPath(new URL('render-any.js', import.meta.resolve('wavedrom'))) }
const { metafile: host } = await build({
  entryPoints: ['src/extension.ts'], outfile: 'dist/extension.cjs',
  bundle: true, format: 'cjs', platform: 'node', target: 'node18', external: ['vscode'],
  alias, metafile: true, inject: ['./src/hostXml.ts'],
})

const { metafile } = await build({
  entryPoints: ['src/editor.ts', 'src/settings.ts', 'src/settings.css'], outdir: 'dist',
  bundle: true, format: 'iife', platform: 'browser', target: 'chrome114',
  minify: true, metafile: true, plugins: [createSdkBridgePlugin()],
  alias,
})

const js = readFileSync('dist/editor.js', 'utf8')
for (const marker of ['Unrecognized extension value', 'Widget decorations can only have zero-length ranges']) {
  if (js.includes(marker)) throw new Error('Unexpected CodeMirror runtime: ' + marker)
}

// 随构建实际引用的运行时代码附上游版权与许可全文。
const notices = ['Vsidian SDK bridge @ 4f2e3c47\n' + readFileSync('tools/Vsidian.LICENSE', 'utf8')]
const inputs = [...Object.keys(metafile.inputs), ...Object.keys(host.inputs)]
const roots = new Set(inputs.map(path => path.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]))
for (const root of roots) {
  if (!root) continue
  const { name, version } = JSON.parse(readFileSync(root + '/package.json', 'utf8'))
  const license = name === 'logidrom' || name === 'json5' ? 'LICENSE.md' : 'LICENSE'
  notices.push(name + ' ' + version + '\n' + readFileSync(root + '/' + license, 'utf8'))
}
writeFileSync('dist/THIRD-PARTY-NOTICES.txt', notices.join('\n'))
