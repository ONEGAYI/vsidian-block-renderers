// 只准备 --case 的静态输入。一次性 SSH、授权装配和清场由本体 V13 测试宿主负责。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { register } from './register.mjs'

assert(process.argv[2] && existsSync(process.argv[2]), 'Specify a verified Linux TeX Live test archive')
mkdirSync('out', { recursive: true })
const root = mkdtempSync(resolve('out', 'remote-external-'))
execFileSync('tar.exe', ['-xf', resolve('dist/block-renderers.vsix'), '-C', root, 'extension/*'], { windowsHide: true })
const extension = join(root, 'extension')
const { definition } = await register('linux', join(extension, 'dist/extension.cjs'))
const profiles = {}
const resolvers = new Map()
definition.setup({
  channel: { handle() {} }, settings: { registerDefinitions() {}, registerPage() {}, onChanged() {}, get: () => ({ values: {} }) },
  tools: {
    registerDynamic(tool, profile, discover) {
      profiles[tool] = profile
      resolvers.set(tool, discover)
      return true
    },
    async check(tool) { return { tool, status: 'unconfigured' } },
    onChanged() {},
  },
})
assert.deepEqual(Object.keys(profiles), ['xelatex', 'dvisvgm'])
// 授权夹具必须绑定待传输的 Linux 安装内容，不能用开发机或旧版静态清单。
const installation = join(root, 'installation')
mkdirSync(installation)
execFileSync('tar.exe', ['-xf', resolve(process.argv[2]), '-C', installation], { windowsHide: true })
for (const [tool, discover] of resolvers) {
  const extra = await discover(join(installation, 'bin/x86_64-linux', tool), false)
  profiles[tool].runtime.push(...extra)
}
assert(!profiles.xelatex.runtime.some(file => file.endsWith('.dll')))
writeFileSync(join(root, 'profiles.json'), JSON.stringify(profiles))
copyFileSync('test/remoteExternal.cjs', join(root, 'suite.cjs'))
const vault = join(root, 'vault')
mkdirSync(join(vault, 'data'), { recursive: true })
const sample = readFileSync(join(extension, 'examples/tikz/external-data.md'), 'utf8')
const block = sample.match(/^```tikz[\s\S]*?^```/m)[0]
const local = block.replaceAll('../data/', './data/').replace('points.csv', 'remote.csv')
writeFileSync(join(vault, 'A.md'), '# External\n\n' + local + '\n\nEnd\n')
copyFileSync(join(extension, 'examples/tikz/points.csv'), join(vault, 'remote.csv'))
copyFileSync(join(extension, 'examples/data/key.png'), join(vault, 'data/key.png'))
const label = readFileSync(join(extension, 'examples/data/label.tex'), 'utf8')
writeFileSync(join(vault, 'data/label.tex'), label.replace('../data/', './data/'))
writeFileSync(join(root, 'case.json'), JSON.stringify({
  suite: 'suite.cjs', extension: 'extension', vault: 'vault', tools: resolve(process.argv[2]),
  bin: 'bin/x86_64-linux', configureTools: Object.keys(profiles),
}, null, 2))
console.log(join(root, 'case.json'))
