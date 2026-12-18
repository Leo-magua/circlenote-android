import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),{build}=require('esbuild')
const calls=[],ledger={currentId:'b'.repeat(32),versions:[]},native={
 projects:async()=>({projects:[{id:'CircleNote',path:'CircleNote',assetRoot:'file:///local'}]}),
 artifactsList:async args=>{calls.push(['list',args]);return {artifacts:{'note.md':ledger}}},
 artifactRead:async args=>{calls.push(['read',args]);return {content:'# 本地历史',format:'.md'}},
 artifactSave:async args=>{calls.push(['save',args]);return {version:{id:'b'.repeat(32)},ledger}},
 artifactActivate:async args=>{calls.push(['activate',args]);return {version:{id:args.versionId},ledger}}
}
globalThis.__historyNative=native
globalThis.window={location:{origin:'http://offline.test'},setTimeout,clearTimeout}
globalThis.fetch=()=>{throw new Error('offline history must not request HTTP')}
const dir=mkdtempSync(join(tmpdir(),'cn-offline-history-')),file=join(dir,'api.cjs')
const result=await build({entryPoints:[fileURLToPath(new URL('../src/services/artifacts.ts',import.meta.url))],bundle:true,platform:'node',format:'cjs',write:false,define:{'import.meta.env.VITE_OFFLINE':'"1"'},plugins:[{name:'native-test',setup(b){b.onResolve({filter:/^@capacitor\/core$/},()=>({path:'native',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:"export const CapacitorHttp={};export const Capacitor={getPlatform:()=> 'android',convertFileSrc:value=>value};export const registerPlugin=()=>globalThis.__historyNative;"}))}}]})
writeFileSync(file,result.outputFiles[0].contents);const api=require(file);rmSync(dir,{recursive:true,force:true})
const connector={id:'local',projectId:'CircleNote',path:'CircleNote',address:'http://offline.test',port:''},note={path:'note.md'}
test('offline version APIs use the native bridge and preserve expected-current contract',async()=>{
 assert.deepEqual(await api.listArtifacts(connector),{'note.md':ledger})
 await api.saveArtifact(connector,note,{requestId:'a'.repeat(32),expectedCurrent:null,parentId:null,content:'# 内容',format:'.md',expectedContent:'# 旧内容'})
 const saved=calls.find(c=>c[0]==='save')[1];assert.equal(saved.projectId,'CircleNote');assert.equal(saved.path,'note.md');assert.equal(saved.format,'.md');assert.equal(saved.expectedCurrent,null);assert.equal(saved.expectedContent,'# 旧内容')
 assert.equal((await api.readArtifact(connector,note,'a'.repeat(32))).format,'.md')
 await api.rollbackArtifact(connector,note,{requestId:'c'.repeat(32),expectedCurrent:'b'.repeat(32),versionId:'a'.repeat(32)})
 assert.equal(calls.find(c=>c[0]==='activate')[1].versionId,'a'.repeat(32))
})
test('native history failure is surfaced without falling back to HTTP',async()=>{
 native.artifactRead=async()=>{throw new Error('版本文件校验失败')}
 await assert.rejects(()=>api.readArtifact(connector,note,'a'.repeat(32)),/校验失败/)
})
