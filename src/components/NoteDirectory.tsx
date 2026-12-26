import { sourceFolders, usesSourceFolders } from '../lib/notebookFolders'
import type { ReactNode } from 'react'
import { BrowseDock, BrowseHeader, BrowseTitle } from './BrowseChrome'
import type { useProjectPages } from '../hooks/useProjectPages'
import { formatSyncBadge, type useNotebookSync } from '../hooks/useNotebookSync'
import { cloudProviderLabel, directoryNotes, isVaultSource } from '../lib/githubDirectory'
import NoteDeleteDialog from './NoteDeleteDialog'
import type {DeleteTarget} from './NoteDeleteDialog'
import { GitHubNoteCreateButton, GitHubNoteDeleteDialog } from './GitHubVaultTools'
import type { GitHubDeleteTarget } from './GitHubVaultTools'
import { isOfflineApp } from '../lib/nativeOffline'
import { LocalNoteCreateButton } from './OfflineNotebookTools'
import { connectorBase } from '../services/connectors'
import { useState } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { Link } from 'react-router'
import { ChevronDown, ChevronRight, BookOpen, Cloud, Folder, Github, Search, Settings, Server, Smartphone, X, MoreHorizontal, Trash2 } from 'lucide-react'
import type { Connector, DemoNote } from '../data/demo'
import type { SourceState } from '../services/connectors'

interface DirectoryNode { name: string; path: string; note?: DemoNote; children: DirectoryNode[] }
function buildTree(notes: DemoNote[], grouped: boolean): DirectoryNode[] {
  const roots: DirectoryNode[] = []
  for (const note of notes) {
    let children = roots; let path = ''
    for (const name of grouped ? sourceFolders(note.folders) : note.folders) {
      path += `/${name}`
      let folder = children.find((node) => node.path === path)
      if (!folder) { folder = { name, path, children: [] }; children.push(folder) }
      children = folder.children
    }
    children.push({ name: note.path?.split('/').pop() ?? note.title, path: note.id, note, children: [] })
  }
  return roots
}
function filterTree(nodes: DirectoryNode[], query: string): DirectoryNode[] {
  return nodes.flatMap((node) => {
    if (`${node.name} ${node.path}`.toLowerCase().includes(query)) return [node]
    const children = filterTree(node.children, query)
    return children.length ? [{ ...node, children }] : []
  })
}
function noteCount(node: DirectoryNode): number { return node.note ? 1 : node.children.reduce((total, child) => total + noteCount(child), 0) }
function containsNote(node: DirectoryNode, id?: string): boolean { return !!id && (node.note?.id === id || node.children.some((child) => containsNote(child, id))) }
function TreeItem({ node, selectedId, searching, onSelect, onDelete }: { node: DirectoryNode; selectedId?: string; searching: boolean; onSelect?: () => void; onDelete?:(note:DemoNote)=>void }) {
  const [open, setOpen] = useState(() => containsNote(node, selectedId))
  const note = node.note
  if (note) {
    const ext = note.ext && node.name.toLowerCase().endsWith(note.ext.toLowerCase())
      ? node.name.slice(-note.ext.length) : ''
    const name = node.name.slice(0, node.name.length - ext.length) || node.name
    const href = '/note/' + encodeURIComponent(note.id)
    const current = selectedId === note.id
    return <li><div className="tree-file-row">
      <Link to={href} onClick={onSelect} title={node.name}
        className={current ? 'tree-file tree-file-active' : 'tree-file'} aria-current={current ? 'page' : undefined}>
        <i className="file-sheet" data-format={note.ext?.toLowerCase()} aria-hidden><i/></i>
        <span>
          <span className="tree-filename">{name}{name !== node.name && <span aria-hidden className="sr-only">{ext}</span>}</span>
          <small>{note.updated}{note.ext && <span className="tree-note-type">{note.ext.toLowerCase() === '.markdown' ? 'MD' : note.ext.slice(1).toUpperCase()}</span>}</small>
        </span>
      </Link>
      {onDelete && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button className="icon-button file-actions" aria-label={`笔记操作 ${node.name}`}><MoreHorizontal size={18}/></button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="reader-menu" align="end" sideOffset={4}>
            <DropdownMenu.Item asChild>
              <Link className="reader-menu-item" to={href} onClick={onSelect}><BookOpen size={16}/>打开笔记</Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="reader-menu-item destructive" onSelect={()=>onDelete(note)}>
              <Trash2 size={16}/>删除笔记
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>}
    </div></li>
  }
  const expanded = searching || open
  return <li><button className="tree-folder" onClick={() => setOpen((value) => !value)} aria-expanded={expanded}>{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<Folder size={17} /><span>{node.name}</span><small className="tree-count">{noteCount(node)}</small></button>{expanded && <ul className="tree-children">{node.children.map((child) => <TreeItem key={child.path} node={child} selectedId={selectedId} searching={searching} onSelect={onSelect} onDelete={onDelete} />)}</ul>}</li>
}
export default function NoteDirectory({ navigation, capture, github, primarySync, connectors, notes, sources, selectedId, onSelect, onRefresh, loading, error, onRemove }: {
  navigation: ReactNode; capture: ReactNode
  github?: ReturnType<typeof useProjectPages>; primarySync?: ReturnType<typeof useNotebookSync>; connectors: Connector[]; notes: DemoNote[]; sources: Record<string, SourceState>; selectedId?: string; onSelect?: () => void; onRefresh: () => void; loading: boolean; error?: string; onRemove: (id: string) => boolean
}) {
  const [deleting,setDeleting]=useState<DeleteTarget|null>(null)
  const [deletingGitHub,setDeletingGitHub]=useState<GitHubDeleteTarget|null>(null)
  const [folds,setFolds]=useState<Record<string,boolean>>(()=>{try{const v=JSON.parse(localStorage.getItem('circlenote.source-folds.v1')||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}})
  function toggleSource(id:string){setFolds(previous=>{const next={...previous,[id]:!previous[id]};try{localStorage.setItem('circlenote.source-folds.v1',JSON.stringify(next))}catch{/* The current view still folds. */}return next})}
  const connecting=loading||Object.values(sources).some(s=>s.status==='loading')||Boolean(primarySync?.syncing)
  const syncBadge=primarySync ? formatSyncBadge(primarySync.status, primarySync.syncing) : ''
  const [query, setQuery] = useState('')
  const [removing, setRemoving] = useState<Connector | null>(null)
  const normalized = query.trim().toLowerCase()
  const directories = connectors.filter(c=>sources[c.id]?.status==='ready').map((connector) => {
    const isPrimaryLocal = isOfflineApp && connectorBase(connector) === window.location.origin && connector.path === 'CircleNote'
    const grouped = isPrimaryLocal && usesSourceFolders(primarySync?.status)
    const tree = buildTree(notes.filter((note) => note.connectorId === connector.id), grouped)
    return { connector, isPrimaryLocal, grouped, state: sources[connector.id], tree: `${connector.name} ${connector.path}`.toLowerCase().includes(normalized) ? tree : filterTree(tree, normalized) }
  })
  const projects = (github?.sources??[]).map(source => {
    const tree = buildTree(directoryNotes(source), usesSourceFolders(source))
    const path = [source.repo,source.folder].filter(Boolean).join('/')
    const match = `github ${source.label} ${path}`.toLowerCase().includes(normalized)
    return {source, path, tree: match ? tree : filterTree(tree,normalized)}
  })
  const hasSources = directories.length + projects.length > 0
  const visibleCount = [...projects,...directories].reduce((total, source) => total + source.tree.reduce((count, node) => count + noteCount(node), 0), 0)
  const refreshAll = () => { onRefresh(); void primarySync?.syncNow(true); void github?.syncAndRefresh(true) }
  return <section id="notebook-directory" className="note-directory" aria-label="笔记目录">
    <BrowseHeader refresh={refreshAll} label="刷新文件目录" busy={connecting}/>
    <div className="directory-scroll">
      <BrowseTitle title="笔记">
        {normalized ? `找到 ${visibleCount} 份笔记` : `${visibleCount} 份笔记${syncBadge ? ` · ${syncBadge}` : ` · ${projects.length + directories.length} 个来源`}`}
      </BrowseTitle>
      <label className="directory-search">
        <Search size={18}/>
        <input type="search" placeholder="搜索笔记或文件夹" aria-label="搜索笔记或文件夹" value={query} onChange={event => setQuery(event.target.value)}/>
        {query && <button className="search-clear" onClick={() => setQuery('')} aria-label="清空搜索"><X size={15}/></button>}
      </label>
      {normalized && !visibleCount && !connecting && hasSources && <p className="paper-empty" role="status">没有匹配的笔记，试试其他关键词。</p>}
      {connecting && !hasSources && <div className="paper-empty"><p role="status">正在连接笔记来源…</p></div>}
      {error && <p className="status-message status-failure" role="alert">{error}</p>}
      {primarySync?.error && <p className="status-message status-failure" role="alert">{primarySync.error}</p>}
      {github?.error && <p className="status-message status-failure" role="alert">{github.error}</p>}
      {directories.filter(item=>!normalized || item.tree.length).map(({ connector, state, tree, isPrimaryLocal, grouped }) => {
        const displayName = connector.name==='手机本地笔记' || connector.name==='本地笔记' ? (primarySync?.status?.connected ? '笔记' : '本地笔记') : connector.name
        return <section key={connector.id} className="directory-source"><div className="source-label"><button className="source-toggle" aria-label={`${folds[connector.id]&&!normalized?'展开':'折叠'}来源 ${connector.name}`} aria-expanded={!folds[connector.id]||!!normalized} onClick={()=>toggleSource(connector.id)}>{folds[connector.id]&&!normalized?<ChevronRight size={14}/>:<ChevronDown size={14}/>}{isPrimaryLocal && primarySync?.status?.connected ? <Cloud size={16}/> : isOfflineApp && connectorBase(connector) === window.location.origin ? <Smartphone size={17}/> : <Server size={16}/>}<span title={displayName}>{displayName}</span>{isPrimaryLocal && syncBadge && <small className="tree-count">{syncBadge}</small>}</button>{isOfflineApp&&connectorBase(connector)===window.location.origin&&<LocalNoteCreateButton connector={connector} grouped={grouped} onRefresh={()=>{onRefresh(); void primarySync?.syncNow()}}/>}<DropdownMenu.Root modal={false}><DropdownMenu.Trigger asChild><button className="icon-button source-menu-trigger" aria-label={`${connector.name} 来源操作`}><MoreHorizontal size={16}/></button></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className="reader-menu" sideOffset={4} align="end"><DropdownMenu.Item asChild><Link className="reader-menu-item" to={`/settings/connectors/${encodeURIComponent(connector.id)}/edit`}><Settings size={15}/>编辑来源</Link></DropdownMenu.Item><DropdownMenu.Item className="reader-menu-item" onSelect={()=>setRemoving(connector)}><Trash2 size={15}/>移除来源</DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root></div>{(!folds[connector.id]||!!normalized)&&<>{(!isOfflineApp||connectorBase(connector)!==window.location.origin)&&<p className="source-path directory-source-path" title={connector.path}>{connector.path}</p>}{state?.status === 'error' ? <p className="directory-source-error" role="alert">{state.message}<Link to={`/settings/connectors/${encodeURIComponent(connector.id)}/edit`}>检查配置</Link></p> : state?.status === 'loading' ? <p className="source-path" role="status">正在读取目录…</p> : tree.length ? <ul className="tree-root">{tree.map((node) => <TreeItem key={node.path} node={node} selectedId={selectedId} searching={!!normalized} onSelect={onSelect} onDelete={isOfflineApp&&connectorBase(connector)===window.location.origin?note=>setDeleting({note,connector}):undefined} />)}</ul> : <p className="source-path">{normalized ? '没有匹配的笔记。' : '目录中没有 Markdown、HTML 或文本笔记。'}</p>}</>}</section>
      })}
      {projects.map(({source,path,tree}) => {
        const key = 'github:' + source.id
        const expanded = !folds[key] || !!normalized
        const vault = isVaultSource(source)
        if (normalized && !tree.length) return null
        return <section key={key} className="directory-source">
          <div className="source-label">
            <button className="source-toggle" aria-label={`${expanded?'折叠':'展开'}来源 ${source.label}`} aria-expanded={expanded} onClick={()=>toggleSource(key)}>
              {expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
              {vault ? <Cloud size={14}/> : <Github size={14}/>}<span title={source.label}>{source.label}</span>
              <small className="tree-count">{tree.reduce((n,item)=>n+noteCount(item),0)}</small>
            </button>
            {source.connected && <GitHubNoteCreateButton source={source} onRefresh={()=>github?.refresh(false)}/>}
          </div>
          {expanded && <>
            <p className="source-path directory-source-path" title={path}>{path}{source.headSha ? ` · ${source.headSha.slice(0,7)}` : ''}</p>
            {source.error && <p className="directory-source-error" role="alert">{source.error}</p>}
            {tree.length ? <ul className="tree-root">{tree.map(node =>
              <TreeItem key={node.path} node={node} searching={!!normalized} selectedId={selectedId} onSelect={onSelect}
                onDelete={source.connected ? note => {
                  const entry = source.files.find(f => f.name === note.path)
                  setDeletingGitHub({note, source, sha: entry?.sha})
                } : undefined}/>
            )}</ul> : <p className="source-path">{source.connected ? '目录中没有 Markdown、HTML 或文本笔记。' : `请在设置中连接${cloudProviderLabel(source)}。`}</p>}
          </>}
        </section>
      })}
      {!connecting && !hasSources && <div className="paper-empty"><Folder size={30} /><h2>没有已连接的来源</h2><p>可在设置中连接或检查笔记来源。</p><Link className="paper-button" to="/settings/connectors">管理来源</Link></div>}
    </div>
    <AlertDialog.Root open={!!removing} onOpenChange={open=>{if(!open) setRemoving(null)}}><AlertDialog.Portal><AlertDialog.Overlay className="editor-dialog-overlay"/><AlertDialog.Content className="editor-dialog"><AlertDialog.Title>移除“{removing?.name}”？</AlertDialog.Title><AlertDialog.Description>仅移除当前浏览器中的来源配置，目录和文件不会删除。之后可以重新添加。</AlertDialog.Description><div className="form-actions"><AlertDialog.Cancel className="paper-button">保留来源</AlertDialog.Cancel><button className="paper-button primary" onClick={()=>{if(removing&&onRemove(removing.id)) setRemoving(null)}}>移除来源</button></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
    <NoteDeleteDialog target={deleting} selectedId={selectedId} onClose={()=>setDeleting(null)} onRefresh={()=>{onRefresh(); void primarySync?.syncNow()}}/>
    <GitHubNoteDeleteDialog target={deletingGitHub} selectedId={selectedId} onClose={()=>setDeletingGitHub(null)} onRefresh={()=>github?.refresh(false)}/>
    <BrowseDock navigation={navigation} capture={capture}/>
  </section>
}
