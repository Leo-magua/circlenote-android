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
 def test_build_prompt_deduplicates_source_and_keeps_annotations(self):
  raw='# 唯一标记标题\n正文内容'
  content=raw+'\n\n<当前笔记批注JSON>\n[{"quote":"唯一标记标题","text":"改短一点"}]\n</当前笔记批注JSON>\n'
  prompt=m._build_prompt({'note':{'title':'测试','path':'test.md','format':'.md'},'content':content,'revisionSource':{'content':raw,'format':'.md'},'quote':'唯一标记标题','messages':[{'role':'user','content':'按批注修改'}],'contexts':[]})
  self.assertEqual(1,prompt.count('唯一标记标题\n正文内容'))
  self.assertIn('改短一点',prompt)
  self.assertIn('按批注修改',prompt)
 def test_large_html_circled_quote_extracts_verbatim_source_window(self):
  filler='<p>无关背景内容填充段落。</p>\n'*1200
  target='<section><p>需要修改的<strong>核心指标</strong>在这里</p></section>'
  full='<html><body>\n'+filler+target+'\n'+filler+'</body></html>'
  prompt=m._build_prompt({'note':{'title':'项目页','path':'proj.html','format':'.html'},'content':full,'revisionSource':{'content':full,'format':'.html'},'quote':'需要修改的 核心指标 在这里','messages':[{'role':'user','content':'把核心指标改成关键指标'}],'contexts':[{'title':'关联A','path':'a.md','content':'甲'*6000}]})
  self.assertIn(target,prompt)
  self.assertLess(len(prompt),14000)
  self.assertNotIn('甲'*500,prompt)
  self.assertIn('circlenote_read_related',prompt)
 def test_read_note_avoids_duplicating_identical_content_and_source(self):
  raw='<h1>标题</h1><p>正文</p>'
  m._context={'note':{'title':'页'},'content':raw+'\n\n<当前笔记批注JSON>\n[{"quote":"标题","text":"改"}]\n</当前笔记批注JSON>\n','revisionSource':{'content':raw,'format':'.html'}}
  res=m._read_note({})
  self.assertEqual(raw,res['source']['content'])
  self.assertNotIn('content',res)
  self.assertIn('标题',res['annotations'])
 def test_large_html_partial_revision_and_search_within_1mb(self):
  filler='<p>'+'x'*350+'</p>\n'*950
  tail='<section><p>尾部待更新项目进展</p></section>'
  large='<html><body>'+filler+tail+'</body></html>'
  m._context={'content':large[:80000],'revisionSource':{'content':large,'format':'.html'}}
  found=m._search({'query':'尾部待更新项目进展'})
  self.assertEqual(1,len(found['matches']))
  res=m._apply_revision({'changes':[{'old_text':'尾部待更新项目进展','new_text':'尾部已更新项目进展'}]})
  self.assertEqual('staged',res['status'])
  self.assertIn('尾部已更新项目进展',m._revision['content'])
  m._revision=None
  m._context={'revisionSource':{'content':'<html>'+'a'*1000000+'</html>','format':'.html'}}
  oversized=m._apply_revision({'changes':[{'old_text':'<html>','new_text':'<!doctype html><html>'}]})
  self.assertIn('error',oversized)
  self.assertIsNone(m._revision)
if __name__=='__main__':unittest.main()
