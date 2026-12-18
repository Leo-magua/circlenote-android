import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultPanel, changePanel, reflowPanel, readPanel, savePanel, PANEL_LAYOUT_KEY } from '../src/lib/chatPanelLayout.ts'
const bounds={width:900,height:800},start={x:200,y:100,width:380,height:500}
test('drag stays in bounds including very small phone viewports',()=>{
  assert.deepEqual(changePanel(start,'move',-1000,1000,bounds),{...start,x:8,y:292})
  const small=defaultPanel({width:280,height:220})
  assert.deepEqual(small,{x:8,y:8,width:264,height:204})
})
test('each resize edge keeps the opposite edge fixed and obeys limits',()=>{
  assert.deepEqual(changePanel(start,'nw',-1000,-1000,bounds),{x:8,y:8,width:572,height:592})
  assert.deepEqual(changePanel(start,'nw',1000,1000,bounds),{x:280,y:240,width:300,height:360})
  assert.deepEqual(changePanel(start,'se',1000,1000,bounds),{...start,width:692,height:692})
  assert.deepEqual(changePanel(start,'w',50,70,bounds),{x:250,y:100,width:330,height:500})
  assert.deepEqual(changePanel(start,'n',50,30,bounds),{x:200,y:130,width:380,height:470})
  assert.deepEqual(changePanel(start,'e',50,30,bounds),{...start,width:430})
  assert.deepEqual(changePanel(start,'s',50,30,bounds),{...start,height:530})
  assert.deepEqual(changePanel(start,'ne',50,-30,bounds),{x:200,y:70,width:430,height:530})
  assert.deepEqual(changePanel(start,'sw',-50,30,bounds),{x:150,y:100,width:430,height:530})
})
test('directory and viewport changes retain docking position and keep handles reachable',()=>{
  const right={rect:{x:512,y:8,width:380,height:784},bounds}
  assert.deepEqual(reflowPanel(right,{width:392,height:700}),{x:8,y:8,width:376,height:684})
  assert.equal(reflowPanel(right,{width:1200,height:800}).x,812)
})
test('phone and unfolded preferences persist separately; reset and corrupt storage are safe',()=>{
  const map=new Map(),storage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)}
  savePanel(storage,false,{rect:start,bounds});savePanel(storage,true,{rect:defaultPanel({width:392,height:700}),bounds:{width:392,height:700}})
  assert.deepEqual(readPanel(storage,false),{rect:start,bounds});assert.ok(readPanel(storage,true))
  savePanel(storage,false,null);assert.equal(readPanel(storage,false),undefined);assert.ok(readPanel(storage,true))
  map.set(PANEL_LAYOUT_KEY,'broken');assert.equal(readPanel(storage,true),undefined)
  savePanel(storage,false,{rect:start,bounds});assert.deepEqual(readPanel(storage,false),{rect:start,bounds})
  map.set(PANEL_LAYOUT_KEY,JSON.stringify({wide:{rect:{...start,width:-1},bounds}}));assert.equal(readPanel(storage,false),undefined)
  assert.doesNotThrow(()=>savePanel({getItem:()=>{throw Error()},setItem:()=>{throw Error()}},true,null))
})
