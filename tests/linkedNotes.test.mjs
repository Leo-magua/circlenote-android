import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTurnContext,newConversation,loadChatBoard,CHAT_BOARD_KEY} from '../src/lib/chatSessions.ts'
const current={id:'current',title:'当前笔记',path:'current.md',format:'.md',content:'当前正文'},note=(id,content)=>({id,title:id,path:id+'.md',format:'.md',content}),question=[{id:'u',role:'user',content:'比较这些笔记'}]
test('selected notes are sent as bounded content, not just file names',()=>{
 const result=buildTurnContext({...current,linkedNotes:[note('A','A最新正文'),note('B','B最新正文')]},question,[note('old','旧缓存')])
 assert.deepEqual(result.contexts.map(n=>n.content),['A最新正文','B最新正文']);assert.equal(result.content,'当前正文');assert.equal(result.contexts.length,2)
})
test('removing all tags excludes stale cached note contexts',()=>{
 assert.deepEqual(buildTurnContext({...current,linkedNotes:[]},question,[note('old','旧缓存')]).contexts,[])
})
test('each fresh send can replace a linked note snapshot and current note remains separate',()=>{
 const first=buildTurnContext({...current,linkedNotes:[note('A','旧正文')]},question,[]),second=buildTurnContext({...current,linkedNotes:[note('A','新正文')]},question,[])
 assert.equal(first.contexts[0].content,'旧正文');assert.equal(second.contexts[0].content,'新正文')
 assert.equal(buildTurnContext({...current,linkedNotes:[current]},question,[]).contexts.length,0)
 const capped=buildTurnContext({...current,linkedNotes:Array.from({length:6},(_,i)=>note('n'+i,'x'.repeat(9000)))},question,[])
 assert.equal(capped.contexts.length,4);assert.ok(capped.contexts.every(n=>n.content.length<=8000))
})
test('conversation tags restore independently and damaged tags do not discard history',()=>{
 const room=newConversation();room.messages=question;room.attachments=[note('A','ignored')];const data={version:2,activeId:room.id,conversations:[room]}
 const store={getItem:key=>key===CHAT_BOARD_KEY?JSON.stringify(data):null,length:0,key:()=>null}
 assert.equal(loadChatBoard(store).conversations[0].attachments[0].id,'A')
 room.attachments=[{broken:true}];const recovered=loadChatBoard(store).conversations[0];assert.equal(recovered.id,room.id);assert.equal(recovered.messages[0].content,'比较这些笔记');assert.deepEqual(recovered.attachments,[])
})
