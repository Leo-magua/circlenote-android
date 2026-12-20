import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = mkdtempSync(join(tmpdir(), 'cn-nb-sync-'))
const built = buildSync({
  stdin: {
    contents: `
      export { formatSyncBadge } from './src/hooks/useNotebookSync';
      export { primarySyncAnnotationIO } from './src/services/annotations';
      export { AnnotationSync, applyAnnotationChanges } from './src/lib/annotationSync';
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  logLevel: 'silent',
})
const bundleFile = join(folder, 'sync.cjs')
writeFileSync(bundleFile, built.outputFiles[0].contents)
const { formatSyncBadge, primarySyncAnnotationIO, AnnotationSync, applyAnnotationChanges } =
  createRequire(import.meta.url)(bundleFile)
rmSync(folder, { recursive: true, force: true })

function memoryStorage() {
  const data = new Map()
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, String(v)) },
    removeItem: k => { data.delete(k) },
  }
}

test('formatSyncBadge formats configured, disconnected, syncing, error, and synced states', () => {
  assert.equal(formatSyncBadge(null, false), '')
  assert.equal(formatSyncBadge({ configured: false, connected: false, syncing: false, lastSyncAt: 0, headSha: '', lastError: '', lastSummary: '' }, false), '')
  assert.equal(formatSyncBadge({ configured: true, connected: false, syncing: false, provider: 'vault', lastSyncAt: 0, headSha: '', lastError: '', lastSummary: '' }, false), '私有云未连接')
  assert.equal(formatSyncBadge({ configured: true, connected: false, syncing: false, provider: 'github', lastSyncAt: 0, headSha: '', lastError: '', lastSummary: '' }, false), 'GitHub未连接')
  assert.equal(formatSyncBadge({ configured: true, connected: true, syncing: false, provider: 'vault', lastSyncAt: 0, headSha: '', lastError: '', lastSummary: '' }, true), '同步中…')
  assert.equal(formatSyncBadge({ configured: true, connected: true, syncing: false, provider: 'vault', lastSyncAt: 0, headSha: '', lastError: '离线', lastSummary: '' }, false), '待同步 · 私有云')
  assert.equal(formatSyncBadge({ configured: true, connected: true, syncing: false, provider: 'vault', lastSyncAt: 1, headSha: 'abc', lastError: '', lastSummary: '' }, false), '已同步 · 私有云')
  assert.equal(formatSyncBadge({ configured: true, connected: true, syncing: false, provider: 'github', lastSyncAt: 1, headSha: 'abc', lastError: '', lastSummary: '' }, false), '已同步 · GitHub')
})

test('primarySyncAnnotationIO migrates local annotations once and merges concurrent cloud edits', async () => {
  let remote = { revision: 0, annotations: [] }
  const calls = []
  const api = {
    async readAnnotations({ path, force }) {
      calls.push({ op: 'read', path, force })
      return { revision: remote.revision, annotations: structuredClone(remote.annotations) }
    },
    async writeAnnotations({ path, changes, importLegacy }) {
      calls.push({ op: 'write', path, importLegacy, count: changes.length })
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
  const key = 'circlenote.interaction.v1:local:CircleNote/daily/plan.md'
  const legacy = [{ id: 'a1', quote: '本机批注', text: '离线写的', created: '2026-12-20T01:00:00Z' }]
  let visible = legacy
  const statuses = []
  const io = primarySyncAnnotationIO('daily/plan.md', true, key, storage, api)
  const sync = new AnnotationSync(io, storage, key + ':journal', legacy, next => { visible = next }, s => statuses.push(s.state))

  await sync.start()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].op, 'write')
  assert.equal(calls[0].importLegacy, true)
  assert.equal(calls[0].path, 'daily/plan.md')
  assert.equal(remote.annotations.length, 1)

  // Concurrent edit from desktop Agent while phone updates a1
  remote = {
    revision: 2,
    annotations: [
      ...remote.annotations,
      { id: 'a2', quote: '桌面端补充', text: 'Agent 批注', created: '2026-12-20T01:10:00Z' },
    ],
  }
  sync.update([{ ...legacy[0], text: '手机更新' }])
  await sync.flush()

  assert.equal(visible.length, 2)
  assert.equal(visible.find(a => a.id === 'a1')?.text, '手机更新')
  assert.equal(visible.find(a => a.id === 'a2')?.text, 'Agent 批注')
  assert.equal(statuses.at(-1), 'saved')
  sync.close()
})
