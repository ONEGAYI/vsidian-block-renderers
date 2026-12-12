// P0 验证备选路线，只有显式提供上游源码时运行。普通 npm test 不依赖该仓库。
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('隔离的离线 Worker：中文混排、宏与数学、外部文件拒绝、错误后恢复', {
  skip: !process.env.TIKZ_NEXT_SOURCE,
  timeout: 60000,
}, async () => {
  const { probeNext } = await import('./next.mjs')
  const result = await probeNext(process.env.TIKZ_NEXT_SOURCE)
  assert.equal(result.offline, true)
  assert.deepEqual(result.unexpected, [])
  assert.deepEqual(result.errors, [])
  assert.ok(result.fonts.length > 0)
  assert.equal(result.samples.chinese.status, 'ok')
  assert.match(result.samples.chinese.text, /采样幅度/)
  assert.match(result.samples.chinese.text, /信号输出/)
  assert.equal(result.samples.missing.status, 'error')
  assert.equal(result.samples.missing.reason, 'missing-file')
  assert.equal(result.samples.macro.status, 'ok')
  for (const id of ['chinese','macro']) assert.ok(result.samples[id].ink > 300, id)
})
