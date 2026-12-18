import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE)
const entry=`import React from 'react';import{createRoot}from'react-dom/client';import{BrowserRouter}from'react-router';import App from './src/App';import ChatProvider from './src/components/ChatProvider';
window.files={'图片验收.html':'<!doctype html><html><body><h1>HTML 图片验收</h1><p>原来的正文</p></body></html>','图片验收.md':'# Markdown 图片验收\\n\\n原来的正文'};window.ledgers={};window.versions={};window.connected=false;window.imports=0;window.remoteCalls=0;
window.native=async(name,key,a)=>{if(name!=='LocalNotebook')throw Error('Unexpected plugin '+name+'.'+key);
 const project={id:'CircleNote',name:'本地笔记',path:'CircleNote',assetRoot:'file:///fixture'};
 if(key==='projects')return {projects:[project]};if(key==='tree')return {tree:{type:'dir',name:'CircleNote',path:'',children:Object.keys(window.files).map(path=>({path,name:path,type:'file',ext:path.endsWith('.md')?'.md':'.html'}))}};
 if(key==='read')return {content:window.files[a.path],ext:a.path.endsWith('.md')?'.md':'.html',mtime:1,editable:true};if(key==='artifactsList')return {artifacts:window.ledgers};if(key==='artifactRead')return window.versions[a.versionId];
 if(key==='artifactSave'){const n=(window.ledgers[a.path]?.versions.length??0)+1,id=String(Object.keys(window.versions).length+1).padStart(32,'0');const version={id,number:n,parentId:a.parentId,format:a.format,created:Date.now(),provenance:a.provenance,title:'编辑保存'};window.versions[id]={...version,content:a.content,source:{content:window.files[a.path],format:a.format,path:a.path,projectId:a.projectId}};const ledger={currentId:id,versions:[...(window.ledgers[a.path]?.versions??[]),version]};window.ledgers[a.path]=ledger;return {version,ledger}}
 throw Error('Unexpected notebook method '+key)};
window.http=async a=>{window.remoteCalls++;if(!window.connected)throw Error('Mac mini 未连接');const u=new URL(a.url);if(u.pathname==='/api/note-projects')return {status:200,data:{projects:[{id:'Remote',path:'/remote',name:'Mac mini'}]}};if(u.pathname==='/api/circlenote/annotations'){window.imports++;return {status:200,data:{revision:1,annotations:JSON.parse(a.data).changes.map(c=>c.value)}}};if(u.pathname==='/api/circlenote/artifacts')return {status:200,data:{artifacts:{}}};if(u.pathname.endsWith('/tree'))return {status:200,data:{tree:{type:'dir',children:[]}}};throw Error('Unexpected URL '+a.url)};
window.mount=()=>{localStorage.clear();localStorage.setItem('circlenote.connectors.v2',JSON.stringify([{id:'local',name:'本地笔记',address:location.origin,port:'',path:'CircleNote',type:'本地服务'},{id:'mac',name:'Mac mini',address:'https://mac.test',port:'',path:'/remote',type:'本地服务'}]));window.legacyKey='circlenote.interaction.v1:https://mac.test:mac:旧笔记.md';window.legacy=JSON.stringify({provider:'hermes',conversations:{},annotations:[{id:'old',text:'离线保留的批注',quote:'正文',created:'2026-10-31'}]});localStorage.setItem(window.legacyKey,window.legacy);createRoot(document.getElementById('root')).render(<BrowserRouter><ChatProvider><App/></ChatProvider></BrowserRouter>)};
window.mount();`
const result=await build({stdin:{contents:entry,loader:'tsx',resolveDir:resolve('.')},bundle:true,format:'iife',jsx:'automatic',write:false,define:{'import.meta.env':JSON.stringify({VITE_OFFLINE:'1'})},loader:{'.css':'empty','.svg':'dataurl'},plugins:[{name:'native-fixture',setup(b){b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'native',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const Capacitor={getPlatform:()=> 'android',convertFileSrc:v=>v};export const CapacitorHttp={request:a=>window.http(a)};export const registerPlugin=name=>new Proxy({},{get:(_,key)=>a=>window.native(name,key,a)});`}))}}]})
const css=['src/index.css','src/structure.css','src/components/voiceInput.css','src/components/ResultTimeline.css','src/spatial.css'].map(p=>readFileSync(p,'utf8')).join('\n')
const html='<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+':root{--safe-area-inset-top:32px;--safe-area-inset-bottom:24px;--safe-area-inset-left:8px;--safe-area-inset-right:8px}</style><div id="root"></div><script src="/bundle.js"></script>'
const server=createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('content-type','text/javascript; charset=utf-8');res.end(result.outputFiles[0].text)}else{res.setHeader('content-type','text/html; charset=utf-8');res.end(html)}})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
const checks=[];mkdirSync('artifacts',{recursive:true})
try{
 const page=await browser.newPage({viewport:{width:1086,height:1176}}),errors=[]
 page.on('pageerror',e=>errors.push(e.stack))
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.getByRole('link').filter({hasText:'图片验收.html'}).waitFor()
 await page.waitForFunction(()=>window.remoteCalls>0)
 assert.equal(await page.locator('.demo-app>.storage-error').count(),0)
 assert.equal(await page.evaluate(()=>localStorage.getItem(window.legacyKey)===window.legacy),true)
 checks.push('Mac offline: no global migration banner; original annotation data retained')
 await page.evaluate(()=>{window.connected=true;window.dispatchEvent(new Event('online'))})
 await page.waitForFunction(()=>localStorage.getItem(window.legacyKey+':annotations-migrated.v1')==='1')
 assert.equal(await page.evaluate(()=>window.imports),1)
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForTimeout(50)
 assert.equal(await page.evaluate(()=>window.imports),1)
 checks.push('connection recovery imports old annotations automatically once without reload')
 const directory=await page.locator('.directory-head').boundingBox(),header=await page.locator('.reader-header').boundingBox()
 assert.ok(directory.y>=32&&header.y>=32,{directory,header})
 assert.equal(Math.round(directory.y),32);assert.equal(Math.round(header.y),32)
 for(const selector of ['.directory-head','.reader-header']){
  const bar=page.locator(selector)
  assert.equal((await bar.boundingBox()).height,48)
  assert.equal(await bar.evaluate(el=>getComputedStyle(el).backgroundColor),selector==='.reader-header'?'rgb(255, 255, 255)':'rgba(0, 0, 0, 0)')
  assert.equal(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth),true)
 }
 assert.equal(await page.locator('.browse-dock .browse-switch').count(),1)
 checks.push('compact headers stay aligned with navigation in the bottom dock')
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=240;c.height=140;const x=c.getContext('2d');x.fillStyle='#f5e9d4';x.fillRect(0,0,240,140);x.fillStyle='#f54001';x.fillRect(20,25,60,60);x.fillStyle='#302820';x.font='20px sans-serif';x.fillText('CircleNote',90,62);return c.toDataURL('image/png').split(',')[1]})
 const image={name:'验收图片.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}
 for(const ext of ['html','md']){
  await page.getByRole('link').filter({hasText:'图片验收.'+ext}).click()
  await page.getByRole('button',{name:'切换到编辑模式',exact:true}).click()
  const editor=page.getByRole('textbox',{name:'笔记原文编辑器'})
  assert.equal(await page.locator('.reader-header').getByRole('button',{name:'插入图片'}).count(),1)
  const tools=await page.locator('.reader-header').boundingBox()
  assert.equal((await editor.boundingBox()).y,tools.y+tools.height)
  await editor.focus();await editor.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length))
  const choose=page.waitForEvent('filechooser');await page.getByRole('button',{name:'插入图片',exact:true}).click();await(await choose).setFiles(image)
  await page.waitForFunction(()=>document.querySelector('.note-source-editor')?.value.includes('data:image/png;base64,'))
  const body=await editor.inputValue();assert.ok(body.includes(ext==='html'?'<img':'![验收图片]'))
  if(ext==='html')assert.ok(body.indexOf('<img')<body.indexOf('</body>'))
  await page.getByRole('button',{name:'保存笔记',exact:true}).click()
  await page.getByRole('button',{name:'切换到编辑模式',exact:true}).waitFor()
  if(ext==='html')await page.waitForFunction(()=>{const img=document.querySelector('.real-note-scroll iframe')?.contentDocument?.querySelector('img');return img?.complete&&img.naturalWidth===240})
  else await page.waitForFunction(()=>{const img=document.querySelector('.markdown-note img');return img?.complete&&img.naturalWidth===240})
  await page.screenshot({path:'artifacts/feedback-image-'+ext+'.png'})
  checks.push(ext+': real file chooser, caret insertion, save version and image preview')
 }
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100)
 assert.ok((await page.locator('.reader-header').boundingBox()).y>=32)
 await page.getByRole('button',{name:'展开笔记目录',exact:true}).click()
 assert.ok((await page.locator('.directory-head').boundingBox()).y>=32)
 await page.screenshot({path:'artifacts/feedback-safe-area-portrait.png'})
 checks.push('portrait and unfolded layouts reserve top, bottom and side insets once')
 assert.deepEqual(errors,[])
 writeFileSync('artifacts/feedback-browser-verification.json',JSON.stringify({passed:checks.length,native:'fixture',safeArea:'injected CSS variables',checks},null,2))
 console.log(JSON.stringify({passed:checks.length,checks},null,2))
}finally{await browser.close();await new Promise(r=>server.close(r))}
