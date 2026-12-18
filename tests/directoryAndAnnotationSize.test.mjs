import test from 'node:test'
import assert from 'node:assert/strict'
import {directoryBounds,fitDirectoryWidth,readDirectoryWidths,DIRECTORY_WIDTH_KEY} from '../src/lib/directoryWidth.ts'
import {resizeAnnotation} from '../src/lib/annotationSize.ts'
import {annotationViewport} from '../src/lib/noteAnnotations.ts'
test('directory width preserves room for a note and fits phone drawers',()=>{
 assert.equal(fitDirectoryWidth(900,700,true),420)
 assert.equal(fitDirectoryWidth(10,1280,true),220)
 assert.equal(fitDirectoryWidth(500,392,false),368)
 assert.equal(fitDirectoryWidth(300,220,false),196)
 assert.deepEqual(directoryBounds(700,true),{min:220,max:420})
})
test('independent expanded and drawer widths restore and malformed preferences recover',()=>{
 assert.deepEqual(readDirectoryWidths({getItem:key=>key===DIRECTORY_WIDTH_KEY?JSON.stringify({expanded:410,drawer:280}):null}),{expanded:410,drawer:280})
 assert.deepEqual(readDirectoryWidths({getItem:()=>'{broken'}),{expanded:320,drawer:320})
 assert.deepEqual(readDirectoryWidths({getItem:()=>JSON.stringify({expanded:-5,drawer:5000})}),{expanded:220,drawer:720})
})
test('annotation corner resize changes both dimensions and opposite corner stays fixed',()=>{
 const start={x:40,y:60,width:238,height:132},bounds={width:700,height:600}
 assert.deepEqual(resizeAnnotation(start,'se',80,90,bounds),{x:40,y:60,width:318,height:222})
 const next=resizeAnnotation(start,'nw',20,10,bounds)
 assert.equal(next.x+next.width,start.x+start.width);assert.equal(next.y+next.height,start.y+start.height)
})
test('annotation dimensions fit keyboard viewport without changing saved preferred size',()=>{
 const size={width:400,height:350},view=annotationViewport({x:180,y:560},{x:0,y:0},{width:392,height:260},true,size)
 assert.equal(view.width,376);assert.equal(view.height,244);assert.ok(view.y+view.height<=260)
 assert.deepEqual(size,{width:400,height:350})
 const restored=annotationViewport({x:180,y:560},{x:0,y:0},{width:700,height:740},true,size)
 assert.equal(restored.height,350);assert.equal(restored.width,400)
})

test('moving an annotation preserves size, clamps edges and can return to its original position',()=>{const start={x:40,y:60,width:238,height:132},bounds={width:700,height:600};assert.deepEqual(resizeAnnotation(start,'move',100,80,bounds),{...start,x:140,y:140});assert.deepEqual(resizeAnnotation(start,'move',-1000,1000,bounds),{...start,x:8,y:460});assert.deepEqual(resizeAnnotation(resizeAnnotation(start,'move',100,80,bounds),'move',-100,-80,bounds),start)})
