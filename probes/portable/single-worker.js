import { spawn } from 'threads'

// 未修改上游 run-tex.js。用原生 Worker，不触发 threads.Worker 对绝对 URL 的二次包装。
async function render() {
  const base = window.TikzJaxOptions.assetBaseUrl
  const response = await fetch(base + '/run-tex.js')
  if (!response.ok) throw new Error('run-tex.js: ' + response.status)
  const url = URL.createObjectURL(await response.blob())
  const worker = new Worker(url)
  try {
    const engine = await spawn(worker)
    await engine.load(base)
    for (const source of document.querySelectorAll('script[type="text/tikz"]')) {
      const container = source.closest('section')
      try {
        const markup = await engine.texify(source.textContent, { ...source.dataset })
        // 仅处理此探针内的固定样例，不接受笔记输入。
        const template = document.createElement('template')
        template.innerHTML = markup
        const svg = template.content.querySelector('svg')
        if (!svg) throw new Error('无 SVG：' + markup)
        container.replaceChildren(svg)
      } catch (error) {
        console.warn(container.id + ': ' + error.message)
        container.innerText = error.message.split('\n')[0]
      }
      container.dataset.ready = 'true'
    }
  } finally {
    worker.terminate()
    URL.revokeObjectURL(url)
  }
}

render()
