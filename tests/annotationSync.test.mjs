import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'cn-ann-')),file=join(dir,'sync.cjs')
writeFileSync(file,buildSync({entryPoints:[fileURLToPath(new URL('../src/lib/annotationSync.ts',import.meta.url))],bundle:true,platform:'node',format:'cjs',write:false}).outputFiles[0].contents)
const {AnnotationSync,annotationChanges,applyAnnotationChanges,annotationEqual}=createRequire(import.meta.url)(file);rmSync(dir,{recursive:true,force:true})
const card=(id='a',text='批注')=>({id,text,quote:'正文',created:'2026-10-14T00:00:00Z'})
const memory=()=>{const entries=new Map();return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)}}
function setup(initial=[],storage=memory()){
 let state={revision:0,annotations:[]},fail=false,conflict=false,delay=null,seen=[]
 const io={load:async legacy=>{for(const a of legacy)if(!state.annotations.some(b=>a.id===b.id))state.annotations.push(a);return structuredClone(state)},read:async()=>structuredClone(state),write:async changes=>{
  seen.push(changes);if(conflict)throw new Error('冲突')
  for(const c of changes){const current=state.annotations.find(a=>a.id===c.id)??null;if(!annotationEqual(current,c.value)&&!annotationEqual(current,c.expected))throw new Error('冲突')}
  state={revision:state.revision+1,annotations:applyAnnotationChanges(state.annotations,changes)}
  if(delay){const wait=delay;delay=null;await wait}
  if(fail){fail=false;throw new Error('响应丢失')}
  return structuredClone(state)
 }}
 let visible=initial,status
 const sync=new AnnotationSync(io,storage,'key',initial,a=>{visible=a},s=>{status=s})
 return {sync,storage,io,visible:()=>visible,status:()=>status,state:()=>state,setState:s=>{state=s},fail:()=>{fail=true},conflict:()=>{conflict=true},delay:promise=>{delay=promise},seen}
}
test('loads server cards even when this device has no cache or a different connector ID',async()=>{
 const s=setup();s.setState({revision:1,annotations:[card()]});await s.sync.start();assert.deepEqual(s.visible(),[card()])
})
test('create then edit before loading retains null expected state',async()=>{
 const s=setup();await s.sync.start();s.sync.update([card()]);s.sync.update([card('a','编辑')]);await s.sync.flush();assert.equal(s.seen[0][0].expected,null);assert.equal(s.state().annotations[0].text,'编辑');assert.equal(s.storage.getItem('key'),null)
})
test('independent remote cards survive local edits and polling observes deletion',async()=>{
 const s=setup([card()]);await s.sync.start();s.setState({revision:2,annotations:[card(),card('b')]});s.sync.update([card('a','编辑')]);await s.sync.flush();assert.equal(s.visible().length,2);s.setState({revision:4,annotations:[]});await s.sync.refresh();assert.deepEqual(s.visible(),[])
})
test('typing and undo during an in-flight save persist the latest intent',async()=>{
 const s=setup([card()]);await s.sync.start();let release;s.delay(new Promise(r=>{release=r}));s.sync.update([card('a','已发送')]);const pending=s.sync.flush();await Promise.resolve();s.sync.update([card()]);release();await pending;assert.deepEqual(s.state().annotations,[card()]);assert.equal(s.seen.length,2)
})
test('lost acknowledgement is retried before a newer edit after reopening',async()=>{
 const s=setup([card()]);await s.sync.start();s.sync.update([card('a','第一次')]);s.fail();await assert.rejects(s.sync.flush(),/丢失/);s.sync.update([card('a','第二次')]);s.sync.close()
 const reopened=new AnnotationSync(s.io,s.storage,'key',[card('a','第二次')],()=>{},()=>{});await reopened.start();await reopened.flush();assert.equal(s.state().annotations[0].text,'第二次');assert.equal(s.storage.getItem('key'),null)
})
test('lost acknowledgement followed by undo is not forgotten on reopen',async()=>{
 const s=setup([card()]);await s.sync.start();s.sync.update([card('a','第一次')]);s.fail();await assert.rejects(s.sync.flush());s.sync.update([card()]);s.sync.close()
 const reopened=new AnnotationSync(s.io,s.storage,'key',[card()],()=>{},()=>{});await reopened.start();await reopened.flush();assert.deepEqual(s.state().annotations,[card()])
})
test('conflicts retain the journal and choosing server first creates a backup',async()=>{
 const s=setup([card()]);await s.sync.start();s.sync.update([card('a','本机输入')]);s.conflict();await assert.rejects(s.sync.flush(),/冲突/);assert.equal(s.status().state,'error');assert.ok(s.storage.getItem('key'));s.setState({revision:9,annotations:[card('a','服务端')]});await s.sync.useServer();assert.match(s.storage.getItem('key.backup'),/本机输入/);assert.equal(s.visible()[0].text,'服务端');assert.equal(s.storage.getItem('key'),null)
})
test('canonical comparison ignores JSON object property order',()=>{
 assert.deepEqual(annotationChanges([card()],[{created:card().created,quote:'正文',text:'批注',id:'a'}]),[])
})

test('an empty initial flush releases the queue before the first edit',async()=>{
 const s=setup([card()]);await s.sync.start();await s.sync.flush();s.sync.update([card('a','首个修改')]);await s.sync.flush();assert.equal(s.state().annotations[0].text,'首个修改')
})
