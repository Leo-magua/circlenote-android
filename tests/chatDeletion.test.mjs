import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAT_BOARD_KEY, loadChatBoard, removeConversation } from '../src/lib/chatSessions.ts'
const room=(id,updated,provider='hermes')=>({id,title:id,provider,created:1,updated,draft:id+' draft',messages:[{id:id+'q',role:'user',content:id+' question'}],contexts:[{id,title:id,path:id+'.md',format:'.md',content:id+' body'}]})
test('deleting another conversation preserves current draft, messages and note context',()=>{
  const a=room('a',10),b=room('b',20),board={version:2,activeId:'a',conversations:[a,b]}
  const next=removeConversation(board,'b')
  assert.equal(next.activeId,'a');assert.deepEqual(next.conversations,[a]);assert.equal(next.conversations[0],a)
  assert.equal(board.conversations.length,2)
})
test('deleting the current conversation switches to the most recently updated remaining room',()=>{
  const board={version:2,activeId:'a',conversations:[room('a',10),room('c',20),room('b',30)]}
  const next=removeConversation(board,'a')
  assert.equal(next.activeId,'b');assert.deepEqual(next.conversations.map(c=>c.id),['c','b'])
  assert.equal(next.conversations.find(c=>c.id==='b').draft,'b draft')
})
test('deleting the final room leaves a valid empty room with the same provider and no previous context',()=>{
  const next=removeConversation({version:2,activeId:'a',conversations:[room('a',10,'codex')]},'a')
  assert.equal(next.conversations.length,1)
  const fresh=next.conversations[0]
  assert.equal(fresh.id,next.activeId);assert.notEqual(fresh.id,'a');assert.equal(fresh.provider,'codex')
  assert.equal(fresh.draft,'');assert.deepEqual(fresh.messages,[]);assert.deepEqual(fresh.contexts,[])
})
test('deleted migrated history does not reappear on reload; unknown deletion is a no-op',()=>{
  const oldKey='circlenote.interaction.v1:http://localhost:cogni:A.md'
  const values=new Map([[oldKey,JSON.stringify({conversations:{hermes:[{role:'user',content:'legacy question'}]}})]])
  const storage={getItem:key=>values.get(key)??null,key:i=>[...values.keys()][i],get length(){return values.size}}
  let board=loadChatBoard(storage)
  for(const c of [...board.conversations])board=removeConversation(board,c.id)
  values.set(CHAT_BOARD_KEY,JSON.stringify(board))
  const loaded=loadChatBoard(storage)
  assert.equal(loaded.conversations.length,1);assert.equal(loaded.conversations[0].messages.length,0)
  assert.equal(removeConversation(loaded,'missing'),loaded)
})
