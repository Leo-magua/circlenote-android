import assert from 'node:assert/strict'
import test from 'node:test'
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'cn-deleted-')),file=join(dir,'sessions.cjs')
const built=buildSync({entryPoints:['src/lib/deletedNoteSessions.ts'],bundle:true,platform:'node',format:'cjs',write:false});writeFileSync(file,built.outputFiles[0].contents)
const {archiveDeletedSessions,restoreDeletedSessions}=createRequire(import.meta.url)(file);rmSync(dir,{recursive:true,force:true})
function storage(){const data=new Map();return {get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}}
test('annotations leave a deleted path and return only with its receipt',()=>{const s=storage(),prefix='circlenote.interaction.v1:https://local:note.md';s.setItem(prefix,'old annotations');s.setItem(prefix+'@version','old history');s.setItem(prefix+'2','other note');archiveDeletedSessions(s,'https://local','note.md','receipt');assert.equal(null,s.getItem(prefix));assert.equal(null,s.getItem(prefix+'@version'));assert.equal('other note',s.getItem(prefix+'2'));restoreDeletedSessions(s,'receipt');assert.equal('old annotations',s.getItem(prefix));assert.equal('old history',s.getItem(prefix+'@version'))})
test('full backup storage never removes original annotations',()=>{const s=storage(),key='circlenote.interaction.v1:https://local:note.md';s.setItem(key,'keep');s.setItem=()=>{throw Error('full')};assert.throws(()=>archiveDeletedSessions(s,'https://local','note.md','receipt'));assert.equal('keep',s.getItem(key))})
