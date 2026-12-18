import test from 'node:test'
import assert from 'node:assert/strict'
import {bindNoteCanvas,moveNoteCamera,boundNoteCamera,notePointToScreen,screenPointToNote} from '../src/lib/noteCanvas.ts'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`)
test('zoom preserves the touched document point and follows a moving midpoint',()=>{
 const before={scale:1.4,x:-30,y:40},from={x:130,y:220},to={x:160,y:240},scroll={x:12,y:900}
 const point=screenPointToNote(from,before,scroll),after=moveNoteCamera(before,from,to,1.5),screen=notePointToScreen(point,after,scroll)
 near(after.scale,2.1);near(screen.x,to.x);near(screen.y,to.y)
})
test('limits retain focal invariance, and equal-distance fingers translate at 100%',()=>{
 for(const ratio of [.001,1000]){
  const c=moveNoteCamera({scale:1,x:0,y:0},{x:100,y:200},{x:100,y:200},ratio)
  assert.equal(c.scale,ratio<1?.5:3);const p=screenPointToNote({x:100,y:200},c,{x:0,y:0});near(p.x,100);near(p.y,200)
 }
 assert.deepEqual(moveNoteCamera({scale:1,x:0,y:0},{x:50,y:60},{x:90,y:100},1),{scale:1,x:40,y:40})
 const bounded=boundNoteCamera({scale:3,x:-99999,y:99999},392,800)
 assert.equal(bounded.x,80-392*3);assert.equal(bounded.y,720)
})
test('stored annotation coordinates survive zoom, pan, scroll and reset without drift',()=>{
 const mark={x:230,y:1520},scroll={x:10,y:1300}
 for(const scale of [.5,1,2,3]){
  const c={scale,x:45,y:-120},screen=notePointToScreen(mark,c,scroll),logical=screenPointToNote(screen,c,scroll)
  near(mark.x,logical.x);near(mark.y,logical.y)
 }
})
function fixture(){
 const registry=()=>({listeners:new Map(),addEventListener(t,fn){this.listeners.set(t,fn)},removeEventListener(t){this.listeners.delete(t)},fire(t,e){this.listeners.get(t)?.(e)}})
 const doc=registry(),root={...registry(),ownerDocument:doc,style:{touchAction:''}};let camera={scale:1,x:0,y:0},writes=0
 const dispose=bindNoteCanvas(root,{read:()=>camera,write:c=>{camera=c;writes++},bounds:()=>({width:400,height:800}),point:p=>p})
 const touch=(id,x,y)=>({identifier:id,clientX:x,clientY:y}),event=touches=>({touches,cancelable:true,prevented:false,preventDefault(){this.prevented=true}})
 return {root,doc,dispose,touch,event,get camera(){return camera},get writes(){return writes}}
}
test('single finger remains native; two fingers zoom and pan; last finger cannot continue the gesture',()=>{
 const f=fixture(),t=f.touch,e=f.event
 const one=e([t(1,50,100)]);f.root.fire('touchstart',one);f.doc.fire('touchmove',one);assert.equal(one.prevented,false);assert.equal(f.writes,0)
 const two=e([t(1,50,100),t(2,150,100)]);f.root.fire('touchstart',two);assert.equal(two.prevented,true)
 f.doc.fire('touchmove',e([t(2,220,140),t(1,20,140)]));assert.deepEqual(f.camera,{scale:2,x:-80,y:-60})
 f.doc.fire('touchend',e([t(1,20,140)]));f.doc.fire('touchmove',e([t(1,30,160)]));assert.equal(f.writes,1)
 f.doc.fire('touchend',e([]));const next=e([t(4,30,160)]);f.root.fire('touchstart',next);f.doc.fire('touchmove',next);assert.equal(next.prevented,false)
 f.dispose();assert.equal(f.doc.listeners.size,0);assert.equal(f.root.listeners.size,0);assert.equal(f.root.style.touchAction,'')
})
test('three fingers and cancellation cannot reuse a stale midpoint',()=>{
 const f=fixture(),t=f.touch,e=f.event
 f.root.fire('touchstart',e([t(1,0,0),t(2,100,0)]));f.doc.fire('touchmove',e([t(1,0,0),t(2,100,0),t(3,150,0)]));f.doc.fire('touchmove',e([t(1,100,0),t(2,200,0)]));assert.equal(f.writes,0)
 f.doc.fire('touchcancel',e([]));f.root.fire('touchstart',e([t(4,50,50),t(5,150,50)]));f.doc.fire('touchmove',e([t(4,50,50),t(5,150,50)]));assert.deepEqual(f.camera,{scale:1,x:0,y:0});f.dispose()
})
