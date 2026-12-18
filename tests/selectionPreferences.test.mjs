import test from 'node:test'
import assert from 'node:assert/strict'
import {selectionOutline,readSelectionMode} from '../src/lib/selectionPreferences.ts'
import {insertEditorVoice} from '../src/lib/editorVoice.ts'
test('selection preference survives storage and fails closed to freehand',()=>{
 for(const mode of ['freehand','rectangle','circle'])assert.equal(readSelectionMode({getItem:()=>mode}),mode)
 assert.equal(readSelectionMode({getItem:()=> 'unknown'}),'freehand');assert.equal(readSelectionMode({getItem:()=>{throw Error('blocked')}}),'freehand')
})
test('rectangles support reverse drags and close the same polygon used for preview',()=>{
 assert.deepEqual(selectionOutline([{x:100,y:80},{x:20,y:10}],'rectangle'),[{x:100,y:80},{x:20,y:80},{x:20,y:10},{x:100,y:10},{x:100,y:80}])
})
test('circle outline has equal radii, is closed and supports every drag direction',()=>{
 for(const b of [{x:100,y:80},{x:-100,y:80},{x:100,y:-80},{x:-100,y:-80}]){
  const shape=selectionOutline([{x:0,y:0},b],'circle'),xs=shape.map(p=>p.x),ys=shape.map(p=>p.y)
  assert.equal(shape.length,49);assert.ok(Math.abs(Math.max(...xs)-Math.min(...xs)-(Math.max(...ys)-Math.min(...ys)))<1e-8)
  assert.ok(Math.hypot(shape[0].x-shape[48].x,shape[0].y-shape[48].y)<1e-8)
 }
})
test('freehand retains its actual gesture and long-press start stays a single point',()=>{
 const points=[{x:1,y:2},{x:3,y:4},{x:7,y:1}];assert.deepEqual(selectionOutline(points,'freehand'),points);assert.notEqual(selectionOutline(points,'freehand'),points)
 assert.deepEqual(selectionOutline(points.slice(0,1),'circle'),points.slice(0,1))
})
test('voice replaces selected Markdown source while retaining formatting and surrounding text',()=>{
 const source='# 标题\n\n- 原始条目\n- 保留条目\n',start=source.indexOf('原始条目')
 assert.deepEqual(insertEditorVoice(source,'语音写入',start,start+4),{content:'# 标题\n\n- 语音写入\n- 保留条目\n',cursor:start+4})
 assert.deepEqual(insertEditorVoice('前后','插入',1,1),{content:'前插入后',cursor:3})
})
test('voice range is bounded and never deletes content outside selection',()=>{
 assert.equal(insertEditorVoice('正文','补充',NaN,Infinity).content,'正文补充');assert.equal(insertEditorVoice('正文','前缀',-5,-1).content,'前缀正文')
})
