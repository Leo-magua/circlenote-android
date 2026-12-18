import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'circlenote-gesture-'))
const bundle=buildSync({entryPoints:[fileURLToPath(new URL('../src/lib/noteCircle.ts',import.meta.url))],bundle:true,platform:'node',format:'cjs',write:false})
const file=join(dir,'gesture.cjs');writeFileSync(file,bundle.outputFiles[0].contents)
const {bindNoteCircle}=createRequire(import.meta.url)(file);rmSync(dir,{recursive:true,force:true})
function surface(armed=false,sandbox=false,stroke,mode='freehand'){
 const registry=()=>({listeners:new Map(),addEventListener(type,fn){this.listeners.set(type,fn)},removeEventListener(type){this.listeners.delete(type)},fire(type,event){event.type=type;this.listeners.get(type)?.(event);return event}})
 const attributes=new Map(),classes=new Set(),props=new Map(),timers=new Map();let serial=0
 const style={getPropertyValue:key=>props.get(key)?.[0]??'',getPropertyPriority:key=>props.get(key)?.[1]??'',setProperty:(key,value,priority)=>props.set(key,[value,priority]),removeProperty:key=>props.delete(key)}
 const root={...registry(),style,classList:{contains:v=>classes.has(v),add:v=>classes.add(v),remove:v=>classes.delete(v)},setAttribute:(k,v)=>attributes.set(k,v),removeAttribute:k=>attributes.delete(k),closest:()=>null}
 const canvasContext=new Proxy({},{get:()=>()=>{}}),created=[]
 const view={innerWidth:392,innerHeight:844,devicePixelRatio:1,setTimeout(fn,ms){const id=++serial;timers.set(id,{fn,ms});return id},clearTimeout:id=>timers.delete(id),getSelection:()=>({removeAllRanges(){}})}
 const doc={...registry(),defaultView:sandbox?{...view,setTimeout(){throw new Error('sandbox timers must not run')},clearTimeout(){throw new Error('sandbox timers must not run')}}:view,body:{append(){}},head:{append(){}},createElement(tag){const el={tag,style:{},removed:false,setAttribute(){},getContext:()=>canvasContext,remove(){this.removed=true}};created.push(el);return el},createTreeWalker(){let once=false;return {nextNode(){if(once)return null;once=true;return {textContent:'真实笔记正文',parentElement:root,ownerDocument:doc}}}},createRange(){return {setStart(){},setEnd(){},getClientRects:()=>[{left:50,top:50,right:150,bottom:75,width:100,height:25}]}}}
 root.ownerDocument=doc
 const completed=[],dispose=bindNoteCircle(root,armed,value=>completed.push(value),view,stroke,mode)
 const event=(extra={})=>({target:root,cancelable:true,prevented:false,preventDefault(){this.prevented=true},...extra})
 const point=(x,y,id=1)=>({identifier:id,clientX:x,clientY:y})
 const touch=(x,y,id=1)=>event({touches:[point(x,y,id)],changedTouches:[point(x,y,id)]})
 const hold=()=>{for(const [id,timer] of [...timers]){timers.delete(id);assert.equal(timer.ms,450);timer.fn()}}
 return {root,doc,attributes,classes,style,created,completed,timers,dispose,event,touch,point,hold}
}
const loop=[[40,40],[95,35],[160,40],[160,90],[100,100],[40,90],[40,40]]
test('touch hold completes after the browser cancels the parallel pointer stream',()=>{
 const s=surface();s.root.fire('pointerdown',s.event({pointerType:'touch',pointerId:1,clientX:40,clientY:40}));assert.equal(s.timers.size,0)
 const start=s.root.fire('touchstart',s.touch(40,40));assert.equal(start.prevented,false)
 s.hold();assert.equal(s.attributes.get('data-circle-drawing'),'true')
 s.doc.fire('pointercancel',s.event({pointerId:1,pointerType:'touch'}))
 for(const [x,y] of loop.slice(1))assert.equal(s.doc.fire('touchmove',s.touch(x,y)).prevented,true)
 s.doc.fire('touchend',s.event({touches:[],changedTouches:[s.point(40,40)]}))
 assert.equal(s.completed.length,1);assert.equal(s.completed[0].quote,'真实笔记正文');assert.equal(s.attributes.has('data-circle-drawing'),false);s.dispose()
})
test('quick swipe allows native scrolling and cancels the hold timer',()=>{
 const s=surface();s.root.fire('touchstart',s.touch(40,40))
 assert.equal(s.doc.fire('touchmove',s.touch(40,70)).prevented,false);assert.equal(s.timers.size,0)
 s.hold();s.doc.fire('touchend',s.event({changedTouches:[s.point(40,70)]}));assert.equal(s.completed.length,0);s.dispose()
})
test('reading selection is suppressed but input controls remain editable; cleanup restores the surface',()=>{
 const s=surface();assert.ok(s.classes.has('circlenote-circle-surface'));assert.equal(s.root.fire('selectstart',s.event()).prevented,true)
 const target={closest:()=>({tagName:'TEXTAREA'})}
 assert.equal(s.root.fire('selectstart',s.event({target})).prevented,false)
 s.root.fire('touchstart',s.event({target,touches:[s.point(40,40)]}));assert.equal(s.timers.size,0)
 s.dispose();assert.equal(s.classes.size,0);assert.ok(s.created.every(el=>el.removed));assert.equal(s.doc.listeners.size,0);assert.equal(s.root.listeners.size,0)
})
test('multi-touch, cancellation and a hold without drawing never create annotations',()=>{
 for(const reason of ['multi','cancel','tap']){
 const s=surface();s.root.fire('touchstart',s.touch(40,40));s.hold()
 if(reason==='multi')s.root.fire('touchstart',s.event({touches:[s.point(40,40),s.point(50,50,2)]}))
 if(reason==='cancel')s.doc.fire('touchcancel',s.event({changedTouches:[s.point(40,40)]}))
 s.doc.fire('touchend',s.event({changedTouches:[s.point(40,40)]}));assert.equal(s.completed.length,0);assert.equal(s.attributes.has('data-circle-drawing'),false);s.dispose()
 }
})
test('explicit selection still supports immediate mouse rectangle drag',()=>{
 const s=surface(true);assert.equal(s.style.getPropertyValue('touch-action'),'none')
 assert.equal(s.root.fire('pointerdown',s.event({pointerType:'mouse',button:0,pointerId:2,clientX:40,clientY:40})).prevented,true)
 for(const [x,y] of [[70,50],[95,60],[120,70],[150,80]])s.doc.fire('pointermove',s.event({pointerId:2,clientX:x,clientY:y}))
 s.doc.fire('pointerup',s.event({pointerId:2}));assert.equal(s.completed.length,1);assert.equal(s.completed[0].points.length,5)
 s.dispose();assert.equal(s.style.getPropertyValue('touch-action'),'')
})

test('a non-cancelable browser-owned scroll cancels the pending hold before its timer fires',()=>{
 const s=surface();s.root.fire('touchstart',s.touch(40,40))
 const move=s.touch(42,42);move.cancelable=false;s.doc.fire('touchmove',move)
 assert.equal(move.prevented,false);assert.equal(s.timers.size,0)
 s.hold();assert.equal(s.attributes.has('data-circle-drawing'),false);s.dispose()
})

test('sandboxed HTML long-press uses the app clock without executing frame timers',()=>{
 const s=surface(false,true);s.root.fire('touchstart',s.touch(40,40));s.hold()
 assert.equal(s.attributes.get('data-circle-drawing'),'true')
 for(const [x,y] of loop.slice(1))s.doc.fire('touchmove',s.touch(x,y))
 s.doc.fire('touchend',s.event({changedTouches:[s.point(40,40)]}))
 assert.equal(s.completed.length,1);assert.equal(s.completed[0].quote,'真实笔记正文');s.dispose()
})

test('live drawing is delivered to the parent renderer before release with no frame canvas',()=>{
 const updates=[],s=surface(false,true,points=>updates.push(points))
 s.root.fire('touchstart',s.touch(40,40));s.hold()
 assert.equal(updates.at(-1).length,1)
 for(const [x,y] of loop.slice(1,4))s.doc.fire('touchmove',s.touch(x,y))
 assert.equal(s.completed.length,0);assert.equal(updates.at(-1).length,4)
 assert.ok(!s.created.some(el=>el.tag==='canvas'))
 const initial=updates[0];assert.equal(initial.length,1)
 s.doc.fire('touchcancel',s.event({changedTouches:[s.point(40,40)]}))
 assert.equal(updates.at(-1),null);assert.equal(s.completed.length,0);s.dispose()
})

test('configured regular shapes preview during drag and select on two-point release in HTML',()=>{
 for(const mode of ['rectangle','circle']){
  const updates=[],s=surface(false,true,p=>updates.push(p),mode)
  s.root.fire('touchstart',s.touch(35,35));s.hold();s.doc.fire('touchmove',s.touch(180,115))
  assert.equal(s.completed.length,0);assert.equal(updates.at(-1).length,mode==='rectangle'?5:49)
  s.doc.fire('touchend',s.event({changedTouches:[s.point(180,115)]}))
  assert.equal(s.completed.length,1);assert.equal(s.completed[0].quote,'真实笔记正文');assert.equal(s.completed[0].points.length,mode==='rectangle'?5:49);s.dispose()
 }
})

test('a second finger on the canvas margin cancels a live circle before either finger lifts',()=>{
 const s=surface();s.root.fire('touchstart',s.touch(40,40));s.hold()
 for(const [x,y] of loop.slice(1))s.doc.fire('touchmove',s.touch(x,y))
 s.doc.fire('touchstart',s.event({touches:[s.point(40,40),s.point(390,400,2)]}))
 s.doc.fire('touchend',s.event({touches:[s.point(390,400,2)],changedTouches:[s.point(40,40)]}))
 assert.equal(s.completed.length,0);assert.equal(s.attributes.has('data-circle-drawing'),false);s.dispose()
})

test('selected HTML text records its exact project segment and UTF-16 range',()=>{
 const s=surface(true,true)
 s.root.dataset={cnPart:'0'}
 s.root.childNodes=[{}]
 s.root.fire('touchstart',s.touch(40,40))
 for(const [x,y] of loop.slice(1))s.doc.fire('touchmove',s.touch(x,y))
 s.doc.fire('touchend',s.event({touches:[],changedTouches:[s.point(40,40)]}))
 assert.deepEqual(s.completed[0].hits,[{part:0,start:0,end:6,text:'真实笔记正文'}])
 s.dispose()
})
