import { useState } from 'react'
import { Github, Plus } from 'lucide-react'
import { projectPages, useProjectPages } from '../hooks/useProjectPages'
import { parseGitHubRepoInput, type GitHubSource } from '../lib/githubDirectory'
import './GitHubSettings.css'

export default function GitHubSettings() {
  const {sources, refresh, error} = useProjectPages(false)
  const [editing,setEditing] = useState<GitHubSource | 'new'>()
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await task()
      setEditing(undefined)
      await refresh(false)
    } catch (e) { setMessage(e instanceof Error ? e.message : '配置失败，请重试。') }
    finally { setBusy(false) }
  }
  const current = editing === 'new' ? undefined : editing
  function disconnect(source: GitHubSource, remove: boolean) {
    if (window.confirm(`${remove ? '从目录移除' : '断开'}「${source.label}」？将清除本机令牌，保留云端文件和本机草稿。`)) {
      void run(() => projectPages.disconnect({id:source.id,remove}))
    }
  }
  return <section className="gh-settings" aria-label="GitHub 目录">
    <header><Github size={18}/><strong>GitHub 目录</strong>
      {!editing && <button disabled={busy} onClick={()=>{setEditing('new');setMessage('')}}><Plus size={15}/>添加仓库</button>}
    </header>
    {!editing && sources.map(source => <div key={source.id} className="gh-source">
      <div><b>{source.label}</b><span>{source.connected?'已配置':'未连接'}</span></div>
      <small>{source.repo} · {source.branch} / {source.folder || '根目录'}{source.headSha ? ` · ${source.headSha.slice(0,7)}` : ''}</small>
      <div className="gh-actions">
        <button className="gh-connect" disabled={busy} onClick={()=>void run(()=>projectPages.connect({id:source.id}))}>{source.connected?'更换令牌':'连接 GitHub'}</button>
        <button disabled={busy} onClick={()=>{setEditing(source);setMessage('')}}>编辑目录</button>
        {source.connected && <button disabled={busy} onClick={()=>disconnect(source,false)}>断开</button>}
        <button disabled={busy} onClick={()=>disconnect(source,true)}>移除</button>
      </div>
    </div>)}
    {editing && <form onSubmit={event=>{
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const field = (key:string) => String(form.get(key) || '').trim()
      const repo = parseGitHubRepoInput(field('repo'))
      const branch = field('branch')
      const folder = field('folder').replace(/^\/+|\/+$/g,'')
      const label = field('label') || repo.split('/').pop() || ''
      if (current && (branch !== current.branch || folder !== current.folder) &&
          !window.confirm('更改分支或路径后需重新连接，原路径的草稿会保留。继续吗？')) return
      void run(()=>projectPages.save({id:current?.id,repo,branch,folder,label}))
    }}>
      <label>仓库<input name="repo" required readOnly={!!current} defaultValue={current?.repo} placeholder="所有者/仓库名 或 仓库链接" autoCapitalize="none" spellCheck={false}/></label>
      <label>目录名称<input name="label" maxLength={80} defaultValue={current?.label} placeholder="默认使用仓库名"/></label>
      <label>分支<input name="branch" required defaultValue={current?.branch ?? 'main'} autoCapitalize="none" spellCheck={false}/></label>
      <label>路径<input name="folder" defaultValue={current?.folder} placeholder="留空索引整个私人仓库" autoCapitalize="none" spellCheck={false}/></label>
      <small>推荐配置私人 GitHub 仓库作为云端核心索引：支持 Markdown、HTML 与文本的新建、编辑、删除与增量同步，圈选批注同步至 .circlenote/annotations/，锁屏或离线也不影响电脑端读写。</small>
      <div className="gh-actions"><button disabled={busy} className="gh-connect">保存目录</button><button type="button" disabled={busy} onClick={()=>{setEditing(undefined);setMessage('')}}>取消</button></div>
    </form>}
    {(message || error) && <small role="alert">{message || error}</small>}
    {busy && <small role="status">正在处理 GitHub 配置…</small>}
  </section>
}
