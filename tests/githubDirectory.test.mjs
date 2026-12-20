import test from 'node:test'
import assert from 'node:assert/strict'
import {
  directoryNotes,
  githubNoteExt,
  initialGitHubNoteContent,
  normalizeGitHubNotePath,
  parseGitHubRepoInput,
} from '../src/lib/githubDirectory.ts'

test('GitHub notes preserve source, relative path and multi-format extensions', () => {
  const source = {id:'a', repo:'owner/vault', branch:'main', folder:'', label:'Vault', connected:true, files:[
    {name:'index.html', cached:true, draft:false},
    {name:'notes/2026/daily.md', cached:true, draft:true},
    {name:'journal/entry.markdown', cached:false, draft:false},
    {name:'scratch.txt', cached:true, draft:false},
  ]}
  const [root, nested, mdLong, txt] = directoryNotes(source)
  assert.deepEqual(root.folders,[])
  assert.equal(root.ext, '.html')
  assert.equal(root.title, 'index')
  assert.deepEqual(nested.folders,['notes','2026'])
  assert.equal(nested.path,'notes/2026/daily.md')
  assert.equal(nested.title, 'daily')
  assert.equal(nested.ext, '.md')
  assert.equal(mdLong.ext, '.markdown')
  assert.equal(mdLong.title, 'entry')
  assert.equal(txt.ext, '.txt')
  assert.equal(txt.title, 'scratch')
  assert.notEqual(root.id,nested.id)
  assert.notEqual(root.id,directoryNotes({...source,id:'b'})[0].id)
  assert.equal(nested.updated,'有草稿')
  assert.equal(root.original,'')
  assert.equal(directoryNotes({...source,connected:false})[0].updated,'离线可读')
  assert.equal(directoryNotes({...source,connected:false})[2].updated,'尚未缓存')
})

test('GitHub repo URL and new note path helpers normalize user input cleanly', () => {
  assert.equal(parseGitHubRepoInput('Leo-magua/my-vault'), 'Leo-magua/my-vault')
  assert.equal(parseGitHubRepoInput('https://github.com/Leo-magua/my-vault.git'), 'Leo-magua/my-vault')
  assert.equal(parseGitHubRepoInput('https://github.com/Leo-magua/my-vault/tree/main/notes'), 'Leo-magua/my-vault')
  assert.equal(parseGitHubRepoInput('git@github.com:Leo-magua/my-vault.git'), 'Leo-magua/my-vault')

  assert.equal(normalizeGitHubNotePath('daily/想法'), 'daily/想法.md')
  assert.equal(normalizeGitHubNotePath('/notes/page.html/'), 'notes/page.html')
  assert.equal(normalizeGitHubNotePath('log.txt'), 'log.txt')
  assert.equal(githubNoteExt('a/b/NOTE.MD'), '.md')
  assert.match(initialGitHubNoteContent('daily/灵感.md'), /^# 灵感\n/)
  assert.match(initialGitHubNoteContent('page.html'), /data-circlenote-page="1"/)
  assert.equal(initialGitHubNoteContent('memo.txt'), 'memo\n\n')
})

test('Self-hosted Vault sources display provider label alongside GitHub sources', () => {
  const vault = {
    id: 'v1',
    provider: 'vault',
    endpoint: 'https://vault.example.test/circlenote-vault',
    repo: 'vault.example.test/circlenote-vault',
    branch: '',
    folder: '',
    label: '阿里云私有库',
    autoSync: true,
    connected: true,
    files: [{ name: 'daily/note.md', cached: true, draft: false }],
  }
  const [item] = directoryNotes(vault)
  assert.equal(item.updated, '私有云')
  assert.equal(item.ext, '.md')
  assert.equal(item.title, 'note')
})
