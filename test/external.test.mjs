import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { SDK_BRIDGE_REGISTRY_GLOBAL } from '../tools/sdkBridge.mjs'
import { inspectWave } from './paint.mjs'

// 只从组件公开登记的挂载入口驱动；模拟平台的逐次真实手势、来源租约与撤权。
async function fixture(t, appearance = 'original') {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  page.setDefaultTimeout(2000)
  await page.setContent('<main id="block"></main>')
  await page.addScriptTag({ path: 'dist/editor.js' })
  await page.evaluate(async ({ key, appearance }) => {
    const [{ factory }] = window[key]
    let renderer
    const a = { id: 'A' }, b = { id: 'B' }
    const label = src => src === a ? 'A' : src === b ? 'B' : 'wrong'
    const gesture = e => e ? e.isTrusted && e.target.isConnected : undefined
    const listeners = new Set()
    window.invalidate = origin => {
      for (const item of listeners) if (!origin || origin === label(item.src)) item.fn()
    }
    window.queries = []
    window.filesRead = []
    window.watching = new Map()
    window.change = (reference, kind = 'changed', visible = true) =>
      watching.get(reference)?.({ kind, visible })
    window.reads = []
    window.runs = []
    window.permissions = {}
    window.fragments = {}
    window.allowed = true
    window.grant = true
    let lang = 'en', onLanguage
    window.language = value => { lang = value; onLanguage?.(value) }
    await factory({
      locale: { get: () => lang, onChange(fn) { onLanguage = fn; return () => { onLanguage = undefined } } },
      channel: { async request(topic, revision) {
        if (revision !== null) return { ok: false }
        return { ok: true, result: {
          revision: 0, tools: { xelatex: 'available', dvisvgm: 'available' }, toolsRevision: 1,
          effective: { wavedrom: { enabled: false, aliases: [] },
            tikz: { enabled: true, aliases: [], engine: 'system', systemPreamble: '', appearance, width: 'fit' } },
        } }
      } },
      renderers: {
        register(spec) { renderer = spec; return { dispose() {} } },
        references: {
          async query(src, reference) {
            queries.push([label(src), reference])
            return { status: permissions[reference] ?? 'allowed' }
          },
          async read(src, reference) {
            filesRead.push(reference)
            const check = await this.query(src, reference)
            return check.status === 'allowed'
              ? { status: 'allowed', bytes: new TextEncoder().encode(fragments[reference] ?? '') } : check
          },
          async request(src, reference, event) {
            reads.push([label(src), reference, gesture(event)])
            if (window.hold) await new Promise(resolve => { window.finish = resolve })
            return grant ? { status: 'allowed', bytes: new Uint8Array([reads.length]) } : { status: 'denied' }
          },
          onDidInvalidate(src, fn) {
            const item = { src, fn }
            listeners.add(item)
            return { dispose() { listeners.delete(item) } }
          },
          watch(src, ref, fn) {
            if (!filesRead.includes(ref) || watching.has(ref)) throw Error('watch before read or duplicate')
            watching.set(ref, fn)
            return { dispose() { watching.delete(ref) } }
          },
        },
        execution: { async run(src, job, { event, signal }) {
          runs.push({ source: label(src), job, gesture: gesture(event) })
          if (!allowed && !event) return { status: 'permission-required', tool: 'xelatex', diagnostics: [] }
          if (window.fail) return { diagnostics: [], ...window.fail }
          if (window.slow) await new Promise(resolve => {
            signal.onabort = () => { window.aborted = true }
            window.finish = resolve
          })
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50">' +
            '<rect width="' + (src === b ? 48 : 14) + '" height="30"/></svg>'
          return { status: 'ok', diagnostics: [], outputs: [{ name: 'out.svg', bytes: new TextEncoder().encode(svg) }] }
        } },
      }, onDispose() {},
    })
    window.mount = (code, origin = 'A', mode = 'reading') => renderer.mount(block, code, {
      language: 'tikz', mode, source: origin === 'A' ? a : origin === 'B' ? b : undefined,
      revealLine(line, event) { window.hit = [line, gesture(event)]; return true },
    })
    window.release = () => renderer.release(block)
    window.popup = code => renderer.exportSvg(code, 'tikz', { language: 'tikz', mode: 'reading', source: b })
  }, { key: SDK_BRIDGE_REGISTRY_GLOBAL, appearance })
  const block = page.locator('#block')
  return { page, block, image: block.locator('img[alt="TikZ"]'), source: block.locator('pre') }
}

test('只转交字面表格、片段和 PNG；保留行号与路径原文，去重且不把路径写入编译副本', async t => {
  const { page, image } = await fixture(t)
  const code = String.raw`\documentclass{standalone}
\usepackage{pgfplots,graphicx}
\begin{document}
% \input{ignore.tex}
\\input{not-real.tex}
\begin{tikzpicture}
\addplot+[mark={*},tooltip={x[y]}] table[x=t,y=a,col sep=comma] {./同 名.csv};
\addplot3 table {./同 名.csv};
\pgfplotstableread[col sep=comma]{/other/a.csv}\tab
\input % explanation
  {../parts/标记.tex}
\node {\includegraphics[width=5mm]{C:/figs/dot.png}};
\addplot table {x y
1 2};
\node{table{unrelated.csv}};
\input{\dynamic}
\input{program.exe}
\end{tikzpicture}
\end{document}`
  await page.evaluate(code => mount(code, 'B'), code)
  await image.waitFor()
  const { job, source } = await page.evaluate(() => runs[0])
  assert.equal(source, 'B')
  assert.deepEqual(job.inputs.slice(1), [
    { name: 'br1.csv', reference: './同 名.csv' },
    { name: 'br2.csv', reference: '/other/a.csv' },
    { name: 'br3.tex', reference: '../parts/标记.tex' },
    { name: 'br4.png', reference: 'C:/figs/dot.png' },
  ])
  assert.deepEqual(await page.evaluate(() => queries), job.inputs.slice(1).map(i => ['B', i.reference]))
  const expected = job.inputs.slice(1).reduce((s, { name, reference }) => s.replaceAll(reference, name), code)
  assert.equal(job.inputs[0].text.split('\n').slice(4).join('\n'), expected)
})

test('首次缺表格或暂不可读都能静默重试；补文件后出图，缺权才另行申请', async t => {
  const { page, source, block, image } = await fixture(t)
  const code = '\\addplot table {points.csv};'
  await page.evaluate(text => {
    permissions['points.csv'] = 'not-found'
    mount(text, 'B', 'live')
  }, code)
  const retry = block.getByRole('button', { name: 'Render again' })
  const log = block.getByText('Render log', { exact: true })
  const allow = block.getByRole('button', { name: 'Allow reading' })
  assert.match(await block.innerText(), /TikZ file not found:\s*points\.csv/)
  assert.equal(await retry.count(), 1)
  assert.equal(await source.textContent(), code)
  assert.equal(await block.locator('bdi').innerText(), 'points.csv')
  await log.click()
  assert.match(await block.locator('details').innerText(), /Referenced file was not found/)
  assert.doesNotMatch(await block.locator('details').innerText(), /not-found/)
  assert.match(await block.innerText(), /Check the reference in the source note/)
  await page.evaluate(() => language('zh-cn'))
  assert.match(await block.innerText(), /找不到 TikZ 引用的文件：\s*points\.csv[\s\S]*重新渲染[\s\S]*详细日志[\s\S]*未找到引用的文件[\s\S]*补回文件/)
  assert.deepEqual(await page.evaluate(() => filesRead), ['points.csv'])
  await page.evaluate(() => language('en'))
  await page.evaluate(() => { permissions['points.csv'] = 'inaccessible' })
  await retry.click()
  assert.equal(await source.textContent(), code)
  assert.match(await block.innerText(), /Cannot read a file used by TikZ:\s*points\.csv/)
  await log.click()
  assert.match(await block.locator('details').innerText(), /Referenced file cannot be accessed/)
  assert.doesNotMatch(await block.locator('details').innerText(), /\binaccessible\b/)
  assert.equal(await allow.count(), 0)
  assert.deepEqual(await page.evaluate(() => [runs.length, reads.length, watching.size]), [0, 0, 0])
  await page.evaluate(() => { window.permissions = {} })
  await retry.click()
  assert.ok((await image.evaluate(inspectWave)).ink > 100)
  assert.deepEqual(await page.evaluate(() => [runs[0].source, runs[0].gesture, reads.length, watching.size]),
    ['B', undefined, 0, 1])
  await page.evaluate(() => {
    change('points.csv', 'deleted')
    permissions['points.csv'] = 'permission-required'
    window.allowed = false
  })
  await retry.click()
  await allow.waitFor()
  await page.evaluate(() => language('zh-cn'))
  assert.ok(await block.getByRole('button', { name: '允许读取' }).isVisible())
  assert.match(await block.innerText(), /读取权限/)
  assert.deepEqual(await page.evaluate(() => [runs.length, reads.length]), [1, 0])
  await page.evaluate(() => language('en'))
  await allow.click()
  assert.deepEqual(await page.evaluate(() => reads), [['B', 'points.csv', true]])
  assert.equal(await page.evaluate(() => runs.at(-1).gesture), undefined)
  await block.getByRole('button', { name: 'Allow execution' }).click()
  assert.ok((await image.evaluate(inspectWave)).ink > 100)
  assert.equal(await page.evaluate(() => runs.at(-1).gesture), true)
})

test('只监听来源实际读取的表格、转写子图和嵌套图片；删除与不可读区分，恢复重画', async t => {
  const { page, block, image } = await fixture(t)
  await page.evaluate(() => {
    fragments['part.tex'] = '\\includegraphics{one.png}'
    mount('\\input{part.tex}\\addplot table {a.csv};\\input{part.tex}', 'B')
  })
  await image.waitFor()
  const watched = () => page.evaluate(() => [...watching.keys()].sort())
  assert.deepEqual(await watched(), ['a.csv', 'one.png', 'part.tex'])
  await page.evaluate(() => change('one.png', 'deleted'))
  assert.equal(await image.count(), 0)
  assert.match(await block.innerText(), /file not found[\s\S]*one\.png/)
  await page.evaluate(() => change('one.png', 'inaccessible'))
  assert.match(await block.innerText(), /Cannot read[\s\S]*one\.png/)
  assert.equal(await page.evaluate(() => runs.length), 1)
  await page.evaluate(() => change('one.png'))
  await image.waitFor()
  await page.evaluate(() => {
    fragments['part.tex'] = '\\includegraphics{two.png}'
    change('part.tex')
  })
  await image.waitFor()
  assert.deepEqual(await watched(), ['a.csv', 'part.tex', 'two.png'])
  assert.equal(await page.evaluate(() => runs.length), 3)
  await page.evaluate(() => {
    permissions['../pending.png'] = 'permission-required'
    fragments['part.tex'] = '\\includegraphics{../pending.png}'
    change('part.tex')
  })
  await block.getByRole('button', { name: 'Allow reading' }).waitFor()
  assert.deepEqual(await watched(), ['a.csv', 'part.tex'], '新引用未获授权，也不能继续追踪已移除的旧文件')
  await page.evaluate(() => { invalidate(); change('two.png') })
  assert.deepEqual(await watched(), [])
  assert.equal(await image.count(), 0)
})

test('屏外只作废，回到视口才重读；变化和编辑退场都取消编译、拒收迟到结果', async t => {
  const { page, image } = await fixture(t)
  await page.evaluate(() => mount('\\addplot table {a.csv};'))
  await image.waitFor()
  await page.evaluate(() => change('a.csv', 'changed', false))
  assert.equal(await image.count(), 0)
  assert.deepEqual(await page.evaluate(() => [runs.length, filesRead.length]), [1, 1])
  await page.evaluate(() => { window.slow = true; change('a.csv') })
  await page.waitForFunction(() => !!window.finish)
  await page.evaluate(() => language('zh-cn'))
  assert.match(await page.locator('#block').innerText(), /正在绘制 TikZ/)
  await page.evaluate(() => { change('a.csv', 'changed', false); finish() })
  await page.evaluate(() => language('en'))
  assert.equal(await page.locator('#block').innerText(), '\\addplot table {a.csv};')
  assert.ok(await page.evaluate(() => aborted))
  assert.equal(await image.count(), 0)
  await page.evaluate(() => { window.finish = window.aborted = undefined; change('a.csv') })
  await page.waitForFunction(() => !!window.finish)
  await page.evaluate(() => {
    const late = watching.get('a.csv')
    release()
    late({ kind: 'changed', visible: true })
    finish()
  })
  assert.deepEqual(await page.evaluate(() => [aborted, runs.length, filesRead.length, watching.size]), [true, 3, 3, 0])
  assert.equal(await image.count(), 0)
})

test('外部子图中的位图仍相对 B；某个引用拒绝后，另一项的一次许可不跨轮复用', async t => {
  const { page, image, block } = await fixture(t)
  await page.evaluate(() => {
    fragments['part.tex'] = '\\node{\\includegraphics{../key.png}};\\input{part.tex}'
    window.permissions = { '../key.png': 'permission-required', '/data.csv': 'permission-required' }
    mount('\\input{part.tex}\\addplot table {/data.csv};', 'B')
  })
  const read = block.getByRole('button', { name: 'Allow reading' })
  await read.click()
  await page.evaluate(() => { window.grant = false })
  await read.click()
  assert.equal(await page.evaluate(() => runs.length), 0)
  await page.evaluate(() => { window.grant = true })
  await read.click()
  await read.click()
  await image.waitFor()
  assert.deepEqual(await page.evaluate(() => reads), [
    ['B', '/data.csv', true], ['B', '../key.png', true], ['B', '../key.png', true], ['B', '/data.csv', true],
  ])
  assert.equal(await page.evaluate(() => runs[0].job.inputs[1].text), '\\node{\\includegraphics{br3.png}};\\input{br1.tex}')
  assert.deepEqual(await page.evaluate(() => runs[0].job.inputs.slice(2).map(i => [i.name, ...i.bytes])),
    [['br2.csv', 4], ['br3.png', 3]])
})

test('授权逐项绑定真实 B，拒绝仍可重试；仅本次的字节只进这一轮，执行另取可信手势', async t => {
  const { page, image, source, block } = await fixture(t)
  const code = '\\input{../marker.tex}\\node{\\includegraphics{/plots/dot.png}};'
  await page.evaluate(text => {
    window.allowed = false
    window.grant = false
    window.permissions = { '../marker.tex': 'permission-required', '/plots/dot.png': 'permission-required' }
    mount(text, 'B')
  }, code)
  assert.equal(await source.textContent(), code)
  assert.equal(await page.evaluate(() => runs.length + reads.length), 0)
  const read = block.getByRole('button', { name: 'Allow reading' })
  await read.click()
  assert.equal(await source.textContent(), code)
  assert.equal(await image.count(), 0)
  await page.evaluate(() => { window.grant = true })
  await read.click()
  await read.click()
  assert.deepEqual(await page.evaluate(() => reads), [
    ['B', '../marker.tex', true], ['B', '../marker.tex', true], ['B', '/plots/dot.png', true],
  ])
  assert.equal(await page.evaluate(() => runs[0].gesture), undefined)
  await block.getByRole('button', { name: 'Allow execution' }).click()
  const areaB = (await image.evaluate(inspectWave)).ink
  assert.deepEqual(await page.evaluate(() => runs.at(-1).job.inputs.slice(1).map(i => [i.name, ...i.bytes])),
    [['br1.tex', 2], ['br2.png', 3]])
  assert.equal(await page.evaluate(() => runs.at(-1).gesture), true)
  await page.evaluate(() => invalidate())
  assert.equal(await image.count(), 0)
  await page.evaluate(text => mount(text, 'B'), code)
  await read.waitFor()
  assert.equal(await page.evaluate(() => runs.length), 2)
  await page.evaluate(text => { window.allowed = true; window.permissions = {}; mount(text, 'A') }, code)
  const areaA = (await image.evaluate(inspectWave)).ink
  assert.ok(areaA > 0 && areaA < areaB)
  assert.equal(await page.evaluate(() => runs.at(-1).source), 'A')
  assert.equal(await page.evaluate(() => runs.at(-1).job.inputs[1].reference), '../marker.tex')
})

test('无来源、缺文件、越界、断连均不留旧图；撤权后迟到的读取和绘制不得交付', async t => {
  const { page, source, image, block } = await fixture(t)
  const path = '../mark.tex'
  const code = '\\input{' + path + '}'
  await page.evaluate(text => mount(text), code)
  await image.waitFor()
  await page.evaluate(text => mount(text, 'none'), code)
  assert.equal(await source.textContent(), code)
  assert.equal(await image.count(), 0)
  for (const status of ['denied', 'not-found', 'inaccessible', 'too-large', 'expired', 'no-source']) {
    await page.evaluate(({ text, path, status }) => { permissions[path] = status; mount(text) }, { text: code, path, status })
    assert.equal(await source.textContent(), code)
    assert.equal(await image.count(), 0)
  }
  assert.equal(await page.evaluate(() => runs.length), 1)
  await page.evaluate(({ text, path }) => {
    permissions[path] = 'permission-required'; window.hold = true; mount(text)
  }, { text: code, path })
  await block.getByRole('button', { name: 'Allow reading' }).click()
  await page.evaluate(() => { invalidate(); finish() })
  assert.equal(await page.evaluate(() => runs.length), 1)
  await page.evaluate(text => {
    window.finish = undefined; window.permissions = {}; window.slow = true; mount(text, 'B')
  }, code)
  await page.waitForFunction(() => !!window.finish)
  await page.evaluate(() => { invalidate(); finish() })
  assert.ok(await page.evaluate(() => aborted))
  assert.equal(await source.textContent(), code)
  assert.equal(await image.count(), 0)
})

test('弹窗只按 B 静默取外部文件，不复用 A 的一次许可或申请读取与执行', async t => {
  const { page, block, image } = await fixture(t)
  const code = '\\addplot table {../points.csv};'
  await page.evaluate(text => {
    permissions['../points.csv'] = 'permission-required'
    mount(text, 'A')
  }, code)
  await block.getByRole('button', { name: 'Allow reading' }).click()
  await image.waitFor()
  await assert.rejects(page.evaluate(text => popup(text), code))
  // A 在申请后静默复读以判断是否可持续访问；B 只以自己的来源静默读取。
  assert.deepEqual(await page.evaluate(() => queries), [['A', '../points.csv'], ['A', '../points.csv'], ['B', '../points.csv']])
  assert.deepEqual(await page.evaluate(() => reads), [['A', '../points.csv', true]])
  assert.equal(await page.evaluate(() => runs.length), 1)
  await page.evaluate(() => { window.permissions = {}; window.allowed = false })
  await assert.rejects(page.evaluate(text => popup(text), code))
  const svg = await page.evaluate(text => { window.allowed = true; return popup(text) }, code)
  assert.match(svg, /width="48"/)
  assert.deepEqual(await page.evaluate(() => reads), [['A', '../points.csv', true]])
  assert.deepEqual(await page.evaluate(() => runs.slice(1).map(r => [r.source, r.gesture, r.job.inputs[1]])), [
    ['B', undefined, { name: 'br1.csv', reference: '../points.csv' }],
    ['B', undefined, { name: 'br1.csv', reference: '../points.csv' }],
  ])
  await page.evaluate(() => invalidate('A'))
  assert.equal(await image.count(), 0, '弹窗释放不影响原来源的撤权监听')
})

test('外部文件超限显示原路径；含自动配色行时子图与主文同号报错只定位主文原行', async t => {
  const { page, block, source } = await fixture(t, 'dark')
  const code = '\\input{../part.tex}\n\\draww (0,0) -- (1,0);'
  const locate = block.getByRole('button', { name: 'Locate error' })
  await page.evaluate(text => {
    window.fail = { status: 'too-large', reference: '../part.tex' }
    mount(text, 'B', 'live')
  }, code)
  assert.equal(await block.locator('bdi').textContent(), '../part.tex')
  assert.match(await block.innerText(), /exceed the limit.*12 MB.*:\s*\.\.\/part\.tex/)
  assert.equal(await source.textContent(), code)
  assert.equal(await locate.count(), 0)

  const [main, part] = await page.evaluate(() => runs[0].job.inputs)
  assert.match(main.text, /\\AtBeginDocument\{.*\\color/)
  assert.deepEqual(part, { name: 'br1.tex', reference: '../part.tex' })
  const line = main.text.split('\n').findIndex(s => s.includes('\\draww')) + 1
  assert.ok(line > 2)
  const fail = file => page.evaluate(({ text, stdout }) => {
    window.fail = { status: 'error', tool: 'xelatex', diagnostics: [
      { tool: 'xelatex', exitCode: 1, stdout, stderr: '' },
    ] }
    mount(text, 'B', 'live')
  }, { text: code, stdout: './' + file + ':' + line + ': Undefined control sequence.' })
  await fail(part.name)
  await block.getByText('Render log', { exact: true }).click()
  assert.match(await block.innerText(), /br1\.tex:/)
  assert.equal(await locate.count(), 0)
  await fail(main.name)
  await locate.click()
  assert.deepEqual(await page.evaluate(() => hit), [2, true])
})

test('过长或过多的依赖在请求前停止；执行前复核缺权时只申请该文件', async t => {
  const { page, image, source, block } = await fixture(t)
  for (const text of [Array.from({ length: 128 }, (_, i) => '\\input{' + i + '.tex}').join('\n'),
    '\\includegraphics{' + 'p'.repeat(32768) + '.png}']) {
    await page.evaluate(code => mount(code), text)
    assert.equal(await source.textContent(), text)
    assert.equal(await page.evaluate(() => queries.length + reads.length + runs.length), 0)
  }
  await page.evaluate(() => {
    window.fail = { status: 'permission-required', reference: '../points.csv' }
    mount('\\addplot table {../points.csv};')
  })
  const read = block.getByRole('button', { name: 'Allow reading' })
  await read.waitFor()
  await page.evaluate(() => { window.fail = undefined; permissions['../points.csv'] = 'permission-required' })
  await read.click()
  await image.waitFor()
  assert.deepEqual(await page.evaluate(() => reads), [['A', '../points.csv', true]])
  assert.equal(await page.evaluate(() => runs.at(-1).gesture), undefined)
  assert.equal(await page.evaluate(() => runs.at(-1).job.inputs[1].bytes[0]), 1)
})

test('文档和子图只读取、订阅终止前的依赖；弹窗同样不会申请尾部文件', async t => {
  const { page, image } = await fixture(t)
  const code = String.raw`\documentclass{standalone}
\def\unused{\end{document}}
\begin{document}
% \end{document}
\\end{document}
\iffalse\input{dead.tex}\iftrue\end{document}\fi\else\input{part.tex}\fi
\verb|\end{document}|
\addplot table {series.csv};
\end % trailing comment
{document}\input{../unused.tex}`
  const part = String.raw`% \endinput
\def\unused{\endinput}
\includegraphics{first.png}
\endinput \includegraphics{last.png}
\includegraphics{../ignored.png}`.replaceAll('\n', '\r\n')
  await page.evaluate(({ code, part }) => {
    fragments['part.tex'] = part
    mount(code, 'B')
  }, { code, part })
  await image.waitFor()
  const expected = ['part.tex', 'series.csv', 'first.png', 'last.png']
  assert.deepEqual(await page.evaluate(() => filesRead), expected)
  assert.deepEqual(await page.evaluate(() => [...watching.keys()]), expected)
  const [main, sub] = await page.evaluate(() => runs[0].job.inputs)
  assert.ok(main.text.endsWith(code.replace('part.tex', 'br1.tex').replace('series.csv', 'br2.csv')))
  assert.equal(sub.text, part.replace('first.png', 'br3.png').replace('last.png', 'br4.png'))
  await page.evaluate(code => popup(code), code)
  assert.deepEqual(await page.evaluate(() => filesRead), expected.concat(expected))
  await page.evaluate(() => { fragments['part.tex'] = '\\endinput\n\\includegraphics{first.png}'; change('part.tex') })
  await image.waitFor()
  assert.deepEqual(await page.evaluate(() => [...watching.keys()]), ['part.tex', 'series.csv'])
})
