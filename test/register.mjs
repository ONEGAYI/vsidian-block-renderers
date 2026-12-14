import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { runInNewContext } from 'node:vm'
import { Worker } from 'node:worker_threads'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))

export async function register(platform = process.platform, entry = manifest.main, fileSystem = fs) {
  const extension = { id: manifest.publisher + '.' + manifest.name }
  const subscriptions = []
  let definition
  let disposed = false
  const host = {
    registerAddon(owner, addon) {
      assert.equal(owner, extension)
      definition = addon
      return { ok: true, dispose() { disposed = true } }
    },
  }
  const vscode = { env: { language: 'en' }, extensions: { getExtension(id) {
    assert.equal(id, 'onegayi.vsidian')
    return { exports: host, activate: async () => host }
  } } }
  const module = { exports: {} }
  runInNewContext(readFileSync(entry, 'utf8'), {
    module, process: { platform }, setTimeout, clearTimeout, TextDecoder, URL, AbortController,
    Buffer, atob, TextEncoder,
    require(id) {
      if (id === 'node:fs/promises') return fileSystem
      if (id === 'node:path') return path
      if (id === 'node:worker_threads') return { Worker }
      if (id === 'node:crypto') return { createHash }
      assert.equal(id, 'vscode')
      return vscode
    },
  })
  await module.exports.activate({ extension, subscriptions })
  return { definition, subscriptions, disposed: () => disposed }
}
