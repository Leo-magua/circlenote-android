import importlib.util,json,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('mobile_revision',Path(__file__).resolve().parents[1]/'android/app/src/main/python/circlenote_hermes.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class RevisionToolTest(unittest.TestCase):
 def setUp(self):
  m._revision=None;m._cancelled.clear();m._context={'revisionSource':{'content':'<html><body><p>旧标题</p><p>保留正文</p></body></html>','format':'.html'}}
 def test_changes_html_without_losing_style_or_other_content(self):
  result=m._apply_revision({'changes':[{'old_text':'旧标题','new_text':'新标题'}]})
  self.assertEqual(result['status'],'staged');self.assertIn('<p>新标题</p><p>保留正文</p>',m._revision['content'])
 def test_ambiguous_or_missing_match_applies_nothing(self):
  before=m._context['revisionSource']['content']
  for old in ('不存在','<p>'):
   result=m._apply_revision({'changes':[{'old_text':'旧标题','new_text':'不应留下'},{'old_text':old,'new_text':'错误'}]})
   self.assertIn('error',result);self.assertIsNone(m._revision);self.assertEqual(before,m._context['revisionSource']['content'])
 def test_preserves_markdown_and_allows_sequential_calls(self):
  m._context['revisionSource']={'content':'# 旧标题\n正文','format':'.md'}
  m._apply_revision({'changes':[{'old_text':'旧标题','new_text':'新标题'}]})
  m._apply_revision({'changes':[{'old_text':'正文','new_text':'新正文'}]})
  self.assertEqual({'content':'# 新标题\n新正文','format':'.md'},m._revision)
 def test_no_current_source_and_cancellation_cannot_edit(self):
  m._context={};self.assertIn('error',m._apply_revision({'changes':[]}));self.assertIsNone(m._revision)
  self.setUp();m._cancelled.set();self.assertIn('error',m._apply_revision({'changes':[{'old_text':'旧标题','new_text':'新'}]}));self.assertIsNone(m._revision)
if __name__=='__main__':unittest.main()
