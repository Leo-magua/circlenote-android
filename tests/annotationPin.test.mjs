import test from 'node:test'
import assert from 'node:assert/strict'
import {quoteOffsets,markCenter,pinShift,shiftedAnchor,annotationCardAnchor,rectsCenter} from '../src/lib/annotationPin.ts'
test('quote anchor survives responsive whitespace and line changes',()=>{const text='前言\n标题 A\n正文   内容\n尾部';const range=quoteOffsets(text,'标题 A\n正文 内容');assert.equal(text.slice(range.start,range.end),'标题 A\n正文   内容')})
test('DOM offsets handle emoji UTF-16 and missing/deleted quotes',()=>{const text='一😀二\n三';const range=quoteOffsets(text,'😀二三');assert.equal(text.slice(range.start,range.end),'😀二\n三');assert.equal(quoteOffsets(text,'不存在'),null);assert.equal(quoteOffsets(text,'   '),null)})
test('pin starts in circle center and tolerates legacy annotations without marks',()=>{assert.deepEqual(markCenter({mark:[{x:10,y:20},{x:70,y:100}]}),{x:40,y:60});assert.deepEqual(markCenter({anchor:{x:12,y:30}}),{x:12,y:30})})
test('card moves with reflowed quote, while resize saves the original coordinate system',()=>{const a={mark:[{x:10,y:20},{x:70,y:100}],anchor:{x:10,y:130}},shift=pinShift(a,{x:80,y:240});const displayed=shiftedAnchor(a.anchor,shift);assert.deepEqual(displayed,{x:50,y:310});assert.deepEqual(shiftedAnchor(displayed,shift,true),a.anchor)})

test('legacy far-away cards open beside the quote instead of preserving stale screen distance',()=>{const a={anchor:{x:20,y:1000},mark:[{x:0,y:0},{x:100,y:100}]},pin={x:300,y:180},view={x:0,y:0,width:700,height:600};assert.deepEqual(annotationCardAnchor(a,pin,view),{x:318,y:198})})
test('near-edge defaults choose the opposite side and fit a narrow viewport',()=>{const point=annotationCardAnchor({}, {x:370,y:500},{x:0,y:0,width:392,height:600});assert.deepEqual(point,{x:114,y:350})})
test('manual offsets survive scroll and quote reflow without accumulating extra shifts',()=>{const a={cardOffset:{x:-100,y:60}},view={x:0,y:200,width:700,height:600};assert.deepEqual(annotationCardAnchor(a,{x:300,y:400},view),{x:200,y:460});assert.deepEqual(annotationCardAnchor(a,{x:150,y:700},view),{x:50,y:760})})
test('off-screen unselected quote does not pile its card onto the viewport edge',()=>{const result=annotationCardAnchor({}, {x:120,y:2000},{x:0,y:0,width:392,height:600});assert.ok(result.y>600)})
test('multi-column quote pins use the selected region, rather than an arbitrary middle fragment',()=>{
 const rects=[{left:20,top:100,width:40,height:20},{left:300,top:100,width:60,height:20},{left:20,top:200,width:40,height:20}]
 assert.deepEqual(rectsCenter(rects),{x:190,y:160})
})
test('hidden or empty quote rectangles do not pull the pin to the page origin',()=>{
 assert.deepEqual(rectsCenter([{left:0,top:0,width:0,height:0},{left:80,top:400,width:40,height:20}]),{x:100,y:410})
 assert.equal(rectsCenter([]),null)
})
