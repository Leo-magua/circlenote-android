import { test } from 'node:test'
import assert from 'node:assert/strict'
import { noteHref, noteResource, relativeNotePath } from '../src/lib/noteResources.ts'
const source = { connectorId: 'book', projectId: '项目', path: 'docs/page.html', base: 'http://localhost:3100' }
test('resolve sibling notes, Unicode and anchors without changing file format', () => {
  assert.deepEqual(relativeNotePath('../介绍.md#标题', source.path), { path: '介绍.md', hash: '#标题' })
  assert.equal(noteHref('next.md', source), '/note/book%3Adocs%2Fnext.md')
  assert.equal(noteHref('#内容', source), '#内容')
  assert.equal(noteResource('../assets/图片.svg', source), 'http://localhost:3100/api/note-projects/%E9%A1%B9%E7%9B%AE/asset/assets/%E5%9B%BE%E7%89%87.svg')
})
test('reject root escapes, hidden paths and executable URLs', () => {
  for (const value of ['../../secret.md', '../.hidden/file.md', '%2e%2e/%2e%2e/out.md', 'next\\file.md', '%00file.md']) assert.equal(relativeNotePath(value, source.path), undefined)
  for (const value of ['javascript:alert(1)', 'data:text/html,<script>', '//unrelated.example/file.md']) assert.equal(noteHref(value, source), undefined)
  assert.equal(noteResource('file:///etc/passwd', source), undefined)
  assert.equal(noteResource('../secret.json', source), undefined)
  assert.equal(noteResource('https://user:password@example.com/image.png', source), undefined)
})
test('allow external links and HTTPS images while removing credential URLs', () => {
  assert.equal(noteHref('https://example.com/docs'), 'https://example.com/docs')
  assert.equal(noteHref('https://user:password@example.com/docs'), undefined)
  assert.equal(noteResource('https://example.com/image.png'), 'https://example.com/image.png')
  assert.equal(noteResource('data:image/png;base64,AA=='), 'data:image/png;base64,AA==')
})
