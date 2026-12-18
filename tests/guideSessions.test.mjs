import test from 'node:test'
import assert from 'node:assert/strict'
import { copyGuideSessions } from '../src/lib/guideSessions.ts'
function fixture(entries) { const values=new Map(entries);return {values,get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)} }
const old='00-开始使用（图解）.html',next='历史资料/使用指南/'+old,prefix='circlenote.interaction.v1:https://localhost:local:'
test('guide archival preserves annotations, journals and old backups within the correct local connector',()=>{
 const storage=fixture([[prefix+old,'annotations'],[prefix+old+':annotation-journal.v1','journal'],['circlenote.interaction.v1:https://other:local:'+old,'other']])
 copyGuideSessions(storage,'https://localhost','local',{[old]:next})
 assert.equal(storage.getItem(prefix+next),'annotations');assert.equal(storage.getItem(prefix+next+':annotation-journal.v1'),'journal');assert.equal(storage.getItem(prefix+old),'annotations');assert.equal(storage.values.size,5)
 storage.setItem(prefix+next,'new edit');copyGuideSessions(storage,'https://localhost','local',{[old]:next});assert.equal(storage.getItem(prefix+next),'new edit')
})
test('guide receipt cannot move arbitrary user-note sessions',()=>{
 const storage=fixture([[prefix+'personal.html','user note'],[prefix+old,'guide']])
 copyGuideSessions(storage,'https://localhost','local',{'personal.html':'历史资料/使用指南/personal.html',[old]:'../other.html'})
 assert.equal(storage.values.size,2)
})
