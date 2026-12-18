import type { ReactNode } from 'react'
import { useUpdateStatus } from '../hooks/useUiUpdates'
import type { useProjectPages } from '../hooks/useProjectPages'
import { directoryNotes } from '../lib/githubDirectory'
import NoteDeleteDialog from './NoteDeleteDialog'
import type {DeleteTarget} from './NoteDeleteDialog'
import { isOfflineApp } from '../lib/nativeOffline'
import { LocalNoteCreateButton } from './OfflineNotebookTools'
import { connectorBase } from '../services/connectors'
import { useState } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { Link } from 'react-router'
import { ChevronDown, ChevronRight, FileText, Folder, Github, Search, Settings, Server, X, RefreshCw, MoreHorizontal, Trash2 } from 'lucide-react'
import type { Connector, DemoNote } from '../data/demo'
import type { SourceState } from '../services/connectors'

interface DirectoryNode { name: string; path: string; note?: DemoNote; children: DirectoryNode[] }
function buildTree(notes: DemoNote[]): DirectoryNode[] {
  const roots: DirectoryNode[] = []
  for (const note of notes) {
    let children = roots; let path = ''
    for (const name of note.folders) {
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
    const contents = <><FileText size={16}/><span><span className="tree-filename">{node.name}</span>
      <small>{note.updated}<span className="tree-note-type">{note.ext?.slice(1).toUpperCase()}</span></small></span></>
    return <li><div className="tree-file-row">
      <Link to={`/note/${encodeURIComponent(note.id)}`} onClick={onSelect} className={`tree-file ${selectedId === note.id ? 'tree-file-active' : ''}`} aria-current={selectedId === note.id ? 'page' : undefined}>{contents}</Link>
      {onDelete && <button className="icon-button tree-delete" aria-label={`删除笔记 ${node.name}`} title="删除笔记" onClick={()=>onDelete(note)}><Trash2 size={15}/></button>}
    </div></li>
  }
  const expanded = searching || open
  return <li><button className="tree-folder" onClick={() => setOpen((value) => !value)} aria-expanded={expanded}>{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<Folder size={17} /><span>{node.name}</span><small className="tree-count">{noteCount(node)}</small></button>{expanded && <ul className="tree-children">{node.children.map((child) => <TreeItem key={child.path} node={child} selectedId={selectedId} searching={searching} onSelect={onSelect} onDelete={onDelete} />)}</ul>}</li>
}
export default function NoteDirectory({ navigation, capture, github, connectors, notes, sources, selectedId, onSelect, onRefresh, loading, error, onRemove }: {
  navigation: ReactNode; capture: ReactNode
  github?: ReturnType<typeof useProjectPages>; connectors: Connector[]; notes: DemoNote[]; sources: Record<string, SourceState>; selectedId?: string; onSelect?: () => void; onRefresh: () => void; loading: boolean; error?: string; onRemove: (id: string) => boolean
}) {
  const {status: update} = useUpdateStatus()
  const [deleting,setDeleting]=useState<DeleteTarget|null>(null)
  const [folds,setFolds]=useState<Record<string,boolean>>(()=>{try{const v=JSON.parse(localStorage.getItem('circlenote.source-folds.v1')||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}})
  function toggleSource(id:string){setFolds(previous=>{const next={...previous,[id]:!previous[id]};try{localStorage.setItem('circlenote.source-folds.v1',JSON.stringify(next))}catch{/* The current view still folds. */}return next})}
  const connecting=loading||Object.values(sources).some(s=>s.status==='loading')
  const [query, setQuery] = useState('')
  const [searchOpen,setSearchOpen] = useState(false)
  const [removing, setRemoving] = useState<Connector | null>(null)
  const normalized = query.trim().toLowerCase()
  const directories = connectors.filter(c=>sources[c.id]?.status==='ready').map((connector) => {
    const tree = buildTree(notes.filter((note) => note.connectorId === connector.id))
    return { connector, state: sources[connector.id], tree: `${connector.name} ${connector.path}`.toLowerCase().includes(normalized) ? tree : filterTree(tree, normalized) }
  })
  const projects = (github?.sources??[]).map(source => {
    const tree = buildTree(directoryNotes(source))
    const path = [source.repo,source.folder].filter(Boolean).join('/')
    const match = `github ${source.label} ${path}`.toLowerCase().includes(normalized)
    return {source, path, tree: match ? tree : filterTree(tree,normalized)}
  })
  const hasSources = directories.length + projects.length > 0
  const visibleCount = [...projects,...directories].reduce((total, source) => total + source.tree.reduce((count, node) => count + noteCount(node), 0), 0)
  return <section id="notebook-directory" className="note-directory" aria-label="笔记目录">
    <header className="directory-head">{navigation}<div className="directory-title"><h1>笔记</h1><span aria-label={`${visibleCount} 份笔记`}>{visibleCount}</span></div><div className="header-actions"><button className="icon-button" aria-label="搜索文件目录" aria-expanded={searchOpen} onClick={()=>{setSearchOpen(value=>!value);setQuery('')}}><Search size={17}/></button><button className="icon-button" onClick={()=>{onRefresh(); void github?.refresh()}} aria-label="刷新文件目录"><RefreshCw size={17} /></button>{capture}</div></header>
    {searchOpen&&<label className="directory-search"><Search size={17} /><input autoFocus type="search" placeholder="搜索笔记或文件夹" aria-label="搜索笔记或文件夹" value={query} onChange={(event) => setQuery(event.target.value)} />{query && <button className="search-clear" onClick={() => setQuery('')} aria-label="清空搜索"><X size={14} /></button>}</label>}
    {normalized&&<p className="directory-section-label">搜索结果</p>}
    <div className="directory-scroll">
      {connecting && !hasSources && <div className="paper-empty"><p role="status">正在连接笔记来源…</p></div>}
      {error && <p className="status-message status-failure" role="alert">{error}</p>}
      {github?.error && <p className="status-message status-failure" role="alert">{github.error}</p>}
      {projects.map(({source,path,tree}) => {
        const key = 'github:' + source.id
        const expanded = !folds[key] || !!normalized
        if (normalized && !tree.length) return null
        return <section key={key} className="directory-source">
          <div className="source-label">
            <button className="source-toggle" aria-label={`${expanded?'折叠':'展开'}来源 ${source.label}`} aria-expanded={expanded} onClick={()=>toggleSource(key)}>
              {expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
              <Github size={14}/><span title={source.label}>{source.label}</span>
              <small className="tree-count">{tree.reduce((n,item)=>n+noteCount(item),0)}</small>
            </button>
          </div>
          {expanded && <>
            <p className="source-path directory-source-path" title={path}>{path}</p>
            {source.error && <p className="directory-source-error" role="alert">{source.error}</p>}
            {tree.length ? <ul className="tree-root">{tree.map(node =>
              <TreeItem key={node.path} node={node} searching={!!normalized} selectedId={selectedId} onSelect={onSelect}/>
            )}</ul> : <p className="source-path">{source.connected ? '目录中没有 HTML 文件。' : '请在设置中连接 GitHub。'}</p>}
          </>}
        </section>
      })}
      {directories.map(({ connector, state, tree }) => <section key={connector.id} className="directory-source"><div className="source-label"><button className="source-toggle" aria-label={`${folds[connector.id]&&!normalized?'展开':'折叠'}来源 ${connector.name}`} aria-expanded={!folds[connector.id]||!!normalized} onClick={()=>toggleSource(connector.id)}>{folds[connector.id]&&!normalized?<ChevronRight size={14}/>:<ChevronDown size={14}/>}<Server size={14} /><span title={connector.name}>{connector.name==='手机本地笔记'?'本地笔记':connector.name}</span></button>{isOfflineApp&&connectorBase(connector)===window.location.origin&&<LocalNoteCreateButton connector={connector} onRefresh={onRefresh}/>}<DropdownMenu.Root modal={false}><DropdownMenu.Trigger asChild><button className="icon-button source-menu-trigger" aria-label={`${connector.name} 来源操作`}><MoreHorizontal size={16}/></button></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className="reader-menu" sideOffset={4} align="end"><DropdownMenu.Item asChild><Link className="reader-menu-item" to={`/settings/connectors/${encodeURIComponent(connector.id)}/edit`}><Settings size={15}/>编辑来源</Link></DropdownMenu.Item><DropdownMenu.Item className="reader-menu-item" onSelect={()=>setRemoving(connector)}><Trash2 size={15}/>移除来源</DropdownMenu.Item></DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root></div>{(!folds[connector.id]||!!normalized)&&<>{(!isOfflineApp||connectorBase(connector)!==window.location.origin)&&<p className="source-path directory-source-path" title={connector.path}>{connector.path}</p>}{state?.status === 'error' ? <p className="directory-source-error" role="alert">{state.message}<Link to={`/settings/connectors/${encodeURIComponent(connector.id)}/edit`}>检查配置</Link></p> : state?.status === 'loading' ? <p className="source-path" role="status">正在读取目录…</p> : tree.length ? <ul className="tree-root">{tree.map((node) => <TreeItem key={node.path} node={node} selectedId={selectedId} searching={!!normalized} onSelect={onSelect} onDelete={isOfflineApp&&connectorBase(connector)===window.location.origin?note=>setDeleting({note,connector}):undefined} />)}</ul> : <p className="source-path">{normalized ? '没有匹配的笔记。' : '目录中没有 Markdown、HTML 或文本笔记。'}</p>}</>}</section>)}
      {!connecting && !hasSources && <div className="paper-empty"><Folder size={30} /><h2>没有已连接的来源</h2><p>可在设置中连接或检查笔记来源。</p><Link className="paper-button" to="/settings/connectors">管理来源</Link></div>}
    </div>
    <AlertDialog.Root open={!!removing} onOpenChange={open=>{if(!open) setRemoving(null)}}><AlertDialog.Portal><AlertDialog.Overlay className="editor-dialog-overlay"/><AlertDialog.Content className="editor-dialog"><AlertDialog.Title>移除“{removing?.name}”？</AlertDialog.Title><AlertDialog.Description>仅移除当前浏览器中的来源配置，目录和文件不会删除。之后可以重新添加。</AlertDialog.Description><div className="form-actions"><AlertDialog.Cancel className="paper-button">保留来源</AlertDialog.Cancel><button className="paper-button primary" onClick={()=>{if(removing&&onRemove(removing.id)) setRemoving(null)}}>移除来源</button></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
    <NoteDeleteDialog target={deleting} selectedId={selectedId} onClose={()=>setDeleting(null)} onRefresh={onRefresh}/>
    <footer className="directory-footer">
      {!!update?.pending && <Link className="directory-update" to="/settings">界面更新已下载</Link>}
      <Link className="icon-button" to="/settings" aria-label="设置"><Settings size={18}/></Link>
    </footer>
  </section>
}
