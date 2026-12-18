import test from 'node:test'
import assert from 'node:assert/strict'
import {preserveSourceAnnotations} from '../src/lib/artifactAnnotations.ts'
test('first-edit snapshot keeps original annotation geometry and later original edits do not overwrite it',()=>{
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}
 const base='http://local',id='book:note.md',old={provider:'hermes',conversations:{},annotations:[{id:'a',quote:'旧正文',text:'修改意见',mark:[{x:10,y:30}],anchor:{x:20,y:40}}]}
 values.set(`circlenote.interaction.v1:${base}:${id}`,JSON.stringify(old))
 const ledger={currentId:'v2',versions:[{id:'v1',provenance:{kind:'source-snapshot'}},{id:'v2',provenance:{kind:'ai'}}]}
 assert.equal(preserveSourceAnnotations(storage,base,id,ledger),true)
 assert.deepEqual(JSON.parse(values.get(`circlenote.interaction.v1:${base}:${id}@v1`)),old)
 values.set(`circlenote.interaction.v1:${base}:${id}`,JSON.stringify({...old,annotations:[]}))
 preserveSourceAnnotations(storage,base,id,ledger)
 assert.deepEqual(JSON.parse(values.get(`circlenote.interaction.v1:${base}:${id}@v1`)).annotations,old.annotations)
 assert.equal(values.has(`circlenote.interaction.v1:${base}:${id}@v2`),false)
})
test('unavailable browser storage reports snapshot failure',()=>{
 assert.equal(preserveSourceAnnotations({getItem:()=>{throw new Error('denied')},setItem:()=>{}},'base','note',{currentId:'v2',versions:[{id:'v1',provenance:{kind:'source-snapshot'}}]}),false)
})
test('every pre-revision backup restores complete cards while new revision stays empty',()=>{
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},key='circlenote.interaction.v1:local:note@backup'
 const session=JSON.stringify({annotations:[{id:'a',mark:[{x:1,y:2}],text:'修改标题',size:{width:300,height:160},cardOffset:{x:10,y:20}}]})
 const ledger={currentId:'new',versions:[{id:'backup',provenance:{kind:'before-revision',annotationSession:session}},{id:'new',provenance:{kind:'ai'}}]}
 assert.equal(preserveSourceAnnotations(storage,'local','note',ledger),true);assert.equal(values.get(key),session);assert.equal(values.has('circlenote.interaction.v1:local:note@new'),false)
 values.set(key,JSON.stringify({annotations:[]}));preserveSourceAnnotations(storage,'local','note',ledger);assert.equal(values.get(key),JSON.stringify({annotations:[]}))
})
