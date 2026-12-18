import assert from 'node:assert/strict'
import test from 'node:test'
import { loadChatBoard, CHAT_BOARD_KEY, contextsForTurn, buildTurnContext, messagesForTurn, parseSse } from '../src/lib/chatSessions.ts'
function storage(values) {const map=new Map(Object.entries(values));return {getItem:key=>map.get(key)??null,key:index=>[...map.keys()][index]??null,length:map.size}}
test('legacy per-note history survives migration as separate conversations',()=>{
  const a='circlenote.interaction.v1:http://127.0.0.1:3100:cognihub-notes:A.html'
  const b='circlenote.interaction.v1:http://127.0.0.1:3100:cognihub-notes:B.md'
  const old={conversations:{hermes:[{role:'user',content:'A question'},{role:'assistant',content:'A answer'}],codex:[{role:'user',content:'Codex question'}]},annotations:[]}
  const board=loadChatBoard(storage({[a]:JSON.stringify(old),[b]:JSON.stringify({conversations:{hermes:[{role:'user',content:'B question'}]}})}))
  assert.equal(board.conversations.length,4)
  assert.ok(board.conversations.some(c=>c.messages.some(m=>m.content==='A answer')))
  assert.ok(board.conversations.some(c=>c.provider==='codex'&&c.messages[0]?.content==='Codex question'))
  assert.ok(board.conversations.some(c=>c.messages[0]?.note?.title==='B'))
})
test('history restores active conversation, drafts, pending streams and old notes',()=>{
  const board=loadChatBoard(storage({}));const room=board.conversations[0]
  room.draft='unfinished question';room.messages.push({id:'x',role:'assistant',content:'partial',state:'streaming',jobId:'a'.repeat(32)})
  const restored=loadChatBoard(storage({[CHAT_BOARD_KEY]:JSON.stringify(board)}))
  assert.equal(restored.activeId,room.id);assert.equal(restored.conversations[0].draft,'unfinished question')
  assert.equal(restored.conversations[0].messages[0].jobId,'a'.repeat(32))
})
test('switching to B retains A as historical context while B is the current full note',()=>{
  const a={id:'a',title:'A',path:'A.html',format:'.html',content:'old A'}
  const b={id:'b',title:'B',path:'B.md',format:'.md',content:'stale B'}
  const history=contextsForTurn([a,b],{...b,content:'updated B'})
  assert.deepEqual(history,[a]);assert.equal(contextsForTurn([a,b],a)[0].content,'stale B')
})
test('SSE handles chunk boundaries, Unicode, CRLF and heartbeat comments',()=>{
  const first=parseSse(': heartbeat\n\ndata: {"state":"running","text":"中')
  assert.deepEqual(first.events,[])
  const next=parseSse(first.rest+'文"}\r\n\r\ndata: {"state":"completed","text":"中文"}\n\n')
  assert.equal(next.events.length,2);assert.equal(JSON.parse(next.events[0]).text,'中文');assert.equal(next.rest,'')
})

test('long conversations fit request limits without truncating stored history',()=>{
  const history=Array.from({length:40},(_,i)=>({id:String(i),role:i%2?'assistant':'user',content:'中'.repeat(20000),state:i%2?'completed':undefined}))
  history.push({id:'question',role:'user',content:'current question',note:{id:'b',title:'B',path:'B.md',format:'.md'}})
  const request=messagesForTurn(history)
  assert.ok(JSON.stringify(request).length<=60000)
  assert.ok(request.every(m=>m.content.length<=12000))
  assert.equal(request.at(-1).content,'current question');assert.equal(request.at(-1).note.id,'b')
  assert.equal(history.length,41);assert.equal(history[0].content.length,20000)
})

test('context skips failed, cancelled, streaming and orphan messages as complete turns',()=>{
  const messages=[{id:'orphan',role:'assistant',content:'orphan answer'},
    {id:'a',role:'user',content:'successful question'},{id:'aa',role:'assistant',content:'successful answer',state:'completed',replyTo:'a'},
    {id:'b',role:'user',content:'failed question'},{id:'bb',role:'assistant',content:'partial failure',state:'error'},
    {id:'c',role:'user',content:'cancelled question'},{id:'cc',role:'assistant',content:'stopped',state:'cancelled'},
    {id:'d',role:'user',content:'pending question'},{id:'dd',role:'assistant',content:'pending',state:'streaming'},
    {id:'new',role:'user',content:'current question'}]
  assert.deepEqual(messagesForTurn(messages).map(m=>m.content),['successful question','successful answer','current question'])
  assert.equal(messages.length,10)
})
test('history limit keeps complete pairs and the newest user question',()=>{
  const messages=Array.from({length:60},(_,i)=>({id:String(i),role:i%2?'assistant':'user',content:String(i),state:i%2?'completed':undefined}))
  messages.push({id:'last',role:'user',content:'last'})
  const selected=messagesForTurn(messages)
  assert.equal(selected.length,35);assert.equal(selected[0].role,'user');assert.equal(selected.at(-1).content,'last')
  for(let i=0;i<selected.length-1;i+=2){assert.equal(selected[i].role,'user');assert.equal(selected[i+1].role,'assistant')}
})
test('turn summary matches actual current note, older excerpts and selected history',()=>{
  const b={id:'b',title:'B',path:'B.html',format:'.html',content:'新'.repeat(81000)}
  const a={id:'a',title:'A',path:'A.md',format:'.md',content:'旧'.repeat(9000)}
  const messages=[{id:'a-user',role:'user',content:'old question',note:a},{id:'a-ai',role:'assistant',content:'x'.repeat(13000),state:'completed'},
    {id:'failed-user',role:'user',content:'failed question'},{id:'failed-ai',role:'assistant',content:'failure',state:'error'},
    {id:'new',role:'user',content:'new question',note:b}]
  const request=buildTurnContext(b,messages,[a,b],'圈'.repeat(13000))
  assert.equal(request.content.length,80000);assert.equal(request.quote.length,12000)
  assert.equal(request.summary.note.id,'b');assert.equal(request.summary.originalChars,81000)
  assert.equal(request.summary.historyTurns,1);assert.equal(request.summary.historyMessages,2);assert.equal(request.summary.omittedMessages,2)
  assert.equal(request.summary.truncatedMessages,1);assert.equal(request.contexts.length,1);assert.equal(request.contexts[0].id,'a')
  assert.equal(request.summary.historicalNotes[0].chars,8000);assert.equal(request.summary.currentChars,request.content.length)
})
test('message dates and context survive reload while malformed optional metadata is isolated',()=>{
  const board=loadChatBoard(storage({})),room=board.conversations[0]
  const note={id:'a',title:'A',path:'A.md',format:'.md',content:'A body'}
  const user={id:'user',role:'user',content:'question',createdAt:1700000000000}
  const request=buildTurnContext(note,[user],[])
  room.messages=[user,{id:'ai',role:'assistant',content:'answer',createdAt:1700000000000,context:request.summary,provider:'hermes',state:'completed'},
    {id:'old',role:'user',content:'old',createdAt:'invalid',context:{bad:'metadata'}}]
  const restored=loadChatBoard(storage({[CHAT_BOARD_KEY]:JSON.stringify(board)})).conversations[0]
  assert.equal(restored.messages[1].context.note.title,'A');assert.equal(restored.messages[1].createdAt,1700000000000)
  assert.equal(restored.messages[2].createdAt,undefined);assert.equal(restored.messages[2].context,undefined);assert.equal(restored.messages.length,3)
})
