import json,os,sys,tempfile,threading,unittest
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(root/'vendor/hermes-agent'),str(root/'android/app/src/main/python')]

class RuntimeCoreTest(unittest.TestCase):
 def test_real_hermes_calls_note_tool_then_completes(self):
  captured=[];user_agents=[];revision_mode=[False];related_mode=[False];exercise_tool=[None]
  class Handler(BaseHTTPRequestHandler):
   def log_message(self,*args):pass
   def do_POST(self):
    body=json.loads(self.rfile.read(int(self.headers['Content-Length'])));captured.append(body);user_agents.append(self.headers.get('User-Agent',''))
    tool=any(m.get('role')=='tool' for m in body['messages'])
    delta={'content':'验收通过：已查到当前笔记。'} if tool else {'tool_calls':[{'index':0,'id':'call_note','type':'function','function':{'name':'circlenote_search_note','arguments':'{"query":"验收"}'}}]}
    if not tool and revision_mode[0]:delta={'tool_calls':[{'index':0,'id':'call_edit','type':'function','function':{'name':'circlenote_apply_revision','arguments':json.dumps({'changes':[{'old_text':'旧标题','new_text':'新标题'}]})}}]}
    if not tool and related_mode[0]:delta={'tool_calls':[{'index':0,'id':'call_related','type':'function','function':{'name':'circlenote_read_related','arguments':'{}'}}]}
    if not tool and exercise_tool[0]:
     name,args=exercise_tool[0];delta={'tool_calls':[{'index':0,'id':'call_mobile','type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}
    reason='stop' if tool else 'tool_calls'
    if body.get('stream'):
     self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
     for value in [{'id':'qa','object':'chat.completion.chunk','model':'test-model','choices':[{'index':0,'delta':delta,'finish_reason':None}]},{'id':'qa','object':'chat.completion.chunk','model':'test-model','choices':[{'index':0,'delta':{},'finish_reason':reason}]}]:
      self.wfile.write(('data: '+json.dumps(value,ensure_ascii=False)+'\n\n').encode());self.wfile.flush()
     self.wfile.write(b'data: [DONE]\n\n')
    else:
     msg={'role':'assistant',**delta}
     if not tool:
      msg['tool_calls'][0].pop('index',None)
     value={'id':'qa','object':'chat.completion','model':'test-model','choices':[{'index':0,'message':msg,'finish_reason':reason}], 'usage':{'prompt_tokens':20,'completion_tokens':15,'total_tokens':35}}
     data=json.dumps(value,ensure_ascii=False).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
  server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
  class Sink:
   def __init__(self):self.deltas=[];self.tools=0
   def onDelta(self,text):self.deltas.append(text)
   def onTool(self):self.tools+=1
   def isCancelled(self):return False
   def createNote(self,path,content):
    target=Path(home)/'public-notes'/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_text(content);return json.dumps({'saved':True,'path':path,'projectId':'CircleNote'})
  try:
   with tempfile.TemporaryDirectory(prefix='cn-hermes-') as home:
    os.environ['HERMES_HOME']=home
    import circlenote_hermes as mobile
    meta=json.loads(mobile.initialize(home));self.assertTrue(meta['ready'])
    sink=Sink();result=json.loads(mobile.run(json.dumps({'model':'test-model','base':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'isolated-test-key'}),json.dumps({'provider':'hermes','content':'这是当前笔记的验收内容。','note':{'title':'公开测试笔记'},'messages':[{'role':'user','content':'查找验收文字'}],'contexts':[]}),sink))
    self.assertTrue(all(agent.startswith('HermesAgent/0.20.5 CircleNote/') for agent in user_agents));self.assertEqual(result['state'],'completed');self.assertIn('验收通过',result['text'])
    self.assertGreaterEqual(len(captured),2);self.assertGreaterEqual(sink.tools,1)
    enabled={t['function']['name'] for t in captured[0]['tools']};self.assertEqual(enabled,set(meta['tools']))
    self.assertTrue(any(m.get('role')=='tool' and '验收内容' in str(m.get('content')) for m in captured[-1]['messages']))
    self.assertNotIn('terminal',enabled);self.assertIsNone(mobile._agent)
    second=Sink();result2=json.loads(mobile.run(json.dumps({'model':'test-model','base':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'isolated-test-key'}),json.dumps({'provider':'hermes','content':'第二次验收使用另一篇笔记。','note':{'title':'第二篇公开笔记'},'messages':[{'role':'user','content':'查找验收'}],'contexts':[]}),second))
    self.assertEqual(result2['state'],'completed')
    tool_results=[m.get('content','') for m in captured[-1]['messages'] if m.get('role')=='tool']
    self.assertTrue(any('第二次验收' in str(v) for v in tool_results));self.assertFalse(any('这是当前笔记的验收内容' in str(v) for v in tool_results))
    revision_mode[0]=True
    revised=json.loads(mobile.run(json.dumps({'model':'test-model','base':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'isolated-test-key'}),json.dumps({'provider':'hermes','content':'# 旧标题\n保留内容','note':{},'messages':[{'role':'user','content':'请按批注修改标题'}],'revisionSource':{'content':'# 旧标题\n保留内容','format':'.md'}}),Sink()))
    self.assertEqual(revised['revision'],{'content':'# 新标题\n保留内容','format':'.md'})
    self.assertTrue(any(m.get('role')=='tool' and 'staged' in str(m.get('content')) for m in captured[-1]['messages']))
    revision_mode[0]=False;related_mode[0]=True
    related=json.loads(mobile.run(json.dumps({'model':'test-model','base':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'isolated-test-key'}),json.dumps({'provider':'hermes','content':'当前笔记','note':{},'messages':[{'role':'user','content':'比较关联笔记'}],'contexts':[{'id':'linked','title':'公开关联笔记','path':'linked.md','format':'.md','content':'PUBLIC-LINK-016 最新正文'}]}),Sink()))
    self.assertEqual(related['state'],'completed');self.assertTrue(any(m.get('role')=='tool' and 'PUBLIC-LINK-016' in str(m.get('content')) for m in captured[-1]['messages']))
    related_mode[0]=False
    for name,args in [('skills_list',{}),('skill_view',{'name':'note-writing'}),('skill_manage',{'action':'create','name':'public-fixture-skill','content':'---\nname: public-fixture-skill\ndescription: Public fixture only.\n---\nUse the mobile note tool to save user-requested notes.'}),('circlenote_create_note',{'path':'公开验收.md','content':'# 实际创建的公开文件'})]:
     exercise_tool[0]=(name,args)
     out=json.loads(mobile.run(json.dumps({'model':'test-model','base':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'isolated-test-key'}),json.dumps({'provider':'hermes','content':'公开测试正文','note':{},'messages':[{'role':'user','content':'Use the requested tool for a public fixture.'}]}),Sink()))
     self.assertEqual('completed',out['state'])
     tool_text=' '.join(str(msg.get('content','')) for msg in captured[-1]['messages'] if msg.get('role')=='tool')
     self.assertNotIn('"error":',tool_text,(name,tool_text))
     if name=='skill_view':self.assertIn('circlenote_create_note',tool_text)
    self.assertEqual('# 实际创建的公开文件',(Path(home)/'public-notes/公开验收.md').read_text())
    self.assertTrue((Path(home)/'skills/public-fixture-skill/SKILL.md').is_file())
    exercise_tool[0]=None
    before=len(captured)
    class CancelledSink(Sink):
     def isCancelled(self):return True
    stopped=json.loads(mobile.run(json.dumps({'model':'test-model','base':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'isolated-test-key'}),json.dumps({'provider':'hermes','content':'公开取消验收','note':{},'messages':[{'role':'user','content':'取消'}],'contexts':[]}),CancelledSink()))
    self.assertEqual(stopped['state'],'cancelled');self.assertEqual(len(captured),before);self.assertIsNone(mobile._agent)
    print(json.dumps({'realHermesCore':True,'modelRequests':len(captured),'toolCalls':sink.tools+second.tools+2,'linkedNoteToolReceivedBody':True,'streamDeltas':len(sink.deltas)+len(second.deltas),'contextSwitchIsolated':True,'earlyCancelSendsNothing':True,'noPrivateData':True},ensure_ascii=False))
  finally:server.shutdown();server.server_close()

if __name__=='__main__':unittest.main()
