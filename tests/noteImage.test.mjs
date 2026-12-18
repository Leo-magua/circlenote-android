import test from 'node:test'
import assert from 'node:assert/strict'
import { insertNoteImage, MAX_IMAGE_NOTE_BYTES } from '../src/lib/noteImage.ts'
const image='data:image/png;base64,AA=='
test('Markdown image replaces the selection, escapes the label and separates paragraphs',()=>{
 const result=insertNoteImage('前文\n选中\n后文','.md',image,'图[1].png',3,5)
 assert.equal(result.content,'前文\n\n![图\\[1\\]]('+image+')\n\n后文')
 assert.equal(result.content.slice(result.cursor),'\n后文')
})
test('HTML append stays within body and the image label cannot become markup',()=>{
 const html='<!doctype html><html><body><h1>标题</h1></body></html>'
 const result=insertNoteImage(html,'.html',image,'图"<x>.png',html.length,html.length)
 assert.ok(result.content.indexOf('<img')<result.content.indexOf('</body>'))
 assert.match(result.content,/alt="图&quot;&lt;x&gt;"/)
 assert.match(result.content,/<h1>标题<\/h1>/)
})
test('invalid image URLs and oversized notes leave the original untouched',()=>{
 for(const bad of ['javascript:alert(1)','data:image/svg+xml;base64,AA==','data:image/png;base64,AA==" onerror="x'])assert.throws(()=>insertNoteImage('正文','.html',bad,'图片',0,0),/无效/)
 assert.throws(()=>insertNoteImage('a'.repeat(MAX_IMAGE_NOTE_BYTES),'.md',image,'图片',0,0),/2 MB/)
})
