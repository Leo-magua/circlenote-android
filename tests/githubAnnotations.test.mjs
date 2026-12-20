import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = mkdtempSync(join(tmpdir(), 'cn-gh-ann-'))
const built = buildSync({
  stdin: {
    contents: `export { githubAnnotationIO } from './src/services/annotations'; export { AnnotationSync, applyAnnotationChanges } from './src/lib/annotationSync';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  logLevel: 'silent',
})
const bundleFile = join(folder, 'ann.cjs')
writeFileSync(bundleFile, built.outputFiles[0].contents)
const { githubAnnotationIO, AnnotationSync, applyAnnotationChanges } = createRequire(import.meta.url)(bundleFile)
rmSync(folder, { recursive: true, force: true })

function memoryStorage() {
  const data = new Map()
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, String(v)) },
    removeItem: k => { data.delete(k) },
  }
}

test('githubAnnotationIO migrates local annotations once and merges concurrent remote edits', async () => {
  let remote = { revision: 0, annotations: [] }
  let writes = 0
  const api = {
    async readAnnotations() {
      return { revision: remote.revision, annotations: structuredClone(remote.annotations) }
    },
    async writeAnnotations({ changes, importLegacy }) {
      writes++
      if (importLegacy) {
        const map = new Map(remote.annotations.map(a => [a.id, a]))
        for (const c of changes) {
          if (c.value && !map.has(c.id)) map.set(c.id, c.value)
        }
        remote = { revision: remote.revision + 1, annotations: [...map.values()] }
      } else {
        remote = {
          revision: remote.revision + 1,
          annotations: applyAnnotationChanges(remote.annotations, changes),
        }
      }
      return { revision: remote.revision, annotations: structuredClone(remote.annotations) }
    },
  }

  const storage = memoryStorage()
  const key = 'circlenote.interaction.v1:local:github:abc/daily/note.md'
  const legacy = [{ id: 'a1', quote: '旧批注', text: '需要整理', created: '2026-12-20T00:00:00Z' }]
  let visible = legacy
  const statuses = []
  const io = githubAnnotationIO({ sourceId: 'abc', name: 'daily/note.md', connected: true }, key, storage, api)
  const sync = new AnnotationSync(io, storage, key + ':journal', legacy, next => { visible = next }, s => statuses.push(s.state))

  await sync.start()
  assert.equal(writes, 1)
  assert.equal(remote.annotations.length, 1)
  assert.equal(visible[0].text, '需要整理')

  // Simulate another device adding a2 remotely while phone edits a1
  remote = {
    revision: 2,
    annotations: [
      ...remote.annotations,
      { id: 'a2', quote: '电脑端补充', text: '由 Agent 审阅', created: '2026-12-20T00:05:00Z' },
    ],
  }
  sync.update([{ ...legacy[0], text: '已修改' }])
  await sync.flush()

  assert.equal(writes, 2)
  assert.equal(visible.length, 2)
  assert.equal(visible.find(a => a.id === 'a1')?.text, '已修改')
  assert.equal(visible.find(a => a.id === 'a2')?.text, '由 Agent 审阅')
  assert.equal(statuses.at(-1), 'saved')
  sync.close()
})
