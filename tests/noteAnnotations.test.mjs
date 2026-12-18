import test from 'node:test'
import assert from 'node:assert/strict'
import {circleInDocument,annotationAnchor,annotationViewport} from '../src/lib/noteAnnotations.ts'
test('HTML frame selection includes frame offset and document scroll',()=>{
 assert.deepEqual(circleInDocument([{x:40,y:60}],{x:0,y:10},{x:0,y:400}),[{x:40,y:470}])
})
test('Markdown selection removes the outer page origin',()=>{
 assert.deepEqual(circleInDocument([{x:310,y:260}],{x:-280,y:-60},{x:0,y:120}),[{x:30,y:320}])
})
test('card follows its circle and fits a phone viewport above bottom controls',()=>{
 const points=[{x:330,y:860},{x:385,y:900}],bounds={width:392,height:740},scroll={x:0,y:400}
 const anchor=annotationAnchor(points,bounds,scroll)
 assert.equal(anchor.x,146);assert.equal(anchor.y,912)
 const view=annotationViewport(anchor,{x:0,y:480},bounds)
 assert.equal(view.y,432);assert.equal(view.width,238);assert.equal(view.visible,true)
})
test('circle near bottom places its annotation above the selection',()=>{
 const anchor=annotationAnchor([{x:20,y:650},{x:100,y:700}],{width:392,height:740},{x:0,y:0})
 assert.equal(anchor.y,506)
})
test('offscreen annotations hide and narrow cards fit inside reading area',()=>{
 assert.equal(annotationViewport({x:20,y:200},{x:0,y:500},{width:220,height:600}).visible,false)
 const view=annotationViewport({x:210,y:200},{x:0,y:0},{width:220,height:600})
 assert.equal(view.x,8);assert.equal(view.width,204)
})

test('focused annotation remains mounted and visible when keyboard reduces the reading height',()=>{
 const anchor={x:180,y:560},bounds={width:392,height:260}
 const idle=annotationViewport(anchor,{x:0,y:0},bounds)
 const editing=annotationViewport(anchor,{x:0,y:0},bounds,true)
 assert.equal(idle.visible,false)
 assert.equal(editing.visible,true)
 assert.ok(editing.y>=8&&editing.y+132<=bounds.height)
 // Shrinking does not change the stored document anchor.
 assert.deepEqual(anchor,{x:180,y:560})
})

test('idle annotation scrolls smoothly past the top edge without hovering at y=8 and hides once scrolled away',()=>{
 const anchor={x:40,y:120},bounds={width:392,height:600}
 const partial=annotationViewport(anchor,{x:0,y:160},bounds,false)
 assert.equal(partial.visible,true)
 assert.equal(partial.y,-40)
 const gone=annotationViewport(anchor,{x:0,y:260},bounds,false)
 assert.equal(gone.visible,false)
})
