import test from 'node:test'
import assert from 'node:assert/strict'
import {paintLiveNoteCircle} from '../src/lib/liveNoteCircle.ts'
import {circleInDocument} from '../src/lib/noteAnnotations.ts'
function svg(){const node=()=>({style:{},attrs:new Map(),setAttribute(key,value){this.attrs.set(key,value)}}),ring=node(),line=node(),surface={style:{},querySelector:tag=>tag==='circle'?ring:line};return {surface,ring,line}}
test('holding displays a visible activation ring before any release',()=>{
 const {surface,ring,line}=svg();paintLiveNoteCircle(surface,[{x:23,y:40}])
 assert.equal(surface.style.visibility,'visible');assert.equal(ring.attrs.get('cx'),'23');assert.equal(ring.attrs.get('cy'),'40');assert.equal(ring.style.display,'');assert.equal(line.attrs.get('points'),'')
})
test('HTML frame coordinates paint visible live points in the parent before touchend',()=>{
 const {surface,ring,line}=svg(),points=[{x:20,y:30},{x:80,y:35},{x:100,y:80}]
 paintLiveNoteCircle(surface,circleInDocument(points,{x:15,y:24},{x:0,y:0}))
 assert.equal(surface.style.visibility,'visible');assert.equal(ring.style.display,'none');assert.equal(line.attrs.get('points'),'35,54 95,59 115,104')
 assert.deepEqual(points[0],{x:20,y:30})
})
test('release or cancellation removes the temporary stroke instead of leaving stale ink',()=>{
 const {surface,ring,line}=svg();paintLiveNoteCircle(surface,[{x:1,y:2},{x:3,y:4}]);paintLiveNoteCircle(surface,null)
 assert.equal(surface.style.visibility,'hidden');assert.equal(line.attrs.get('points'),'');assert.equal(ring.style.display,'none')
})
