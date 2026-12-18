import test from 'node:test'
import assert from 'node:assert/strict'
import { noteDate } from '../src/lib/noteDate.ts'
import { blankNoteContent, isPageNote } from '../src/lib/pageNote.ts'

test('directory dates accept Unix seconds and milliseconds without showing January 1970', () => {
  const ms = Date.parse('2026-11-04T16:00:00Z')
  assert.equal(noteDate(ms / 1000), noteDate(ms))
  assert.match(noteDate(ms / 1000), /11月4日/)
  assert.match(noteDate(Date.parse('2025-11-04T16:00:00Z') / 1000), /2025/)
})
test('missing and invalid modification times leave the date blank', () => {
  for (const value of [undefined, null, 0, -1, NaN, Infinity, 1e30, '1793808000']) assert.equal(noteDate(value), '')
})
test('new notes start with empty content and page HTML escapes the chosen title', () => {
  const html = blankNoteContent('a<&".html')
  assert.match(html, /<title>a&lt;&amp;&quot;<\/title>/)
  assert.match(html, /<body data-circlenote-page="1"><\/body>/)
  assert.ok(isPageNote(html))
  assert.equal(isPageNote('<p>authored HTML</p>'), false)
  for (const name of ['blank.md', 'blank.markdown', 'blank.txt']) assert.equal(blankNoteContent(name), '')
})
