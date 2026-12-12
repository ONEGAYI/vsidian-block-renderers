import { Worker } from 'node:worker_threads'
import type { SpawnWorker } from './portable'

// 只运行宿主逐文件核验后由 readEngine 提取的锁版 Worker。笔记、导言区、资源
// 数据均经 postMessage 结构化复制；不把任意输入拼入程序，不向子线程传递宿主环境。
const bridge = `
  'use strict';
  const { parentPort } = require('node:worker_threads');
  globalThis.self = globalThis;
  self.postMessage = value => parentPort.postMessage(value);
  parentPort.on('message', data => self.onmessage({data}));
`

export const hostWorker: SpawnWorker = (code, message, fail) => {
  const worker = new Worker(bridge + code, { eval: true, env: {}, execArgv: [] })
  worker.on('message', message)
  worker.on('error', fail)
  worker.on('messageerror', fail)
  worker.once('exit', fail)
  return {
    postMessage: data => worker.postMessage(data),
    terminate() {
      worker.off('exit', fail)
      void worker.terminate()
    },
  }
}
