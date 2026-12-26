import { useState } from 'react'
import { Cloud, Github, Plus } from 'lucide-react'
import { projectPages, useProjectPages } from '../hooks/useProjectPages'
import {
  cloudProviderLabel,
  isVaultSource,
  normalizeVaultEndpointInput,
  parseGitHubRepoInput,
  type CloudProvider,
  type GitHubSource,
} from '../lib/githubDirectory'
import './GitHubSettings.css'

export default function GitHubSettings() {
  const {sources, refresh, error} = useProjectPages(false)
  const [editing,setEditing] = useState<GitHubSource | 'new'>()
  const [provider,setProvider] = useState<CloudProvider>('github')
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
  const activeProvider: CloudProvider = current ? (current.provider ?? 'github') : provider

  function disconnect(source: GitHubSource, remove: boolean) {
    if (window.confirm(`${remove ? '从目录移除' : '断开'}「${source.label}」？将清除本机令牌，保留云端文件和本机草稿。`)) {
      void run(() => projectPages.disconnect({id:source.id,remove}))
    }
  }

  return <section className="gh-settings" aria-label="附加云端目录">
    <header><Github size={18}/><strong>附加云端目录</strong>
      {!editing && <button disabled={busy} onClick={()=>{setProvider('github');setEditing('new');setMessage('')}}><Plus size={15}/>添加仓库</button>}
    </header>
    {!editing && sources.length === 0 && <small>可选：额外挂载独立仓库（如 knowledge-base 项目总览）。不添加时，手机仅显示一个主笔记目录。</small>}
    {!editing && sources.map(source => {
      const vault = isVaultSource(source)
      const label = cloudProviderLabel(source)
      const desc = vault
        ? `${source.endpoint?.replace(/^https:\/\//i,'') || source.repo} / ${source.folder || '全库'}`
        : `${source.repo} · ${source.branch} / ${source.folder || '根目录'}`
      return <div key={source.id} className="gh-source">
        <div>
          {vault ? <Cloud size={15}/> : <Github size={15}/>}
          <b>{source.label}</b>
          <span>{label} · {source.connected?'已配置':'未连接'}{source.autoSync?(vault?' · 自动同步':' · 随云端同步'):''}</span>
        </div>
        <small>{desc}{source.headSha ? ` · ${source.headSha.slice(0,7)}` : ''}</small>
        <div className="gh-actions">
          <button className="gh-connect" disabled={busy} onClick={()=>void run(()=>projectPages.connect({id:source.id}))}>{source.connected?'更换令牌':`连接${label}`}</button>
          <button disabled={busy} onClick={()=>{setProvider(source.provider ?? 'github');setEditing(source);setMessage('')}}>编辑配置</button>
          {source.connected && <button disabled={busy} onClick={()=>disconnect(source,false)}>断开</button>}
          <button disabled={busy} onClick={()=>disconnect(source,true)}>移除</button>
        </div>
      </div>
    })}
    {editing && <form onSubmit={event=>{
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const field = (key:string) => String(form.get(key) || '').trim()
      const folder = field('folder').replace(/^\/+|\/+$/g,'')
      const autoSync = form.get('autoSync') === 'on'
      if (activeProvider === 'vault') {
        const endpoint = normalizeVaultEndpointInput(field('endpoint'))
        const label = field('label') || folder.split('/').pop() || '私有云 Vault'
        if (current && (endpoint !== (current.endpoint ?? '') || folder !== current.folder) &&
            !window.confirm('更改地址或路径后需重新连接，原路径的草稿会保留。继续吗？')) return
        void run(()=>projectPages.save({id:current?.id,provider:'vault',endpoint,folder,label,autoSync}))
      } else {
        const repo = parseGitHubRepoInput(field('repo'))
        const branch = field('branch')
        const label = field('label') || repo.split('/').pop() || ''
        if (current && (branch !== current.branch || folder !== current.folder) &&
            !window.confirm('更改分支或路径后需重新连接，原路径的草稿会保留。继续吗？')) return
        void run(()=>projectPages.save({id:current?.id,provider:'github',repo,branch,folder,label,autoSync}))
      }
    }}>
      {!current && <div className="gh-provider-tabs" role="tablist" aria-label="云端后端类型">
        <button type="button" role="tab" aria-selected={activeProvider==='github'} className={activeProvider==='github'?'gh-tab-active':''} onClick={()=>{setProvider('github');setMessage('')}}><Github size={14}/>GitHub 仓库</button>
        <button type="button" role="tab" aria-selected={activeProvider==='vault'} className={activeProvider==='vault'?'gh-tab-active':''} onClick={()=>{setProvider('vault');setMessage('')}}><Cloud size={14}/>自托管 Vault</button>
      </div>}
      {activeProvider === 'vault' ? <>
        <label>服务地址<input name="endpoint" required readOnly={!!current} defaultValue={current?.endpoint} placeholder="https://你的域名/circlenote-vault" autoCapitalize="none" spellCheck={false}/></label>
        <label>目录名称<input name="label" maxLength={80} defaultValue={current?.label} placeholder="默认使用私有云 Vault"/></label>
        <label>子目录<input name="folder" defaultValue={current?.folder} placeholder="留空同步整个 Vault" autoCapitalize="none" spellCheck={false}/></label>
      </> : <>
        <label>仓库<input name="repo" required readOnly={!!current} defaultValue={current?.repo} placeholder="所有者/仓库名 或 仓库链接" autoCapitalize="none" spellCheck={false}/></label>
        <label>目录名称<input name="label" maxLength={80} defaultValue={current?.label} placeholder="默认使用仓库名"/></label>
        <label>分支<input name="branch" required defaultValue={current?.branch ?? 'main'} autoCapitalize="none" spellCheck={false}/></label>
        <label>路径<input name="folder" defaultValue={current?.folder} placeholder="留空索引整个私人仓库" autoCapitalize="none" spellCheck={false}/></label>
      </>}
      <label className="gh-check">
        <input type="checkbox" name="autoSync" defaultChecked={current ? Boolean(current.autoSync) : true}/>
        <span>{activeProvider === 'vault'
          ? '自动同步修改（编辑后静默提交，断网/锁屏恢复网络后自动补传）'
          : '随云端同步自动提交到仓库分支（编辑先保留草稿，随云端同步或刷新目录合并提交）'}</span>
      </label>
      <small>{activeProvider === 'vault'
        ? '连接自有服务器（如阿里云）上的私密 Vault：国内免代理、令牌仅存本机 Keystore，支持多格式、批注同步与历史归档。'
        : '配置 GitHub 仓库作为独立数据源：支持 Markdown、HTML、TXT 新建编辑删除与批注同步，提交时校验远端版本避免覆盖。'}</small>
      <div className="gh-actions"><button disabled={busy} className="gh-connect">保存配置</button><button type="button" disabled={busy} onClick={()=>{setEditing(undefined);setMessage('')}}>取消</button></div>
    </form>}
    {(message || error) && <small role="alert">{message || error}</small>}
    {busy && <small role="status">正在处理云端配置…</small>}
  </section>
}
