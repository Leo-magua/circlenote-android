import assert from 'node:assert/strict'
import test from 'node:test'
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const folder=mkdtempSync(join(tmpdir(),'cn-sources-'))
const built=buildSync({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {MemoryRouter} from 'react-router';import Directory from './src/components/NoteDirectory';export const render=(props)=>renderToStaticMarkup(<MemoryRouter><Directory {...props} onRefresh={()=>{}} onRemove={()=>true} loading={false}/></MemoryRouter>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,loader:{'.svg':'dataurl'},platform:'node',format:'cjs',jsx:'automatic',write:false,logLevel:'silent'})
const file=join(folder,'render.cjs');writeFileSync(file,built.outputFiles[0].contents);const {render}=createRequire(import.meta.url)(file);rmSync(folder,{recursive:true,force:true})
const connector=(id)=>({id,name:`来源-${id}`,type:'本地服务',address:'https://example.test',port:'',path:id})
const props={connectors:['ready','error','loading'].map(connector),sources:{ready:{status:'ready'},error:{status:'error'},loading:{status:'loading'}},notes:[{id:'n',connectorId:'ready',path:'note.md',title:'文件',folders:[],ext:'.md'}]}
global.window={location:{origin:'https://example.test'}}
test('only successfully connected sources and their counts appear',()=>{global.localStorage={getItem:()=>null};const html=render(props);assert.ok(html.includes('来源-ready'));assert.ok(!html.includes('来源-error'));assert.ok(!html.includes('来源-loading'));assert.ok(html.includes('1 份笔记'))})
test('persisted collapsed sources keep controls but hide files',()=>{global.localStorage={getItem:()=>JSON.stringify({ready:true})};const html=render(props);assert.ok(html.includes('展开来源 来源-ready'));assert.ok(html.includes('aria-expanded="false"'));assert.ok(!html.includes('tree-filename'))})
test('failed sources lead to source management instead of a dead directory',()=>{global.localStorage={getItem:()=>null};const html=render({...props,connectors:[connector('error')],sources:{error:{status:'error'}}});assert.ok(html.includes('没有已连接的来源'));assert.ok(html.includes('管理来源'));assert.ok(!html.includes('来源-error'))})

test('GitHub HTML uses the selected note route alongside native notes',()=>{
  global.localStorage={getItem:()=>null}
  const github={sources:[{id:'123',repo:'owner/repo',label:'项目',folder:'pages',files:[{name:'a.html',cached:true}]}]}
  const html=render({...props,github,selectedId:'github:123/a.html'})
  assert.match(html,/href="\/note\/github%3A123%2Fa.html"/)
  assert.match(html,/aria-current="page"/)
  assert.ok(html.includes('2 份笔记'))
  assert.ok(html.includes('来源-ready'))
})
