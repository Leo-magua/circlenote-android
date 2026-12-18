import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTurnContext,prepareNoteContext} from '../src/lib/chatSessions.ts'
const note={id:'note-a',title:'A',path:'A.md',format:'.md',content:'当前正文'}
const messages=[{id:'q',role:'user',content:'查看批注'}]
test('current written annotations enter the prompt without manually quoting or changing the source',()=>{
 const annotated={...note,annotations:[{quote:'常见内容',text:'需要补充移动端说明'},{quote:'空白卡片',text:'  '}]}
 const result=buildTurnContext(annotated,messages,[])
 assert.ok(result.content.includes('需要补充移动端说明'));assert.ok(result.content.includes('常见内容'))
 assert.equal(result.quote,'');assert.equal(result.summary.annotationCount,1);assert.equal(result.summary.currentChars,note.content.length)
 assert.equal(annotated.content,'当前正文');assert.equal(result.note.annotations,undefined)
})
test('switching notes uses the current annotations and keeps previous annotations in historical context',()=>{
 const first={...note,annotations:[{quote:'A选区',text:'A的批注'}]}
 const snapshot={...note,content:prepareNoteContext(first,8000).content}
 const next={...note,id:'note-b',title:'B',annotations:[{quote:'B选区',text:'B的最新批注'}]}
 const result=buildTurnContext(next,messages,[snapshot])
 assert.ok(result.content.includes('B的最新批注'));assert.ok(!result.content.includes('A的批注'))
 assert.ok(result.contexts[0].content.includes('A的批注'));assert.equal(result.summary.note.id,'note-b')
 // A later edit or removal is read again for the next turn.
 assert.equal(buildTurnContext({...next,annotations:[]},messages,[snapshot]).summary.annotationCount,0)
})
test('long annotations fit the gateway budget, retain recent data and report truncation without changing stored notes',()=>{
 const annotations=Array.from({length:30},(_,i)=>({quote:'引'.repeat(5000),text:String(i)+'\\"'.repeat(8000)}))
 const input={...note,content:'正'.repeat(81000),annotations}
 const result=buildTurnContext(input,messages,[])
 assert.ok(result.content.length<=80000);assert.ok(result.content.includes('29'))
 assert.ok(result.summary.annotationCount<30);assert.ok(result.summary.annotationTruncated>0)
 const data=result.content.split('<当前笔记批注JSON>\n')[1].split('\n</当前笔记批注JSON>')[0]
 assert.equal(JSON.parse(data).length,result.summary.annotationCount)
 assert.equal(input.content.length,81000);assert.equal(input.annotations.length,30)
 assert.ok(prepareNoteContext(input,8000).content.length<=8000)
})
