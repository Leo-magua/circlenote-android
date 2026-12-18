import test from 'node:test'
import assert from 'node:assert/strict'
import { projectView, applyProjectEdits, replaceMarkdown, checkProjectForPublish } from '../src/lib/projectProjection.ts'

const encoded=String.raw`<script id="source" type="application/json">{"md":"# 标题\n\n原文 A\u0026B 😀\n\n## 任务\n\n[原文](https://example.com)","rows":[{"id":"1","title":"原文","expected":"原文"}]}</script>`+'<script>runOriginal()</script>'
const hit=(part,text,start=0)=>({part,start,end:start+text.length,text})

test('replace only the second occurrence even in a different inline HTML element',()=>{
  const html='<style>p{color:red}</style><p>重复 <b>重复</b></p><script>重复</script>'
  assert.equal(applyProjectEdits(html,[hit(1,'重复')],['A < B & C']),html.replace('<b>重复','<b>A &lt; B &amp; C'))
  assert.throws(()=>applyProjectEdits(html,[hit(1,'其他')],['丢失']))
})
test('select multiple segments, including HTML entities and emoji',()=>{
  const html='<p>A&amp;B <b>😃 已读</b></p>'
  assert.equal(applyProjectEdits(html,[hit(0,'&',1),hit(1,'已读',3)],['和','待读']),'<p>A和B <b>😃 待读</b></p>')
  assert.throws(()=>applyProjectEdits(html,[hit(0,'A&'),hit(0,'&B',1)],['a','b']))
})
test('embedded markdown, links and cases have independent source positions',()=>{
  const view=projectView(encoded)
  assert.equal(view.markdown.text.split('\n')[2],'原文 A&B 😀')
  const part=view.segments.findIndex(s=>s.text==='原文 A&B 😀')
  const edited=applyProjectEdits(encoded,[hit(part,'😀',7)],['调整'])
  assert.equal(edited,encoded.replace('😀','调整'))
  assert.equal(applyProjectEdits(encoded,[hit(view.segments.length-1,'原文')],['其他']),encoded.replace('"expected":"原文"','"expected":"其他"'))
  assert.ok(!view.preview.includes('runOriginal'))
  assert.ok(view.preview.includes('href="https://example.com"'))
  assert.ok(!view.preview.includes('<script'))
})
test('markdown and selected edits cannot break out of JSON',()=>{
  const value='</script><script>x()</script>\n"'
  const edited=replaceMarkdown(encoded,value)
  assert.ok(!edited.includes('</script><script>x()'))
  assert.equal(projectView(edited).markdown.text,value)
  assert.ok(edited.endsWith(encoded.slice(encoded.indexOf(',"rows"'))))
  const result=applyProjectEdits(encoded,[hit(0,'标题')],[value])
  assert.equal(projectView(result).markdown.text,projectView(encoded).markdown.text.replace('标题',value))
})

test('reject malformed embedded project data before publishing',()=>{
  assert.throws(()=>checkProjectForPublish(encoded,encoded.replace('{"md"','{{"md"')))
  assert.throws(()=>checkProjectForPublish(encoded,''))
  checkProjectForPublish(encoded,replaceMarkdown(encoded,'# 新标题'))
})
