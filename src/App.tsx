import GitHubReader from './components/GitHubReader'
import { useProjectPages } from './hooks/useProjectPages'
import { useNotebookSync } from './hooks/useNotebookSync'
import { useUiUpdates } from './hooks/useUiUpdates'
import { FolderClosed, History, SquarePen } from 'lucide-react'
import ResultTimeline from './components/ResultTimeline'
import { usesSourceFolders } from './lib/notebookFolders'
import NotebookJot from './components/NotebookJot'
import './components/ResultTimeline.css'
import { NotebookLinksContext } from './context/notebookLinks'
import type { ChatNote,NoteContext } from './lib/chatSessions'
import { useAnnotationMigration } from './hooks/useAnnotationMigration'
import type { ArtifactTask } from './lib/chatSessions'
import { isHermesApp } from './lib/embeddedHermes'
import { pcNotebook } from './lib/pcNotebook'
import { isOfflineApp } from './lib/nativeOffline'
import { useChat } from './context/chatContext'
import { conversationId } from './lib/chatSessions'
import { listArtifacts, readArtifact, saveArtifact, generatedHtml } from './services/artifacts'
import type { ArtifactLedger, ArtifactVersion, ArtifactDetail } from './services/artifacts'
import ArtifactComposer from './components/ArtifactComposer'
import ArtifactHistory from './components/ArtifactHistory'
import { emptyLedger, rollbackArtifact } from './services/artifacts'
import { preserveSourceAnnotations } from './lib/artifactAnnotations'
import type { ArtifactDraft } from './components/ArtifactComposer'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { useEffect, useState, useRef, useCallback } from 'react'
import { Link, Route, Routes, useParams, useSearchParams, useNavigate, useLocation } from 'react-router'
import PhoneFrame from './components/PhoneFrame'
import DirectoryResizeHandle from './components/DirectoryResizeHandle'
import { useDirectoryWidth } from './hooks/useDirectoryWidth'
import type { CSSProperties } from 'react'
import NoteDirectory from './components/NoteDirectory'
import NotePage from './pages/NotePage'
import SettingsPage from './pages/SettingsPage'
import ConnectorsPage from './pages/ConnectorsPage'
import ConnectorEditorPage from './pages/ConnectorEditorPage'
import { CONNECTORS_KEY, readConnectors } from './data/demo'
import type { Connector, DemoNote } from './data/demo'
import { useNarrowScreen } from './hooks/useNarrowScreen'
import { useNotebook } from './hooks/useNotebook'
import { connectorBase, listProjects, projectConnector, loadFile } from './services/connectors'
import type { SourceState } from './services/connectors'
import './structure.css'
import './spatial.css'

function FileReader({ note, connector, expanded, onReturnDirectory, onToggleDirectory, directoryVisible, revision, artifactVersion, onSaveArtifact, artifactTask, onCancelArtifact, onHistory, onEditCurrent, historical, onSaveContent, primarySyncConnected }: {
  note: DemoNote; connector: Connector; expanded: boolean; onReturnDirectory: () => void; onToggleDirectory: () => void; directoryVisible: boolean; revision: number; artifactVersion?:string; onSaveArtifact:(draft:ArtifactDraft)=>void;artifactTask?:ArtifactTask;onCancelArtifact:()=>void;onHistory?:()=>void;onEditCurrent?:()=>void;historical:boolean;onSaveContent?:(content:string,format:string,expectedContent:string,expectedSource?:string)=>Promise<{mtime:number}>;primarySyncConnected?:boolean
}) {
  const [result, setResult] = useState<{ key: string; noteIdentity: string; file?: DemoNote; artifact?:ArtifactDetail; sourceContent?:string; error?: string } | null>(null)
  const [retry, setRetry] = useState(0)
  const noteIdentity = `${connectorBase(connector)}:${note.id}`
  const requestKey = `${noteIdentity}:${artifactVersion??'original'}:${retry}:${revision}`
  useEffect(() => {
    const controller = new AbortController()
    loadFile(connector, note, controller.signal).then(async (loaded) => {
      const artifact=artifactVersion ? await readArtifact(connector,note,artifactVersion) : undefined
      if (!controller.signal.aborted) setResult({ key: requestKey, noteIdentity, sourceContent:loaded.original,file: artifact ? {...loaded,original:artifact.content,ext:artifact.format??'.html',editable:isOfflineApp&&(connectorBase(connector)===window.location.origin||connector.id===pcNotebook?.id)&&!historical} : loaded, artifact })
    }).catch((reason) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, noteIdentity, error: reason instanceof Error ? reason.message : '文件读取失败。' })
    })
    return () => controller.abort()
  }, [connector, note, noteIdentity, requestKey, artifactVersion, historical])
  const sameNote = result?.noteIdentity === noteIdentity
  const error = result?.key === requestKey ? result.error : undefined
  const file = error ? undefined : (sameNote ? result?.file : undefined)
  const activeArtifact = sameNote ? result?.artifact : undefined
  const sourceContent = sameNote ? result?.sourceContent : undefined
  if (!file) return <section className="workspace-empty"><h2>{error ? '无法打开笔记' : '正在读取文件…'}</h2>{error && <><p role="alert">{error}</p><button className="paper-button" onClick={() => setRetry((value) => value + 1)}>重试</button></>}<Link to="/" className="paper-button" onClick={onReturnDirectory}>返回目录</Link></section>
  const primarySyncAnnotations = primarySyncConnected && !historical && file.projectId === 'CircleNote' && file.path && connectorBase(connector) === window.location.origin
    ? { sourceId: 'primary-sync', name: file.path, connected: true, primarySync: true }
    : undefined
  return <NotePage key={`${file.id}:${connectorBase(connector)}:${retry}`} note={file} connector={connector} onReload={() => setRetry((value) => value + 1)} expanded={expanded} onToggleDirectory={onToggleDirectory} directoryVisible={directoryVisible} artifact={activeArtifact} onSaveArtifact={connector.type==='云端目录'?undefined:onSaveArtifact} artifactTask={artifactTask?{...artifactTask,expectedSource:artifactTask.mode==='tool'?sourceContent:undefined}:undefined} onCancelArtifact={onCancelArtifact} onHistory={onHistory} onEditCurrent={onEditCurrent} historical={historical} onSaveContent={onSaveContent ? (content,format,expected)=>onSaveContent(content,format,expected,sourceContent) : undefined} githubAnnotations={primarySyncAnnotations} />
}

function NotebookWorkspace({ connectors, notes, sources, refresh, expanded, directoryOpen, setDirectoryOpen, initializing, initError, onSave }: {
  connectors: Connector[]; notes: DemoNote[]; sources: Record<string, SourceState>; refresh: () => void; expanded: boolean; directoryOpen: boolean; setDirectoryOpen: (value: boolean) => void; initializing: boolean; initError: string; onSave: (next: Connector[]) => boolean
}) {
  const workspaceRef=useRef<HTMLDivElement>(null)
  const directorySizing=useDirectoryWidth(workspaceRef,expanded)
  const resizeHandle=<DirectoryResizeHandle width={directorySizing.width} min={directorySizing.bounds.min} max={directorySizing.bounds.max} onChange={directorySizing.change} onStart={()=>directorySizing.setResizing(true)} onEnd={directorySizing.finish} onReset={directorySizing.reset}/>
  const { id } = useParams()
  const [fileRevision, setFileRevision] = useState(0)
  const onProjectSynced = useCallback(() => setFileRevision(v => v + 1), [])
  const github = useProjectPages(true, onProjectSynced)
  const gitNote = isHermesApp && id?.startsWith('github:') ? id : undefined
  const [search]=useSearchParams(),routeTo=useNavigate(),chat=useChat()
  const route=useLocation()
  const overview=/^\/timeline\/?$/.test(route.pathname)
  const timeline=overview||search.get('view')==='timeline'
  const navigate=useCallback((path:string)=>{
    if(timeline && path.startsWith('/note/')){
      const dest=new URL(path,window.location.origin);dest.searchParams.set('view','timeline');routeTo(dest.pathname+dest.search+dest.hash)
    }else routeTo(path)
  },[timeline,routeTo])
  const [project,setProject]=useState(''),[jot,setJot]=useState(false)
  const requestedVersion=search.get('version')??undefined
  const [historyOpen,setHistoryOpen]=useState(false)
  const [artifacts,setArtifacts]=useState<Record<string,ArtifactLedger>>({}),[artifactErrors,setArtifactErrors]=useState<Record<string,string>>({}),[artifactRevision,setArtifactRevision]=useState(0)
  const [draft,setDraft]=useState<ArtifactDraft|null>(null),[restoring,setRestoring]=useState<{note:DemoNote;version:ArtifactVersion}|null>(null),[restoreError,setRestoreError]=useState(''),[restoreBusy,setRestoreBusy]=useState(false)
  const [restoreRequest,setRestoreRequest]=useState(conversationId)
  const [pendingArtifact,setPendingArtifact]=useState<ArtifactTask|undefined>()
  const attemptedArtifacts=useRef(new Set<string>())
  useEffect(()=>{
    let live=true
    for(const connector of connectors){
      if(connector.type==='云端目录')continue
      if(!isOfflineApp&&connectorBase(connector)!==window.location.origin)continue
      listArtifacts(connector).then(books=>{if(!live)return;for(const target of notes.filter(n=>n.connectorId===connector.id)){if(books[target.path??''])preserveSourceAnnotations(localStorage,connectorBase(connector),target.id,books[target.path??''])}setArtifacts(previous=>({...previous,...Object.fromEntries(notes.filter(n=>n.connectorId===connector.id).map(n=>[n.id,books[n.path??'']??emptyLedger]))}));setArtifactErrors(previous=>({...previous,[connector.id]:''}))}).catch(e=>{if(live)setArtifactErrors(previous=>({...previous,[connector.id]:e instanceof Error?e.message:'版本列表读取失败'}))})
    }
    return()=>{live=false}
  },[connectors,artifactRevision,notes])
  const [mobileDirectoryOpen, setMobileDirectoryOpen] = useState(false)
  const refreshWorkspace=useCallback(()=>{refresh();setArtifactRevision(v=>v+1);setFileRevision(v=>v+1)},[refresh])
  const primarySync = useNotebookSync(refreshWorkspace)
  const preferredNotes = notes.filter((item) => item.connectorId === connectors[0]?.id)
  const defaultNote = preferredNotes.find((item) => !item.folders.length) ?? preferredNotes[0] ?? (sources[connectors[0]?.id]?.status === 'error' ? notes[0] : undefined)
  const note = id ? notes.find((item) => item.id === id) : expanded && !overview ? defaultNote : undefined
  const connector = connectors.find((item) => item.id === note?.connectorId)
  const activeVersion=requestedVersion==='original'?undefined:(requestedVersion??(note?artifacts[note.id]?.currentId??undefined:undefined))
  const versionSupported=!!connector&&connector.type!=='云端目录'&&(isOfflineApp||connectorBase(connector)===window.location.origin)
  const versionLoading=versionSupported&&!!note&&!artifacts[note.id]&&!artifactErrors[connector.id]
  const loading = initializing || Object.values(sources).some((source) => source.status === 'loading')
  async function newArtifact(target:DemoNote){
    const device=connectors.find(c=>c.id===target.connectorId)!
    try{
      const original=await loadFile(device,target),parentId=target.id===note?.id?(activeVersion??null):(artifacts[target.id]?.currentId??null)
      const parent=parentId?await readArtifact(device,target,parentId):undefined
      setDraft({noteId:target.id,parentId,content:parent?.content??((isOfflineApp&&connectorBase(device)===window.location.origin)||original.ext==='.html'?original.original:''),format:isOfflineApp&&connectorBase(device)===window.location.origin?(parent?.format??original.ext):'.html',provenance:{kind:'manual'},source:original.projectId&&target.path?{connectorId:device.id,projectId:original.projectId,path:target.path,base:connectorBase(device)}:undefined})
    }catch(e){setArtifactErrors(previous=>({...previous,[device.id]:e instanceof Error?e.message:'无法打开产物编辑'}))}
  }
  async function saveDraft(content:string,title:string,requestId:string){
    if(!draft)return
    const target=notes.find(n=>n.id===draft.noteId)!,device=connectors.find(c=>c.id===target.connectorId)!
    try{
      const saved=await saveArtifact(device,target,{content,title,requestId,parentId:draft.parentId,format:draft.format,expectedCurrent:artifacts[target.id]?.currentId??null,provenance:draft.provenance})
      preserveSourceAnnotations(localStorage,connectorBase(device),target.id,saved.ledger)
      setArtifacts(previous=>({...previous,[target.id]:saved.ledger}));setDraft(null);setMobileDirectoryOpen(false)
      navigate(`/note/${encodeURIComponent(target.id)}?version=${saved.version.id}`)
      void primarySync.syncNow()
    }catch(e){setArtifactRevision(v=>v+1);throw e}
  }
  async function saveOfflineContent(content:string,format:string,expectedContent:string,expectedSource?:string){
    if(!note||!connector)throw new Error('笔记来源不存在。')
    const update = connector.id === pcNotebook?.id && note.ext === format
      ? {updateSource:true, expectedSource} : {}
    const saved=await saveArtifact(connector,note,{...update,requestId:conversationId(),expectedCurrent:artifacts[note.id]?.currentId??null,parentId:activeVersion??null,content,format,expectedContent,title:'编辑保存',provenance:{kind:'manual-edit'}})
    preserveSourceAnnotations(localStorage,connectorBase(connector),note.id,saved.ledger)
    setArtifacts(previous=>({...previous,[note.id]:saved.ledger}));navigate(`/note/${encodeURIComponent(note.id)}?version=${saved.version.id}`)
    void primarySync.syncNow()
    return {mtime:saved.version.created/1000}
  }
  async function restoreVersion(){
    if(!restoring)return
    setRestoreBusy(true);setRestoreError('')
    try{
      const target=restoring.note,device=connectors.find(c=>c.id===target.connectorId)!
      const saved=await rollbackArtifact(device,target,{requestId:restoreRequest,expectedCurrent:artifacts[target.id]?.currentId??null,versionId:restoring.version.id})
      setArtifacts(previous=>({...previous,[target.id]:saved.ledger}));setRestoring(null);setHistoryOpen(false);setMobileDirectoryOpen(false);if(target.id===note?.id)navigate(`/note/${encodeURIComponent(target.id)}?version=${saved.version.id}`)
      void primarySync.syncNow()
    }catch(e){setRestoreError(e instanceof Error?e.message:'恢复失败');setArtifactRevision(v=>v+1)}finally{setRestoreBusy(false)}
  }
  function generate(){
    if(!draft)return
    const target=notes.find(n=>n.id===draft.noteId)!
    navigate(`/note/${encodeURIComponent(target.id)}${draft.parentId?`?version=${draft.parentId}`:'?version=original'}`)
    setPendingArtifact({requestId:conversationId(),noteId:target.id,parentId:draft.parentId,expectedCurrent:artifacts[target.id]?.currentId??null})
    chat.draft('请依据当前呈现内容和当前版本的全部已写批注，生成修订后的完整 HTML 产物。保留未要求修改的内容和原有布局，逐条落实批注；只输出一个完整的 html 代码块，包含页面样式。只返回 HTML 内容，完成后应用会保存并自动打开新版本。')
    chat.setOpen(true);setDraft(null);setMobileDirectoryOpen(false)
  }

  useEffect(()=>{
    for(const room of chat.board.conversations)for(const message of room.messages){
      const task=message.artifactTask
      if(message.role!=='assistant'||message.state!=='completed'||!task||task.mode==='tool'&&!task.revisionContent||task.savedVersionId||task.error||attemptedArtifacts.current.has(task.requestId))continue
      const target=notes.find(n=>n.id===task.noteId),device=connectors.find(c=>c.id===target?.connectorId)
      if(task.noteId.startsWith('github:')||!target||!device)continue
      attemptedArtifacts.current.add(task.requestId)
      void (async()=>{
        try{
          const content=task.mode==='tool'?task.revisionContent!:generatedHtml(message.content)
          const saved=await saveArtifact(device,target,{requestId:task.requestId,expectedCurrent:task.expectedCurrent,parentId:task.parentId,content,...(task.mode==='tool'?{updateSource:true,expectedSource:task.expectedSource,expectedContent:task.expectedContent,format:task.format,annotationSession:task.annotationSession}:{}),title:'AI 修订',provenance:{kind:'ai',conversationId:room.id,messageId:message.id,provider:message.provider??room.provider,annotations:task.annotations??[]}})
          preserveSourceAnnotations(localStorage,connectorBase(device),target.id,saved.ledger)
          setArtifacts(previous=>({...previous,[target.id]:saved.ledger}));chat.artifactResult(room.id,message.id,{savedVersionId:saved.version.id,savedNumber:saved.version.number})
          setPendingArtifact(previous=>previous?.requestId===task.requestId?undefined:previous)
          setMobileDirectoryOpen(false);if(target.id===note?.id)navigate(`/note/${encodeURIComponent(target.id)}?version=${saved.version.id}`)
          void primarySync.syncNow()
        }catch(e){chat.artifactResult(room.id,message.id,{error:e instanceof Error?e.message:'产物保存失败，当前版本保留。'});setPendingArtifact(previous=>previous?.requestId===task.requestId?undefined:previous);setArtifactRevision(v=>v+1)}
      })()
    }
  },[chat,notes,connectors,navigate,note?.id,primarySync])
  const toggleDirectory = () => expanded ? setDirectoryOpen(!directoryOpen) : setMobileDirectoryOpen(value => !value)
  const closeDirectory = () => expanded ? setDirectoryOpen(false) : setMobileDirectoryOpen(false)
  const toFiles=id?`/note/${encodeURIComponent(id)}${requestedVersion?'?version='+encodeURIComponent(requestedVersion):''}${route.hash}`:'/'
  const browseActions = {
    navigation: <nav className="browse-switch" aria-label="浏览方式">
      <Link className="icon-button" to={toFiles} title="文件树" aria-label="文件树" aria-current={!timeline?'page':undefined} onClick={()=>setDirectoryOpen(true)}><FolderClosed size={20}/><span>笔记</span></Link>
      <Link className="icon-button" to="/timeline" title="时间轴" aria-label="时间轴" aria-current={timeline?'page':undefined} onClick={()=>{setDirectoryOpen(true);setMobileDirectoryOpen(false)}}><History size={20}/><span>时间轴</span></Link>
    </nav>,
    capture: <button className="icon-button capture-trigger" title="记一笔" aria-label="记一笔" onClick={()=>setJot(true)}><SquarePen size={23}/></button>
  }
  const fileDirectory = <NoteDirectory {...browseActions} github={github} primarySync={primarySync} connectors={connectors} notes={notes} sources={sources} selectedId={gitNote ?? note?.id} loading={initializing} error={initError} onSelect={() => setMobileDirectoryOpen(false)} onRemove={(id) => onSave(connectors.filter(item => item.id !== id))} onRefresh={() => { refresh(); setArtifactRevision(value=>value+1); setFileRevision((value) => value + 1) }} />
  const directory=<div className={'notebook-browse'+(overview?' browse-wide':'')}>
    {timeline?<ResultTimeline {...browseActions} notes={notes} connectors={connectors} artifacts={artifacts} loading={loading} sourceError={Object.values(sources).some(s=>s.status==='error')} split={!overview} refresh={()=>{refreshWorkspace();void primarySync.syncNow(true);void github.syncAndRefresh(true)}} project={project} onProject={setProject} onOpen={()=>{setDirectoryOpen(true);setMobileDirectoryOpen(false)}}/>:fileDirectory}
  </div>
  const linkedCurrent=note&&connector?`${connectorBase(connector)}:${note.id}`:''
  const linkedChoices:ChatNote[]=note?notes.filter(n=>n.connectorId===note.connectorId&&n.id!==note.id&&n.folders.join('/')===note.folders.join('/')).map(n=>({id:`${connectorBase(connectors.find(c=>c.id===n.connectorId)!)}:${n.id}`,title:n.title,path:n.path??n.title,format:n.ext??'.md'})):[]
  async function resolveLinkedNote(linkId:string):Promise<NoteContext>{
    const target=notes.find(n=>{const device=connectors.find(c=>c.id===n.connectorId);return device&&`${connectorBase(device)}:${n.id}`===linkId})
    const device=connectors.find(c=>c.id===target?.connectorId)
    if(!target||!device)throw new Error('关联笔记已移动或来源不可用，请移除后重新选择。')
    const loaded=await loadFile(device,target)
    const books=isOfflineApp||connectorBase(device)===window.location.origin?await listArtifacts(device):{}
    const current=books[target.path??'']?.currentId
    const version=current?await readArtifact(device,target,current):undefined
    return {id:linkId,title:target.title,path:target.path??target.title,format:version?.format??loaded.ext??'.md',content:version?.content??loaded.original}
  }
  return <NotebookLinksContext.Provider value={{currentId:linkedCurrent,choices:linkedChoices,resolve:resolveLinkedNote}}><div ref={workspaceRef} className={`notebook-workspace ${expanded ? 'workspace-expanded' : ''} ${directorySizing.resizing?'directory-resizing':''}`} style={{'--directory-width':`${directorySizing.width}px`} as CSSProperties}>
    {draft&&<ArtifactComposer key={draft.noteId+draft.parentId} draft={draft} source={draft.source} onClose={()=>setDraft(null)} onSave={saveDraft} onGenerate={generate}/>}
    {historyOpen&&note&&<ArtifactHistory ledger={artifacts[note.id]??emptyLedger} selectedVersion={activeVersion} error={connector?artifactErrors[connector.id]:undefined} onRefresh={()=>setArtifactRevision(v=>v+1)} onClose={()=>setHistoryOpen(false)} onSelect={version=>{setHistoryOpen(false);navigate(`/note/${encodeURIComponent(note.id)}?version=${version??'original'}`)}} onRollback={version=>{setRestoring({note,version});setRestoreError('');setRestoreRequest(conversationId())}}/>}
    <AlertDialog.Root open={!!restoring} onOpenChange={open=>{if(!open&&!restoreBusy)setRestoring(null)}}><AlertDialog.Portal><AlertDialog.Overlay className="editor-dialog-overlay confirm-dialog-overlay"/><AlertDialog.Content className="editor-dialog confirm-dialog" onEscapeKeyDown={e=>{if(restoreBusy)e.preventDefault()}}><AlertDialog.Title>回退到 V{restoring?.version.number}？</AlertDialog.Title><AlertDialog.Description>将当前内容切换为该历史版本，并恢复该版本的批注。现有内容仍保留在历史中；回退不新建版本。</AlertDialog.Description>{restoreError&&<p role="alert" className="interaction-error">{restoreError}</p>}<div className="form-actions"><AlertDialog.Cancel disabled={restoreBusy} className="paper-button">取消</AlertDialog.Cancel><button className="paper-button primary" disabled={restoreBusy} onClick={()=>void restoreVersion()}>{restoreBusy?'正在回退…':'确认回退'}</button></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
    {jot&&<NotebookJot grouped={usesSourceFolders(primarySync.status)} notes={notes} connectors={connectors} refresh={()=>{refreshWorkspace();void primarySync.syncNow()}} close={()=>setJot(false)}/>}
    {(overview || (expanded ? directoryOpen : !id)) && directory}
    {expanded&&!overview&&directoryOpen&&resizeHandle}
    {directorySizing.resizing&&<div className="directory-resize-shield" aria-hidden="true"/>}
    {!expanded && id && mobileDirectoryOpen && <div className="mobile-directory-overlay"><button className="directory-scrim" aria-label="关闭笔记目录" onClick={closeDirectory} /><aside className="mobile-directory-drawer">{directory}{resizeHandle}</aside></div>}
    {!overview && (expanded || id) && (gitNote
      ? <GitHubReader key={gitNote} id={gitNote} expanded={expanded} revision={fileRevision} directoryVisible={expanded ? directoryOpen : mobileDirectoryOpen} onToggleDirectory={toggleDirectory} refresh={github.refresh}/>
      : note && connector
      ? versionLoading?<section className="workspace-empty"><h2>正在读取当前版本…</h2></section>:<FileReader key={note.id} note={note} connector={connector} primarySyncConnected={Boolean(primarySync.status?.connected)} artifactVersion={activeVersion} onSaveContent={isOfflineApp&&(connectorBase(connector)===window.location.origin||connector.id===pcNotebook?.id)?saveOfflineContent:undefined} onHistory={versionSupported?()=>setHistoryOpen(true):undefined} onEditCurrent={versionSupported?()=>void newArtifact(note):undefined} historical={!!activeVersion&&activeVersion!==artifacts[note.id]?.currentId} onSaveArtifact={setDraft} artifactTask={pendingArtifact?.noteId===note.id&&pendingArtifact.parentId===(activeVersion??null)?pendingArtifact:isHermesApp&&versionSupported&&activeVersion===(artifacts[note.id]?.currentId??undefined)?{requestId:conversationId(),noteId:note.id,parentId:activeVersion??null,expectedCurrent:artifacts[note.id]?.currentId??null,mode:'tool'}:undefined} onCancelArtifact={()=>{chat.stop();setPendingArtifact(undefined)}} expanded={expanded} revision={fileRevision} onReturnDirectory={() => { setDirectoryOpen(true); setMobileDirectoryOpen(false) }} onToggleDirectory={toggleDirectory} directoryVisible={expanded ? directoryOpen : mobileDirectoryOpen} />
      : <section className="workspace-empty"><h2>{loading ? '正在加载目录…' : id ? '笔记已移动或不可访问' : '从文件目录开始'}</h2><p>{loading ? '正在连接你的笔记服务。' : initError || '请配置连接器，或从目录选择一份笔记。'}</p><Link className="paper-button" to="/settings/connectors">管理连接器</Link><Link className="paper-button" to="/" onClick={() => setDirectoryOpen(true)}>返回目录</Link></section>)}
  </div></NotebookLinksContext.Provider>
}

export default function App() {
  const narrow = useNarrowScreen()
  const [folded, setFolded] = useState(true)
  const [directoryOpen, setDirectoryOpen] = useState(true)
  useUiUpdates()
  const [initialConnectors] = useState(() => pcNotebook ? [pcNotebook] : readConnectors())
  const [connectors, setConnectors] = useState(initialConnectors)
  const [initializing, setInitializing] = useState(connectors === null)
  const [initError, setInitError] = useState('')
  const [initRevision, setInitRevision] = useState(0)
  const [storageError, setStorageError] = useState('')
  const preview = new URLSearchParams(window.location.search).get('preview') === 'device'
  const expanded = !narrow && (!preview || !folded)
  useEffect(() => {
    if (pcNotebook) return
    // Import the dedicated notebook once into existing browser configurations.
    // A later explicit removal stays removed; other sources retain their settings.
    if (initialConnectors !== null) {
      try { if (localStorage.getItem(DEFAULT_IMPORT_KEY) === '1') return }
      catch { /* Import in memory if storage is unavailable. */ }
    }
    const controller = new AbortController()
    listProjects(window.location.origin, controller.signal).then((projects) => {
      if (controller.signal.aborted) return
      const primary = projects.find((project) => project.id === 'CircleNote')
      let next = initialConnectors ?? projects.map(projectConnector)
      if (primary) {
        const source = projectConnector(primary)
        const existing = next.find((item) => item.path.replace(/\/+$/, '') === source.path.replace(/\/+$/, '') && connectorBase(item) === window.location.origin)
        next = [existing ?? source, ...next.filter((item) => item.id !== (existing ?? source).id)]
        try {
          localStorage.setItem(CONNECTORS_KEY, JSON.stringify(next))
          localStorage.setItem(DEFAULT_IMPORT_KEY, '1')
        } catch { setStorageError('默认笔记目录已接入，但浏览器未能保存配置。') }
      }
      setConnectors(next); setInitError('')
    }).catch((reason) => {
      if (!controller.signal.aborted && initialConnectors === null) setInitError(reason instanceof Error ? reason.message : '连接器不可访问。')
    }).finally(() => { if (!controller.signal.aborted) setInitializing(false) })
    return () => controller.abort()
  }, [initialConnectors, initRevision])
  const activeConnectors = connectors ?? EMPTY_CONNECTORS
  const { notes, sources, refresh } = useNotebook(activeConnectors)
  useAnnotationMigration(activeConnectors, JSON.stringify(sources))
  const refreshAll = () => {
    if (connectors === null) { setInitializing(true); setInitError(''); setInitRevision((value) => value + 1) }
    else refresh()
  }
  const saveConnectors = (next: Connector[]) => {
    if (pcNotebook) {
      setStorageError('当前使用电脑上的项目脉络。旧手机来源可从设置中打开。')
      return false
    }
    try { localStorage.setItem(CONNECTORS_KEY, JSON.stringify(next)); localStorage.setItem(DEFAULT_IMPORT_KEY, '1'); setConnectors(next); setStorageError(''); setInitError(''); return true }
    catch { setStorageError('浏览器存储不可用，连接器配置未保存。'); return false }
  }
  const workspace = <NotebookWorkspace connectors={activeConnectors} notes={notes} sources={sources} refresh={refreshAll} expanded={expanded} directoryOpen={directoryOpen} setDirectoryOpen={setDirectoryOpen} initializing={initializing} initError={initError} onSave={saveConnectors} />
  const content = <div className="demo-app">
    {storageError && <div className="storage-error" role="alert">{storageError}</div>}
    {pcNotebook && sources[pcNotebook.id]?.status === 'error' && <div className="storage-error" role="status">电脑资料未连接。请确认 Mac 已开机、手机已连接 Tailscale。<button className="paper-button" onClick={refreshAll}>重新连接</button></div>}
    <Routes>
      <Route path="/" element={workspace} />
      <Route path="/timeline" element={workspace} />
      <Route path="/note/:id" element={workspace} />
      <Route path="/settings" element={<SettingsPage connectors={activeConnectors} onSave={saveConnectors} onRefresh={refreshAll} />} />
      <Route path="/settings/connectors" element={<ConnectorsPage connectors={activeConnectors} sources={sources} onSave={saveConnectors} onRefresh={refreshAll} />} />
      <Route path="/settings/connectors/new" element={<ConnectorEditorPage key="new" connectors={activeConnectors} onSave={saveConnectors} />} />
      <Route path="/settings/connectors/:connectorId/edit" element={<ConnectorEditorPage connectors={activeConnectors} onSave={saveConnectors} />} />
      <Route path="*" element={<div className="paper-empty"><h1>页面不存在</h1><Link className="paper-button" to="/">返回笔记管理页</Link></div>} />
    </Routes>
  </div>
  const fullscreen = !preview || narrow
  return <div className={`stage ${fullscreen ? 'stage-native' : ''}`}>
    <header className="stage-head" hidden={fullscreen}><div className="stage-brand"><span className="stage-logo" /><div><h1 className="stage-title">CircleNote</h1><p className="stage-sub">圈一圈 · 说一声 · 就改好了</p></div></div><button className="fold-toggle" onClick={() => setFolded((value) => !value)}>{folded ? '展开大屏' : '折起'}</button></header>
    <main className="stage-main"><PhoneFrame folded={!expanded} fullscreen={fullscreen}>{content}</PhoneFrame></main>
    <footer className="stage-foot" hidden={fullscreen}>CircleNote · 设备布局预览</footer>
  </div>
}
const DEFAULT_IMPORT_KEY = 'circlenote.default-notebook.v1'
const EMPTY_CONNECTORS: Connector[] = []
