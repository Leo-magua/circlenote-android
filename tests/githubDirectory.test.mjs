import test from 'node:test'
import assert from 'node:assert/strict'
import { directoryNotes } from '../src/lib/githubDirectory.ts'

test('GitHub notes preserve source and relative path, with no document or token in the tree', () => {
  const source = {id:'a', connected:true, files:[
    {name:'index.html', cached:true, draft:false},
    {name:'notes/2026/index.html', cached:true, draft:true},
  ]}
  const [root,nested] = directoryNotes(source)
  assert.deepEqual(root.folders,[])
  assert.deepEqual(nested.folders,['notes','2026'])
  assert.equal(nested.path,'notes/2026/index.html')
  assert.notEqual(root.id,nested.id)
  assert.notEqual(root.id,directoryNotes({...source,id:'b'})[0].id)
  assert.equal(nested.updated,'有草稿')
  assert.equal(root.original,'')
  assert.equal(directoryNotes({...source,connected:false})[0].updated,'离线可读')
})
