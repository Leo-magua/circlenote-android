import test from 'node:test'
import assert from 'node:assert/strict'
import { usesSourceFolders, sourceFolders, phoneNotePath } from '../src/lib/notebookFolders.ts'

test('only the connected CogniHub Vault uses source folders', () => {
  const source = { connected: true, provider: 'vault', folder: 'CogniHub' }
  assert.equal(usesSourceFolders(source), true)
  assert.equal(usesSourceFolders({ ...source, provider: 'github' }), false)
  assert.equal(usesSourceFolders({ ...source, folder: 'Other' }), false)
  assert.equal(usesSourceFolders({ ...source, connected: false }), false)
  assert.equal(usesSourceFolders(undefined), false)
  assert.equal(usesSourceFolders(null), false)
})

test('phone creation keeps subfolders and avoids repeated source prefixes', () => {
  assert.equal(phoneNotePath('示例.html'), '手机笔记/示例.html')
  assert.equal(phoneNotePath('拾念/记一笔/日期/笔记.md'), '手机笔记/拾念/记一笔/日期/笔记.md')
  assert.equal(phoneNotePath('手机笔记/a.txt'), '手机笔记/a.txt')
  assert.equal(phoneNotePath('CogniHub/资料/a.md'), 'CogniHub/资料/a.md')
  assert.equal(phoneNotePath('CogniHub.md'), '手机笔记/CogniHub.md')
})

test('group old root notes without mutating their underlying paths', () => {
  const old = ['旧目录']
  assert.deepEqual(sourceFolders(old), ['手机笔记', '旧目录'])
  assert.deepEqual(old, ['旧目录'])
  assert.deepEqual(sourceFolders([]), ['手机笔记'])
  assert.deepEqual(sourceFolders(['CogniHub']), ['CogniHub'])
  assert.deepEqual(sourceFolders(['手机笔记', '子目录']), ['手机笔记', '子目录'])
})
