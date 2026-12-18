import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const tmp=mkdtempSync(join(tmpdir(),'cn-cloud-')),file=join(tmp,'api.cjs')
const bundle=await build({stdin:{contents:"export * from './src/services/connectors';export * from './src/services/artifacts';export * from './src/services/annotations';export * from './src/lib/noteResources'",resolveDir:fileURLToPath(new URL('../',import.meta.url))},bundle:true,platform:'node',format:'cjs',write:false,define:{'import.meta.env.VITE_OFFLINE':'"1"'},plugins:[{name:'native',setup(b){b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'native',namespace:'qa'}));b.onLoad({filter:/.*/,namespace:'qa'},()=>({contents:"export const CapacitorHttp={request:a=>globalThis.cloudRequest(a)};export const Capacitor={getPlatform:()=> 'android'};export const registerPlugin=()=>({});"}))}}]})
writeFileSync(file,bundle.outputFiles[0].contents);const api=createRequire(import.meta.url)(file);rmSync(tmp,{recursive:true,force:true})
globalThis.window={location:{origin:'https://localhost'}}
const token='fixture-token-'.repeat(4),connector={id:'cloud',name:'Cloud',type:'云端目录',address:'https://notes.example.test',port:'',path:'/shared',accessToken:token},project={id:'shared',name:'Shared',path:'/shared'},calls=[]
globalThis.cloudRequest=async args=>{calls.push(args);assert.equal(args.headers.authorization,'Bearer '+token);assert.equal(args.url.includes(token),false);assert.equal(args.data,undefined);assert.equal(args.disableRedirects,true)
 const path=new URL(args.url).pathname
 if(path==='/api/local-connector/health')return {status:200,data:{status:'ok'}}
 if(path==='/api/note-projects')return {status:200,data:{projects:[project]}}
 if(path.endsWith('/tree'))return {status:200,data:{tree:{type:'dir',children:[{type:'file',path:'note.html',name:'note.html',ext:'.html'}]}}}
 if(path.endsWith('/file'))return {status:200,data:{content:'<html>Public fixture</html>',ext:'.html',mtime:1,editable:true,assetToken:'scoped-asset-ticket'}}
 throw new Error('Unexpected cloud API')
}
test('native cloud health, directory, note and configuration use bearer headers, never URLs',async()=>{
 assert.match(await api.testConnector(connector),/连接成功/);const saved=await api.prepareConnector(connector);assert.equal(saved.projectId,'shared')
 const notes=await api.loadDirectory(saved),note=await api.loadFile(saved,notes[0]);assert.equal(note.original,'<html>Public fixture</html>');assert.equal(note.editable,false);assert.equal(note.assetToken,'scoped-asset-ticket');assert.ok(calls.length>3);assert.ok(calls.every(c=>c.method==='GET'))
})
test('cloud reads cannot turn into registration, editing, version writes or annotation sync',async()=>{
 const count=calls.length
 await assert.rejects(api.saveFile(connector,{path:'note.html'},'new','old'),/仅供阅读/)
 await assert.rejects(api.saveArtifact(connector,{path:'note.html'},{}),/仅供阅读/)
 assert.equal(api.remoteAnnotations({base:connector.address,readOnly:true}),false);assert.equal(calls.length,count)
 await assert.rejects(api.prepareConnector({...connector,path:'/private'}),/授权的云目录/)
 assert.ok(calls.every(c=>c.method==='GET'))
})
test('missing token and HTTP fail before dispatch; cloud resource tickets never authorize notes',async()=>{
 const count=calls.length
 assert.throws(()=>api.connectorHeaders({...connector,accessToken:''}),/Token/);assert.throws(()=>api.connectorHeaders({...connector,address:'http://notes.example.test'}),/HTTPS/);assert.equal(calls.length,count)
 const source={base:connector.address,connectorId:'cloud',projectId:'shared',path:'folder/note.html',assetToken:'short.asset'}
 assert.equal(api.noteResource('photo.png',source),'https://notes.example.test/api/note-projects/shared/asset/folder/photo.png?access=short.asset')
 assert.equal(api.noteHref('other.md',source),'/note/cloud%3Afolder%2Fother.md');assert.equal(api.noteResource('https://other.test/photo.png',source),'https://other.test/photo.png')
})
