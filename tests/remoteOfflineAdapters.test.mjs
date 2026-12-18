import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'cn-remote-')),file=join(dir,'api.cjs')
const result=await build({stdin:{contents:`export * from './src/services/connectors'; export * from './src/services/artifacts'; export * from './src/services/connectorRequest'; export * from './src/lib/noteResources';`,resolveDir:fileURLToPath(new URL('../',import.meta.url))},bundle:true,platform:'node',format:'cjs',write:false,define:{'import.meta.env.VITE_OFFLINE':'"1"'},plugins:[{name:'native',setup(b){b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'native',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const CapacitorHttp={request:args=>globalThis.remoteHttp(args)};export const Capacitor={getPlatform:()=> 'android',convertFileSrc:v=>v};export const registerPlugin=()=>new Proxy({},{get:(_,key)=>args=>globalThis.phoneNotebook[key](args)});`}))}}]})
writeFileSync(file,result.outputFiles[0].contents);const api=createRequire(import.meta.url)(file);rmSync(dir,{recursive:true,force:true})
globalThis.window={location:{origin:'https://localhost'},setTimeout,clearTimeout}
globalThis.fetch=()=>{throw new Error('Remote APK requests must use Android HTTP')}
const remote={id:'mac',name:'Mac mini',address:'https://notes.example.test:3100',port:'',type:'本地服务',path:'/srv/example/notes'}
const project={id:'CircleNote',path:remote.path,name:'CircleNote'},calls=[]
const ledger={currentId:'b'.repeat(32),versions:[]}
const nativeHttp=async args=>{
 calls.push(args);assert.equal(args.headers.Origin,undefined);assert.equal(args.disableRedirects,true);assert.ok(args.connectTimeout>0)
 const url=new URL(args.url)
 if(url.pathname==='/api/local-connector/health')return {status:200,data:{status:'ok'}}
 if(url.pathname==='/api/note-projects')return {status:200,data:{projects:[project]}}
 if(url.pathname.endsWith('/tree'))return {status:200,data:{tree:{type:'dir',children:[{type:'file',name:'远程.md',path:'远程.md',ext:'.md'}]}}}
 if(url.pathname.endsWith('/file'))return {status:200,data:args.method==='PUT'?{mtime:2}:{content:'# Mac 笔记',ext:'.md',mtime:1,editable:true}}
 if(url.pathname==='/api/circlenote/artifacts/activate')return {status:200,data:{version:{id:'a'.repeat(32)},ledger}}
 if(url.pathname==='/api/circlenote/artifacts')return {status:200,data:args.method==='POST'?{version:{id:'b'.repeat(32)},ledger}:{artifacts:{'远程.md':ledger}}}
 return {status:200,data:{content:'<html>历史</html>',format:'.html'}}
}
globalThis.remoteHttp=nativeHttp
globalThis.phoneNotebook={projects:async()=>({projects:[{id:'CircleNote',path:'CircleNote',assetRoot:'file:///phone'}]}),tree:async()=>({tree:{type:'dir',children:[]}})}
let note
test('APK tests, saves configuration, lists and reads Mac notes through native HTTP',async()=>{
 assert.match(await api.testConnector(remote),/连接成功/)
 assert.equal((await api.prepareConnector(remote)).projectId,'CircleNote')
 note=(await api.loadDirectory(remote))[0];assert.equal(note.connectorId,'mac');assert.equal((await api.loadFile(remote,note)).original,'# Mac 笔记')
 await api.saveFile(remote,note,'# 修改','# Mac 笔记')
 const put=calls.find(c=>c.method==='PUT');assert.equal(JSON.parse(put.data).expected_content,'# Mac 笔记')
})
test('remote version APIs never enter the phone history plugin even when project IDs coincide',async()=>{
 assert.deepEqual(await api.listArtifacts(remote),{'远程.md':ledger})
 assert.equal((await api.readArtifact(remote,note,'a'.repeat(32))).format,'.html')
 await api.saveArtifact(remote,note,{requestId:'a'.repeat(32),expectedCurrent:null,content:'<html>新版本</html>'})
 const post=calls.find(c=>c.method==='POST');assert.equal(JSON.parse(post.data).captureSource,true)
 await api.rollbackArtifact(remote,note,{requestId:'c'.repeat(32),expectedCurrent:'b'.repeat(32),versionId:'a'.repeat(32)})
 assert.ok(calls.some(c=>c.url.endsWith('/activate')))
})
test('remote assets use the Mac URL and local files stay usable when Tailscale is unavailable',async()=>{
 assert.equal(api.noteResource('图片.png',{base:remote.address,projectId:project.id,connectorId:remote.id,path:'远程.md'}),remote.address+'/api/note-projects/CircleNote/asset/%E5%9B%BE%E7%89%87.png')
 globalThis.remoteHttp=async()=>{throw new Error('Tailscale 不可达')}
 await assert.rejects(api.loadDirectory(remote),/不可达/)
 const projects=await api.listProjects();assert.equal(projects[0].path,'CircleNote');assert.deepEqual(await api.loadDirectory(api.projectConnector(projects[0])),[])
 globalThis.remoteHttp=nativeHttp
})
test('native JSON strings, invalid replies and HTTP conflicts are handled',async()=>{
 globalThis.remoteHttp=async()=>({status:200,data:JSON.stringify({projects:[project]})});assert.equal((await api.listProjects(remote.address))[0].id,'CircleNote')
 globalThis.remoteHttp=async()=>({status:409,data:{error:'当前内容已改变'}});await assert.rejects(api.listProjects(remote.address),/当前内容已改变/)
 globalThis.remoteHttp=async()=>({status:200,data:'<html>网页</html>'});await assert.rejects(api.listProjects(remote.address),/未返回连接器数据/)
 globalThis.remoteHttp=nativeHttp
})
test('aborted or timed out native reads reject promptly and ignore late results',async()=>{
 let resolve,calls=0;globalThis.remoteHttp=()=>{calls++;return new Promise(r=>{resolve=r})}
 const controller=new AbortController();controller.abort();await assert.rejects(api.listProjects(remote.address,controller.signal),{name:'AbortError'});assert.equal(calls,0)
 const pending=api.listProjects(remote.address,new AbortController().signal)
 resolve({status:200,data:{projects:[project]}});await pending
 const cancellation=new AbortController(),read=api.listProjects(remote.address,cancellation.signal);cancellation.abort();await assert.rejects(read,{name:'AbortError'});resolve({status:200,data:{projects:[]}})
 await assert.rejects(api.connectorRequest(remote.address,'/api/note-projects',{},10),{name:'TimeoutError'});resolve({status:200,data:{projects:[]}})
 globalThis.remoteHttp=nativeHttp
})

test('manual remote path is tested and registered without a preset project',async()=>{
 const custom={...remote,id:'custom',name:'我的工作目录',address:'https://notes.example.test',path:'/srv/notes/新建来源'}
 const created={id:'custom-project',name:custom.name,path:custom.path,kind:'local'}
 const requests=[];let registered=false
 globalThis.remoteHttp=async args=>{
  requests.push(args);const url=new URL(args.url)
  assert.equal(url.origin,custom.address)
  if(url.pathname==='/api/local-connector/health')return {status:200,data:{status:'ok'}}
  if(url.pathname==='/api/circlenote/path-test'){assert.equal(JSON.parse(args.data).path,custom.path);return {status:200,data:{ok:true}}}
  if(url.pathname==='/api/note-projects'){
   if(args.method==='POST'){const body=JSON.parse(args.data);assert.equal(body.name,custom.name);assert.equal(body.path,custom.path);registered=true;return {status:200,data:{project:created}}}
   return {status:200,data:{projects:registered?[created]:[]}}
  }
  if(url.pathname.endsWith('/tree'))return {status:200,data:{tree:{type:'dir',children:[]}}}
  throw new Error('Unexpected URL: '+url.pathname)
 }
 try {
  assert.match(await api.testConnector(custom),/保存后将登记/);assert.equal(registered,false)
  const saved=await api.prepareConnector(custom);assert.equal(saved.path,custom.path);assert.equal(saved.name,custom.name);assert.equal(saved.projectId,created.id)
  assert.equal(requests.filter(r=>r.method==='POST'&&new URL(r.url).pathname==='/api/note-projects').length,1)
  assert.deepEqual(await api.loadDirectory(saved),[])
 }finally{globalThis.remoteHttp=nativeHttp}
})
test('custom HTTPS works while unsupported HTTP is explained before native dispatch',async()=>{
 let dispatched=0;globalThis.remoteHttp=async()=>{dispatched++;return {status:200,data:{projects:[]}}}
 try {
  assert.equal(api.remoteServiceError('https://custom.example.test:9443'),null)
  assert.equal(api.remoteServiceError(remote.address),null)
  await assert.rejects(api.listProjects('http://192.168.1.50:3100'),/HTTPS/);assert.equal(dispatched,0)
  assert.deepEqual(await api.listProjects('https://custom.example.test:9443'),[]);assert.equal(dispatched,1)
 }finally{globalThis.remoteHttp=nativeHttp}
})
