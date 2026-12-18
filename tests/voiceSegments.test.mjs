import test from 'node:test'
import assert from 'node:assert/strict'
import {VoiceSegmenter,VoiceSession,appendVoiceText,joinVoiceSegments} from '../src/lib/voiceSegments.ts'
const tick=()=>new Promise(r=>setImmediate(r))
const loud=n=>new Float32Array(n).fill(.1),quiet=n=>new Float32Array(n)
test('silence does not cause billable segment requests',()=>{const s=new VoiceSegmenter(1000);for(let i=0;i<20;i++)assert.equal(s.push(quiet(250)),null);assert.equal(s.flush(),null)})
test('continuous audio cuts near four seconds and keeps the last tail',()=>{const s=new VoiceSegmenter(1000);for(let i=0;i<3;i++)assert.equal(s.push(loud(1000)),null);assert.equal(s.push(loud(1000)).length,4000);s.push(loud(300));assert.equal(s.flush().length,300);assert.equal(s.flush(),null)})
test('pause flushes speech and retains order without silent-only jobs',()=>{const s=new VoiceSegmenter(1000);s.push(loud(300));s.push(quiet(400));const part=s.push(quiet(400));assert.equal(part.length,1100);assert.equal(part[0],new Float32Array([.1])[0]);assert.equal(s.flush(),null)})
test('text appears while recording, but inserts only once after release and all jobs finish',async()=>{let finish;const commits=[],states=[];const session=new VoiceSession(async audio=>audio.size===1?'第一段':await new Promise(r=>finish=r),v=>states.push(v),text=>commits.push(text));session.add(new Blob(['a']));await tick();assert.equal(states.at(-1).text,'第一段');assert.equal(commits.length,0);session.add(new Blob(['bb']));await tick();session.stop();assert.equal(commits.length,0);finish('第二段');await tick();assert.deepEqual(commits,['第一段第二段']);session.stop();session.retry();await tick();assert.equal(commits.length,1)})
test('retry only failed parts, retaining successful text and original ordering',async()=>{const calls=[],commits=[];let failed=false;const session=new VoiceSession(async audio=>{const id=await audio.text();calls.push(id);if(id==='a'&&!failed){failed=true;throw new Error('network')}return id},()=>{},text=>commits.push(text));session.add(new Blob(['a']));session.add(new Blob(['b']));session.stop();await tick();await tick();assert.deepEqual(commits,[]);assert.equal(session.snapshot().text,'b');assert.equal(session.snapshot().failed,1);session.retry();await tick();assert.deepEqual(calls,['a','b','a']);assert.deepEqual(commits,['a b'])})
test('cancel aborts active work and prevents queued or late output',async()=>{let finish,signal,calls=0;const commits=[];const session=new VoiceSession(async(_,s)=>{calls++;signal=s;return await new Promise(r=>finish=r)},()=>{},text=>commits.push(text));session.add(new Blob(['a']));session.add(new Blob(['b']));session.stop();session.cancel();assert.equal(signal.aborted,true);finish('late');await tick();assert.equal(calls,1);assert.deepEqual(commits,[])})
test('empty recording never invents a transcript',()=>{const commits=[];const session=new VoiceSession(async()=>'',()=>{},text=>commits.push(text));session.stop();assert.equal(session.snapshot().finished,true);assert.deepEqual(commits,[])})

test('Chinese speech fragments form one paragraph while keeping ASR punctuation',()=>{
 assert.equal(joinVoiceSegments(['我希望这个','页面可以更简洁，','不要每一段都换行。']),'我希望这个页面可以更简洁，不要每一段都换行。')
 assert.equal(joinVoiceSegments(['第一句。','第二句！']),'第一句。第二句！')
})
test('English words and sentence boundaries retain spaces without separating punctuation',()=>{
 assert.equal(joinVoiceSegments(['Please use','the API','key.','It works',', yes.']),'Please use the API key. It works, yes.')
 assert.equal(joinVoiceSegments(['I don',"'t change",'anything.']),'I don\'t change anything.')
})
test('ASR-internal line breaks are flattened for Chinese and English',()=>{
 assert.equal(joinVoiceSegments(['  我希望\r\n页面简洁，  ','\n可以吗？\n']),'我希望页面简洁，可以吗？')
 assert.equal(joinVoiceSegments(['API\nKey','and\nmodel']),'API Key and model')
})
test('mixed note names and identifiers are preserved without invented punctuation or paraphrasing',()=>{
 assert.equal(joinVoiceSegments(['使用 Hermes','读取 HTML','笔记，不要改写原文。']),'使用 Hermes 读取 HTML 笔记，不要改写原文。')
 assert.equal(joinVoiceSegments(['https://example','.com/v1']),'https://example.com/v1')
 assert.equal(joinVoiceSegments(['2026','年10月15日']),'2026年10月15日')
})
test('another recording continues a draft while user-entered line breaks stay intact',()=>{
 assert.equal(appendVoiceText('我希望','页面更简洁。'),'我希望页面更简洁。')
 assert.equal(appendVoiceText('My draft','continues here.'),'My draft continues here.')
 assert.equal(appendVoiceText('第一行\n第二行\n','新的语音文字'),'第一行\n第二行\n新的语音文字')
 assert.equal(appendVoiceText('用户草稿',''),'用户草稿')
})
