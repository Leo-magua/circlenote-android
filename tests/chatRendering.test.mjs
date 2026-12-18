import assert from 'node:assert/strict'
import test from 'node:test'
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const folder=mkdtempSync(join(tmpdir(),'circlenote-render-test-'))
const result=buildSync({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import Answer from './src/components/ChatAnswer';import Message from './src/components/ChatMessage';export const answer=(content)=>renderToStaticMarkup(React.createElement(Answer,{content,streaming:false}));export const message=(message)=>renderToStaticMarkup(React.createElement(Message,{message,provider:'hermes'}));`,resolveDir:fileURLToPath(new URL('..',import.meta.url)),loader:'tsx'},bundle:true,jsx:'automatic',platform:'node',format:'cjs',write:false})
const file=join(folder,'renderer.cjs');writeFileSync(file,result.outputFiles[0].contents)
const render=createRequire(import.meta.url)(file);rmSync(folder,{recursive:true,force:true})
test('real answer renders emphasis, lists, tables, and labeled code blocks',()=>{
  const html=render.answer('# Title\n\n**Strong**\n\n- Item\n\n| A | B |\n| --- | --- |\n| One | Two |\n\n```html\n<article>Card</article>\n```')
  for(const fragment of ['<h1>Title</h1>','<strong>Strong</strong>','<li>Item</li>','<table>','aria-label="回答表格"','复制代码','预览 HTML','&lt;article&gt;Card&lt;/article&gt;'])assert.ok(html.includes(fragment),fragment)
  assert.ok(!html.includes('<iframe'))
})
test('unfenced HTML stays literal and unsafe links and images do not execute or load',()=>{
  const html=render.answer('<script>alert(1)</script>\n\n[bad](javascript:alert%281%29)\n\n![image](https://example.test/private.png)')
  assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('href="javascript:'));assert.ok(!html.includes('<img'))
})
test('message keeps provider/date/status while omitting redundant note provenance',()=>{
  const html=render.message({id:'a',role:'assistant',content:'partial',state:'cancelled',provider:'codex',createdAt:1700000000000,note:{id:'a',title:'Earlier A',path:'A.html',format:'.html'}})
  for(const fragment of ['Codex 回答','<time','已停止'])assert.ok(html.includes(fragment),fragment)
  assert.ok(!html.includes('Earlier A'));assert.ok(!html.includes('依据'))
  const legacy=render.message({id:'old',role:'user',content:'question',quote:'quoted text'})
  assert.ok(legacy.includes('引用片段'));assert.ok(legacy.includes('quoted text'));assert.ok(!legacy.includes('<time'))
})

test('user metadata is outside the content bubble and ordinary messages have no copy controls',()=>{
 const html=render.message({id:'user',role:'user',content:'only this question',createdAt:1700000000000,note:{id:'a',title:'A file',path:'A.md',format:'.md'}})
 assert.ok(html.indexOf('message-meta')<html.indexOf('chat-question'))
 assert.ok(html.includes('<div class="chat-question">only this question</div>'))
 assert.ok(!html.includes('A file'));assert.ok(!html.includes('复制'));assert.ok(!html.includes('<button'))
 const answer=render.message({id:'ai',role:'assistant',content:'answer',state:'completed'})
 assert.ok(!answer.includes('复制回答'))
})
