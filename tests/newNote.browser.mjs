import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url), { chromium } = require(process.env.PLAYWRIGHT_MODULE)
const entry = `import React from 'react';import{createRoot}from'react-dom/client';import{BrowserRouter}from'react-router';import App from './src/App';import ChatProvider from './src/components/ChatProvider';
window.files=JSON.parse(sessionStorage.getItem('files')||'null')||{'原有笔记.html':'<!doctype html><html><body><p>保留已有正文</p></body></html>','原有文本.txt':'原有纯文本'};
window.ledgers=JSON.parse(sessionStorage.getItem('ledgers')||'{}');window.versions=JSON.parse(sessionStorage.getItem('versions')||'{}');window.saveCalls=0;
const persist=()=>{for(const k of ['files','ledgers','versions'])sessionStorage.setItem(k,JSON.stringify(window[k]))};
window.native=async(name,key,a)=>{if(name!=='LocalNotebook')throw Error('Unexpected '+name+'.'+key);
 const project={id:'CircleNote',name:'手机本地笔记',path:'CircleNote',assetRoot:'file:///fixture'};
 if(key==='projects')return{projects:[project]};
 if(key==='tree')return{tree:{type:'dir',name:'CircleNote',path:'',children:Object.keys(window.files).map(path=>({path,name:path,type:'file',ext:'.'+path.split('.').pop(),mtime:Date.parse('2026-11-04T16:00:00Z')/1000}))}};
 if(key==='read'){if(!(a.path in window.files))throw Error('Missing note');return{content:window.files[a.path],ext:'.'+a.path.split('.').pop(),mtime:Date.now()/1000,editable:true}};
 if(key==='create'){if(a.path in window.files)throw Error('同名笔记已存在，请换一个名称');window.files[a.path]=a.content;persist();return{path:a.path}};
 if(key==='artifactsList')return{artifacts:window.ledgers};if(key==='artifactRead')return window.versions[a.versionId];
 if(key==='artifactSave'){window.saveCalls++;if(window.failSave)throw Error('保存失败，草稿已保留');const current=window.ledgers[a.path]?.currentId??null;if(current!==a.expectedCurrent)throw Error('版本已变化');const previous=current?window.versions[current].content:window.files[a.path];if(a.expectedContent!==previous)throw Error('内容已变化');const n=(window.ledgers[a.path]?.versions.length??0)+1,id=String(Object.keys(window.versions).length+1).padStart(32,'0');const version={id,number:n,parentId:a.parentId,format:a.format,created:Date.now(),provenance:a.provenance,title:'编辑保存'};window.versions[id]={...version,content:a.content,source:{content:window.files[a.path],format:a.format,path:a.path,projectId:a.projectId}};const ledger={currentId:id,versions:[...(window.ledgers[a.path]?.versions??[]),version]};window.ledgers[a.path]=ledger;persist();return{version,ledger}};
 throw Error('Unexpected notebook method '+key)};
if(!localStorage.getItem('circlenote.connectors.v2'))localStorage.setItem('circlenote.connectors.v2',JSON.stringify([{id:'local',name:'手机本地笔记',address:location.origin,port:'',path:'CircleNote',type:'本地服务'}]));localStorage.setItem('circlenote.default-notebook-import.v1','1');
createRoot(document.getElementById('root')).render(<BrowserRouter><ChatProvider><App/></ChatProvider></BrowserRouter>);`
const result = await build({ stdin: { contents: entry, loader: 'tsx', resolveDir: resolve('.') }, bundle: true, format: 'iife', jsx: 'automatic', write: false, define: { 'import.meta.env': JSON.stringify({ VITE_OFFLINE: '1' }) }, loader: { '.css': 'empty', '.svg': 'dataurl' }, plugins: [{ name: 'native-fixture', setup(b) { b.onResolve({ filter: /^@capacitor\/core$/ }, () => ({ path: 'native', namespace: 'test' })); b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `export const Capacitor={getPlatform:()=> 'android',isPluginAvailable:()=>true,convertFileSrc:v=>v};export const CapacitorHttp={request:()=>{throw Error('Unexpected HTTP')}};export const registerPlugin=name=>new Proxy({},{get:(_,key)=>a=>window.native(name,key,a)});` })) } }] })
const css = ['src/index.css', 'src/structure.css', 'src/components/voiceInput.css','src/components/ResultTimeline.css','src/spatial.css'].map(p => readFileSync(p, 'utf8')).join('\n')
const html = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>' + css + '</style><div id="root"></div><script src="/bundle.js"></script>'
const server = createServer((req, res) => { if (req.url === '/bundle.js') { res.setHeader('content-type', 'text/javascript; charset=utf-8'); res.end(result.outputFiles[0].text) } else { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html) } })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH })
const checks = []; mkdirSync('artifacts', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1086, height: 1176 }, timezoneId: 'America/Los_Angeles' }), errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.getByRole('link').filter({ hasText: '原有笔记.html' }).waitFor()
  assert.match(await page.locator('.tree-file').first().innerText(), /11月4日/)
  assert.ok(!(await page.locator('.tree-file').first().innerText()).includes('1月22日'))
  checks.push('Unix-second directory timestamps display November 4, not January 22')
  const create = async name => { await page.getByRole('button', { name: '在 本地笔记 新建笔记', exact: true }).click(); await page.getByRole('textbox', { name: '新笔记文件名' }).fill(name); await page.getByRole('button', { name: '创建', exact: true }).click() }
  await create('空白输入')
  const body = page.getByRole('textbox', { name: '笔记正文编辑器' })
  await body.waitFor({timeout:5000}).catch(async e=>{console.log(await page.evaluate(()=>JSON.stringify({url:location.href,state:history.state,text:document.body.innerText,files:Object.keys(window.files)})));console.log(errors);throw e})
  assert.equal(await body.innerText(), '')
  assert.equal(await page.locator('.note-source-editor').count(), 0)
  assert.equal(await body.evaluate(el => el === document.activeElement), true)
  assert.ok((await page.evaluate(() => window.files['空白输入.html'])).includes('data-circlenote-page="1"'))
  checks.push('creating a default HTML note opens a focused empty page; no template text or HTML source is shown')
  await page.keyboard.insertText('第一行 <tag> & 内容')
  await page.keyboard.press('Enter'); await page.keyboard.insertText('第二行')
  const before = await body.innerText()
  await page.keyboard.insertText('撤销测试'); await page.keyboard.press('ControlOrMeta+z')
  assert.equal(await body.innerText(), before)
  checks.push('Chinese input, line breaks, literal markup and native undo preserve the caret and text')
  await body.evaluate(el => { const range = document.createRange(); range.setStart(el.firstChild, 3); range.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(range); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 24; c.height = 12; c.getContext('2d').fillRect(0, 0, 24, 12); return c.toDataURL().split(',')[1] })
  await page.getByRole('button', { name: '插入图片', exact: true }).click()
  await page.getByLabel('选择插入的图片').setInputFiles({ name: '光标图片.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await body.locator('img').waitFor()
  assert.equal(await body.locator('img').evaluate(el => el.previousSibling.textContent), '第一行')
  await page.getByRole('button', { name: '保存笔记', exact: true }).click()
  await page.locator('.artifact-current-label').waitFor()
  await page.waitForFunction(() => document.querySelector('.real-note-scroll iframe')?.contentDocument?.querySelector('img')?.naturalWidth === 24)
  const saved = await page.evaluate(() => Object.values(window.versions).at(-1).content)
  assert.ok(saved.includes('&lt;tag&gt; &amp; 内容')); assert.ok(saved.includes('data:image/png;base64,')); assert.ok(saved.includes('第二行'))
  await page.reload()
  await page.waitForFunction(() => document.querySelector('.real-note-scroll iframe')?.contentDocument?.querySelector('img')?.naturalWidth === 24)
  checks.push('image inserts at the selected caret; saved HTML text and embedded image survive a full reload')
  await page.getByRole('button', { name: '切换到编辑模式', exact: true }).click()
  await body.waitFor(); await body.evaluate(el=>{el.focus();const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))}); await page.keyboard.insertText('未保存的尾段')
  await page.evaluate(() => { window.failSave = true })
  await page.getByRole('button', { name: '保存笔记', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: '保存失败' }).waitFor()
  assert.ok((await body.innerText()).includes('未保存的尾段'))
  await page.reload(); await body.waitFor()
  assert.ok((await body.innerText()).includes('未保存的尾段'))
  await page.getByRole('button', { name: '保存笔记', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.artifact-current-label')?.textContent.includes('V2'))
  checks.push('failed saves retain the visual draft across reload; retry saves a second version')
  await page.getByRole('link').filter({ hasText: '原有笔记.html' }).click()
  await page.getByRole('button', { name: '切换到编辑模式', exact: true }).click()
  assert.ok((await page.getByRole('textbox', { name: '笔记原文编辑器' }).inputValue()).includes('保留已有正文'))
  checks.push('existing authored HTML keeps its original source and editor')
  await create('空白输入')
  await page.getByRole('alert').filter({ hasText: '同名笔记' }).waitFor()
  assert.equal(await page.getByRole('textbox', { name: '新笔记文件名' }).inputValue(), '空白输入')
  await page.getByRole('button', { name: '取消', exact: true }).click()
  checks.push('duplicate filenames cannot overwrite existing notes and retain the entered name')
  await create('新建文本.txt')
  const text = page.getByRole('textbox', { name: '笔记原文编辑器' }); await text.waitFor(); assert.equal(await text.inputValue(), '')
  checks.push('new TXT notes also open directly in an empty editor')
  await page.setViewportSize({ width: 392, height: 820 })
  await page.getByRole('button', { name: '展开笔记目录', exact: true }).click()
  await page.getByRole('link').filter({ hasText: '空白输入.html' }).click()
  await page.getByRole('button', { name: '切换到编辑模式', exact: true }).click()
  await body.waitFor(); await body.evaluate(el=>{el.focus();const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))}); await page.keyboard.insertText('手机宽度输入')
  assert.ok((await body.innerText()).includes('手机宽度输入'))
  assert.ok(await body.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1))
  await page.screenshot({ path: 'artifacts/new-note-mobile.png' })
  checks.push('392px mobile editor fits the viewport and remains writable')
  assert.deepEqual(errors, [])
  writeFileSync('artifacts/new-note-browser.json', JSON.stringify({ passed: true, checks }, null, 2) + '\n')
  console.log(JSON.stringify(checks, null, 2))
} finally { await browser.close(); await new Promise(r => server.close(r)) }
