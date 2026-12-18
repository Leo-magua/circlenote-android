import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE)
const entry=`import React from 'react';import{createRoot}from'react-dom/client';import{BrowserRouter}from'react-router';import App from './src/App';import ChatProvider from './src/components/ChatProvider';
window.exports=[];window.prints=[];window.files={'图片验收.html':'<!doctype html><html><head><style>h1{color:purple}</style></head><body><h1>HTML 图片验收</h1><p>原来的正文</p></body></html>','图片验收.md':'# Markdown 图片验收\\n\\n原来的正文'};window.ledgers={};window.versions={};window.connected=false;window.imports=0;window.remoteCalls=0;
window.native=async(name,key,a)=>{if(name==='PdfExport'){window.prints.push(a);return {opened:true}};if(name!=='LocalNotebook')throw Error('Unexpected plugin '+name+'.'+key);
 if(key==='export'){window.exports.push(a);return {saved:true}};const project={id:'CircleNote',name:'本地笔记',path:'CircleNote',assetRoot:'file:///fixture'};
 if(key==='projects')return {projects:[project]};if(key==='tree')return {tree:{type:'dir',name:'CircleNote',path:'',children:Object.keys(window.files).map(path=>({path,name:path,type:'file',ext:path.endsWith('.md')?'.md':path.endsWith('.txt')?'.txt':'.html'}))}};
 if(key==='read')return {content:window.files[a.path],ext:a.path.endsWith('.md')?'.md':a.path.endsWith('.txt')?'.txt':'.html',mtime:1,editable:true};if(key==='artifactsList')return {artifacts:window.ledgers};if(key==='artifactRead')return window.versions[a.versionId];
 if(key==='artifactSave'){const n=(window.ledgers[a.path]?.versions.length??0)+1,id=String(Object.keys(window.versions).length+1).padStart(32,'0');const version={id,number:n,parentId:a.parentId,format:a.format,created:Date.now(),provenance:a.provenance,title:'编辑保存'};window.versions[id]={...version,content:a.content,source:{content:window.files[a.path],format:a.format,path:a.path,projectId:a.projectId}};const ledger={currentId:id,versions:[...(window.ledgers[a.path]?.versions??[]),version]};window.ledgers[a.path]=ledger;return {version,ledger}}
 throw Error('Unexpected notebook method '+key)};
window.http=async a=>{window.remoteCalls++;if(!window.connected)throw Error('Mac mini 未连接');const u=new URL(a.url);if(u.pathname==='/api/note-projects')return {status:200,data:{projects:[{id:'Remote',path:'/remote',name:'Mac mini'}]}};if(u.pathname==='/api/circlenote/annotations'){window.imports++;return {status:200,data:{revision:1,annotations:JSON.parse(a.data).changes.map(c=>c.value)}}};if(u.pathname==='/api/circlenote/artifacts')return {status:200,data:{artifacts:{}}};if(u.pathname.endsWith('/tree'))return {status:200,data:{tree:{type:'dir',children:[]}}};throw Error('Unexpected URL '+a.url)};
window.mount=()=>{localStorage.clear();localStorage.setItem('circlenote.connectors.v2',JSON.stringify([{id:'local',name:'本地笔记',address:location.origin,port:'',path:'CircleNote',type:'本地服务'},{id:'mac',name:'Mac mini',address:'https://mac.test',port:'',path:'/remote',type:'本地服务'}]));window.legacyKey='circlenote.interaction.v1:https://mac.test:mac:旧笔记.md';window.legacy=JSON.stringify({provider:'hermes',conversations:{},annotations:[{id:'old',text:'离线保留的批注',quote:'正文',created:'2026-10-31'}]});localStorage.setItem(window.legacyKey,window.legacy);createRoot(document.getElementById('root')).render(<BrowserRouter><ChatProvider><App/></ChatProvider></BrowserRouter>)};
const canvas=document.createElement('canvas');canvas.width=24;canvas.height=12;canvas.getContext('2d').fillRect(0,0,24,12);window.files['图片验收.html']=window.files['图片验收.html'].replace('</body>','<img alt="内嵌测试图" src="'+canvas.toDataURL()+'"></body>');window.files['文本验收.txt']='原样导出的纯文本 <tag> & 内容';window.mount();`
const result=await build({stdin:{contents:entry,loader:'tsx',resolveDir:resolve('.')},bundle:true,format:'iife',jsx:'automatic',write:false,define:{'import.meta.env':JSON.stringify({VITE_OFFLINE:'1'})},loader:{'.css':'empty','.svg':'dataurl'},plugins:[{name:'native-fixture',setup(b){b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'native',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const Capacitor={getPlatform:()=> 'android',isPluginAvailable:()=>true,convertFileSrc:v=>v};export const CapacitorHttp={request:a=>window.http(a)};export const registerPlugin=name=>new Proxy({},{get:(_,key)=>a=>window.native(name,key,a)});`}))}}]})
const css=['src/index.css','src/structure.css','src/components/voiceInput.css','src/components/ResultTimeline.css','src/spatial.css'].map(p=>readFileSync(p,'utf8')).join('\n')
const html='<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+':root{--safe-area-inset-top:32px;--safe-area-inset-bottom:24px;--safe-area-inset-left:8px;--safe-area-inset-right:8px}</style><div id="root"></div><script src="/bundle.js"></script>'
const server=createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('content-type','text/javascript; charset=utf-8');res.end(result.outputFiles[0].text)}else{res.setHeader('content-type','text/html; charset=utf-8');res.end(html)}})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
const checks=[];mkdirSync('artifacts',{recursive:true})
try {
 const page=await browser.newPage({viewport:{width:1086,height:1176}}),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.getByRole('link').filter({hasText:'图片验收.html'}).waitFor()
 assert.equal(await page.locator('.source-indicator').count(),0)
 const source=await page.locator('.source-toggle span').first().boundingBox()
 assert.ok(source.width>150,JSON.stringify(source))
 assert.equal(await page.getByRole('separator',{name:'调整文件目录宽度'}).getAttribute('aria-valuenow'),'320')
 const separator=page.getByRole('separator',{name:'调整文件目录宽度'});await separator.focus();await page.keyboard.press('ArrowRight')
 assert.equal(await separator.getAttribute('aria-valuenow'),'336')
 await separator.dblclick();assert.equal(await separator.getAttribute('aria-valuenow'),'320')
 checks.push('no source indicator; source name has >150px; directory width 320px, keyboard resize and reset work')
 assert.equal(await page.locator('.voice-fab').count(),0)
 await page.getByRole('link',{name:'设置',exact:true}).click()
 const voice=page.getByRole('checkbox',{name:'显示 IR 语音输入按钮'})
 assert.equal(await voice.isChecked(),false);await page.screenshot({path:'artifacts/settings-voice.png'});await voice.check()
 await page.getByRole('link',{name:'返回笔记管理页'}).click()
 await page.getByRole('link').filter({hasText:'图片验收.html'}).click()
 await page.locator('.voice-fab').waitFor()
 await page.getByRole('button',{name:'切换到编辑模式',exact:true}).click();await page.locator('.voice-fab').waitFor()
 await page.getByRole('button',{name:'切换到预览模式',exact:true}).click()
 await page.getByRole('link',{name:'设置',exact:true}).click();await page.getByRole('checkbox',{name:'显示 IR 语音输入按钮'}).uncheck()
 await page.reload();assert.equal(await page.getByRole('checkbox',{name:'显示 IR 语音输入按钮'}).isChecked(),false)
 await page.getByRole('link',{name:'返回笔记管理页'}).click()
 await page.getByRole('link').filter({hasText:'图片验收.html'}).click()
 assert.equal(await page.locator('.voice-fab').count(),0)
 checks.push('IR defaults hidden; settings opt-in applies to reader/editor; opt-out persists after reload')
 const exportItem=async name=>{await page.getByRole('button',{name:'更多操作',exact:true}).click();await page.getByRole('menuitem',{name,exact:true}).click()}
 for(const [file,ext] of [['图片验收.html','HTML'],['图片验收.md','MD'],['文本验收.txt','TXT']]) {
  await page.getByRole('link').filter({hasText:file}).click()
  if(ext==='HTML')await page.waitForFunction(()=>document.querySelector('.real-note-scroll iframe')?.contentDocument?.body?.textContent.includes('原来的正文'))
  else await page.getByText(ext==='MD'?'原来的正文':'原样导出的纯文本 <tag> & 内容',{exact:true}).waitFor()
  const before=await page.evaluate(()=>window.exports.length)
  await exportItem('导出原格式正文（'+ext+'）')
  await page.waitForFunction(n=>window.exports.length===n+1,before)
  const result=await page.evaluate(()=>window.exports.at(-1))
  assert.equal(result.name,file);assert.equal(result.content,await page.evaluate(file=>window.files[file],file))
  await exportItem('导出 HTML（含批注）')
  await page.waitForFunction(n=>window.exports.length===n+2,before)
  const html=await page.evaluate(()=>window.exports.at(-1))
  assert.ok(html.name.endsWith('.html'));assert.ok(html.content.includes('Content-Security-Policy'));if(ext==='HTML')assert.ok(/<img[^>]+src="data:image\/png;base64,/.test(html.content))
  assert.ok(html.content.includes(ext==='TXT'?'&lt;tag&gt;':'原来的正文'))
  checks.push(file+': original bytes/extension preserved; HTML reading copy exported through native bridge')
 }
 await page.getByRole('link').filter({hasText:'图片验收.html'}).click()
 // Seed real version-scoped annotations, then remount the actual reader.
 await page.evaluate(()=>{for(const key of Object.keys(localStorage)){if(key.startsWith('circlenote.interaction.v1:')&&key.endsWith('图片验收.html')){const s=JSON.parse(localStorage.getItem(key));s.annotations=[{id:'a1',quote:'原来的正文',text:'导出后的批注意见 <script>',created:'2026-11-03'}];localStorage.setItem(key,JSON.stringify(s))}}})
 await page.getByRole('link').filter({hasText:'图片验收.md'}).click();await page.getByRole('link').filter({hasText:'图片验收.html'}).click();await page.waitForFunction(()=>document.querySelector('.real-note-scroll iframe')?.contentDocument?.body?.textContent.includes('原来的正文'))
 const before=await page.evaluate(()=>window.exports.length)
 await exportItem('导出 HTML（含批注）');await page.waitForFunction(n=>window.exports.length===n+1,before)
 const annotated=await page.evaluate(()=>window.exports.at(-1).content)
 assert.ok(annotated.includes('导出后的批注意见 &lt;script&gt;'));assert.ok(annotated.includes('cn-pdf-mark'))
 await exportItem('导出 PDF（含批注）');await page.waitForFunction(()=>window.prints.length===1)
 assert.ok((await page.evaluate(()=>window.prints[0].html)).includes('导出后的批注意见'))
 checks.push('real annotation session appears escaped in HTML/PDF with quote anchors')
 await page.screenshot({path:'artifacts/export-settings-desktop.png'});await page.getByRole('button',{name:'更多操作',exact:true}).click();await page.screenshot({path:'artifacts/export-menu-desktop.png'});await page.keyboard.press('Escape')
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100)
 await page.getByRole('button',{name:'展开笔记目录',exact:true}).click()
 assert.equal(await page.locator('.source-indicator').count(),0)
 assert.ok((await page.locator('.source-toggle span').first().boundingBox()).width>150)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.screenshot({path:'artifacts/export-settings-mobile.png'})
 checks.push('390px drawer: source label fits; no horizontal viewport overflow')
 assert.deepEqual(errors,[])
 writeFileSync('artifacts/export-settings-checks.json',JSON.stringify(checks,null,2));console.log(JSON.stringify(checks,null,2))
} finally {await browser.close();server.close()}
