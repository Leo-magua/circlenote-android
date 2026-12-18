import importlib.util, json, tempfile, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('mobile_create',Path(__file__).resolve().parents[1]/'android/app/src/main/python/circlenote_hermes.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class CreateNoteTest(unittest.TestCase):
 def setUp(self):
  m._cancelled.clear();m._created_notes=[]
  class Sink:
   def __init__(self):self.calls=[]
   def isCancelled(self):return False
   def createNote(self,path,content):self.calls.append((path,content));return json.dumps({'saved':True,'path':path,'projectId':'CircleNote'})
  m._sink=Sink()
 def test_returns_actual_native_save_result(self):
  r=m._create_note({'path':'图解.html','content':'<h1>图解</h1>'});self.assertTrue(r['saved']);self.assertEqual(1,len(m._sink.calls))
 def test_bad_paths_empty_content_and_cancellation_never_reach_native_write(self):
  for path in ['../a.md','/a.md','folder/../a.md','.hidden.md','a.exe','x\\a.md']:
   self.assertIn('error',m._create_note({'path':path,'content':'x'}))
  self.assertIn('error',m._create_note({'path':'a.md','content':''}));m._cancelled.set();self.assertIn('error',m._create_note({'path':'a.md','content':'x'}));self.assertEqual([],m._sink.calls)
if __name__=='__main__':unittest.main()
