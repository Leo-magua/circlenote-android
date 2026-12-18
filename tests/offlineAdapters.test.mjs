import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'circlenote-offline-'))
const code=(await build({stdin:{contents:`export * from './src/services/connectors'; export * from './src/lib/nativeOffline'; export * from './src/lib/noteResources';`,resolveDir:fileURLToPath(new URL('../',import.meta.url))},bundle:true,platform:'node',format:'cjs',write:false,define:{'import.meta.env.VITE_OFFLINE':'"1"'},plugins:[{name:'native-boundary',setup(build){build.onResolve({filter:/^@capacitor\/core$/},()=>({path:'bridge',namespace:'test'}));build.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export const CapacitorHttp={};export const Capacitor={getPlatform:()=> 'android',convertFileSrc:value=>value.replace('file://','https://localhost/_capacitor_file_')}; export const registerPlugin=name=>new Proxy({}, {get:(_,key)=>(...args)=>globalThis.offlineNative[name][key](...args)});`}))}}]})).outputFiles[0].contents
const file=join(dir,'offline.cjs');writeFileSync(file,code);const api=createRequire(import.meta.url)(file);rmSync(dir,{recursive:true,force:true})
globalThis.window={location:{origin:'https://localhost'}}
globalThis.fetch=()=>{throw new Error('Unexpected network request in offline flow')}
const project={id:'CircleNote',name:'手机本地笔记',kind:'local',path:'CircleNote',assetRoot:'file:///data/user/0/com.circlenote.offline/files/notebooks/CircleNote'}
let stored='<p>离线正文</p>', asrCall
globalThis.offlineNative={LocalNotebook:{projects:async()=>({projects:[project]}),tree:async()=>({tree:{name:'CircleNote',path:'',type:'dir',children:[{type:'file',name:'正文.html',path:'正文.html',ext:'.html'},{type:'file',name:'图片.png',path:'图片.png',ext:'.png'}]}}),read:async()=>({content:stored,ext:'.html',mtime:12,editable:true}),save:async args=>{assert.equal(args.expectedContent,stored);stored=args.content;return {mtime:13}}},VoiceAsr:{transcribe:async args=>{asrCall=args;return {text:'本地识别',elapsedMs:2}}}}
let connector, note
test('offline notebook list, HTML read and asset URLs use only the native bridge',async()=>{
 const projects=await api.listProjects();connector=api.projectConnector(projects[0]);const notes=await api.loadDirectory(connector);assert.equal(notes.length,1);note=notes[0];const loaded=await api.loadFile(connector,note);assert.equal(loaded.original,stored);assert.equal(loaded.editable,true)
 assert.equal(api.noteResource('图片.png',{base:'https://localhost',projectId:'CircleNote',connectorId:connector.id,path:'正文.html'}),'https://localhost/_capacitor_file_/data/user/0/com.circlenote.offline/files/notebooks/CircleNote/%E5%9B%BE%E7%89%87.png')
 assert.equal(api.noteResource('../escape.png',{base:'https://localhost',projectId:'CircleNote',connectorId:connector.id,path:'正文.html'}),undefined)
})
test('offline save checks loaded text, persists through the native bridge and reloads the new content',async()=>{
 await api.saveFile(connector,note,'<p>新正文</p>',stored);assert.equal((await api.loadFile(connector,note)).original,'<p>新正文</p>')
 await assert.rejects(api.saveFile(connector,note,'wrong','stale'),/其他地方修改/)
})
test('recorded audio goes to the on-device ASR bridge without an HTTP fallback',async()=>{
 const bytes=new Uint8Array([82,73,70,70,0,1,255]);const result=await api.offlineTranscribe(new Blob([bytes]));assert.equal(result.text,'本地识别');assert.deepEqual(new Uint8Array(Buffer.from(asrCall.audioBase64,'base64')),bytes);assert.equal(asrCall.language,'auto')
 globalThis.offlineNative.VoiceAsr.transcribe=async()=>{throw new Error('模型失败')};await assert.rejects(api.offlineTranscribe(new Blob([bytes])),/模型失败/)
})
