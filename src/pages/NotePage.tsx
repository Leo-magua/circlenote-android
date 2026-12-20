import { phoneBridgeAvailable, showPhoneBridge } from '../lib/phoneBridge'
import { projectView, replaceMarkdown } from '../lib/projectProjection'
import { useMemo } from 'react'
import EditorVoiceInput from '../components/EditorVoiceInput'
import EditorImageInput from '../components/EditorImageInput'
import PageNoteEditor from '../components/PageNoteEditor'
import { isPageNote } from '../lib/pageNote'
import { useLocation } from 'react-router'
import type { ArtifactTask } from '../lib/chatSessions'
import type { ArtifactDetail } from '../services/artifacts'
import type { ArtifactDraft } from '../components/ArtifactComposer'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { connectorBase } from '../services/connectors'
import { useNoteEditor } from '../hooks/useNoteEditor'
import type { Connector } from '../data/demo'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Laptop, ScanLine, History, MoreHorizontal, MessageSquare, List, Download, Sparkles, PanelLeftOpen, PanelLeftClose, Eye, EyeOff, Pencil, Save, Undo2, BookOpen, RefreshCw, CloudUpload, CodeXml } from 'lucide-react'
import ResultDemo from '../ResultDemo'
import RealNoteReader from '../components/RealNoteReader'
import type { ResultActions } from '../ResultDemo'
import { DEMO_VERSIONS, getVersionBlocks } from '../data/demo'
import { cloudProviderLabel } from '../lib/githubDirectory'
import type { GitHubAnnotationTarget } from '../services/annotations'
import type { DemoNote, VersionId } from '../data/demo'

export default function NotePage({ onProjectChange, onProjectBusy, projectError, githubAnnotations, note, connector, onReload, onToggleDirectory, directoryVisible, expanded, artifact, onSaveArtifact, artifactTask, onCancelArtifact, onHistory, historical, onSaveContent }: { onProjectChange?:()=>void; onProjectBusy?:(busy:boolean)=>void; projectError?:string; githubAnnotations?:GitHubAnnotationTarget; note: DemoNote; connector?: Connector; onReload?: () => void; onToggleDirectory: () => void; directoryVisible: boolean; expanded: boolean; artifact?:ArtifactDetail; onSaveArtifact?:(draft:ArtifactDraft)=>void;artifactTask?:ArtifactTask;onCancelArtifact?:()=>void;onHistory?:()=>void;onEditCurrent?:()=>void;historical?:boolean;onSaveContent?:(content:string,format:string,expectedContent:string)=>Promise<{mtime:number}> }) {
  const [annotationsVisible,setAnnotationsVisible]=useState(()=>{try{return localStorage.getItem('circlenote.annotations-visible.v1')!=='0'}catch{return true}})
  const revealAnnotations=useCallback(()=>setAnnotationsVisible(true),[])
  useEffect(()=>{try{localStorage.setItem('circlenote.annotations-visible.v1',annotationsVisible?'1':'0')}catch{/* Visibility does not affect saved annotations. */}},[annotationsVisible])
  const location = useLocation()
  const browseLabel=new URLSearchParams(location.search).get('view')==='timeline'?'时间轴':'笔记目录'
  const newNote = location.state?.editNewNoteId === note.id && !artifact
  const editor = useNoteEditor(note, connector, onSaveContent, artifact?.id, newNote,onProjectChange)
  const project=note.github
  const cloudLabel=cloudProviderLabel(project?.provider)
  const isHtmlProject=Boolean(project && (note.ext ?? '.html').toLowerCase() === '.html')
  const [raw,setRaw]=useState(false)
  const projection=useMemo(()=>isHtmlProject ? projectView(editor.draft.content) : undefined,[isHtmlProject,editor.draft.content])
  const markdown=!raw && projection?.markdown
  useEffect(()=>{onProjectBusy?.(editor.dirty||editor.saving||editor.mode==='edit')},[editor.dirty,editor.saving,editor.mode,onProjectBusy])
  const pageEditing = !project && note.ext === '.html' && isPageNote(note.original)
  const [imageSlot, setImageSlot] = useState<HTMLDivElement | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  useEffect(() => {
    if (!editor.editable) return
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (!imageBusy) void editor.save() }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [editor, imageBusy])
  const [version, setVersion] = useState<VersionId>('v3')
  const [tab, setTab] = useState<'note' | 'result'>(note.real ? 'note' : 'result')
  const [visitedVersions, setVisitedVersions] = useState<VersionId[]>(['v3'])
  const resultRef = useRef<ResultActions>(null)
  const editorRef = useRef<HTMLTextAreaElement>(null)
  const syncIssue = editor.error || (editor.conflict ? '云端已有新版，请先保留草稿内容，再重新读取。' : projectError)
  const syncStatus = editor.saving ? '正在保存…' : syncIssue || editor.message
  const sourceStatus = project && !editor.conflict && project.sha !== editor.sha ? cloudLabel : project?.status
  const offline = project?.connected && sourceStatus?.startsWith('离线副本')
  const syncAlert = (syncIssue ? 'error' : editor.saving ? 'saving' : editor.dirty ? 'draft' : offline ? 'error' : undefined)
  return <section className="note-page reader-page">
    <header className="note-header reader-header">
      <button className="icon-button" onClick={onToggleDirectory} aria-label={(directoryVisible?'收起':'展开')+browseLabel} title={(directoryVisible?'收起':'展开')+browseLabel} aria-expanded={directoryVisible} aria-controls={browseLabel==='时间轴'?'notebook-timeline':'notebook-directory'}>{directoryVisible ? <PanelLeftClose size={19} /> : <PanelLeftOpen size={19} />}</button>
      <h1 title={note.title}>{note.title}{artifact&&<span className="artifact-current-label"> · V{artifact.number}{historical?' · 历史':''}</span>}</h1>
      <div className="reader-tools">
        {note.real && editor.mode==='preview' && <button className="icon-button" title="圈选正文" aria-label="圈选正文" onClick={()=>resultRef.current?.startCircle?.()}><ScanLine size={18}/></button>}
        <div className="image-action-slot" ref={setImageSlot}/>
        {note.real&&<button type="button" className="icon-button annotation-visibility-toggle" aria-label={annotationsVisible?'隐藏所有批注':'显示所有批注'} title={annotationsVisible?'隐藏所有批注':'显示所有批注'} aria-pressed={annotationsVisible} onClick={()=>setAnnotationsVisible(v=>!v)}>{annotationsVisible?<Eye size={17}/>:<EyeOff size={17}/>}</button>}
        {editor.editable && <>
          <button className="reader-mode-toggle" disabled={imageBusy} onClick={() => editor.setMode(editor.mode === 'preview' ? 'edit' : 'preview')} aria-label={editor.mode === 'preview' ? '切换到编辑模式' : '切换到预览模式'} title={editor.mode === 'preview' ? '编辑原文' : '预览当前内容'}>
            {editor.mode === 'preview' ? <Pencil size={15} /> : <BookOpen size={15} />}<span>{editor.mode === 'preview' ? '编辑' : '预览'}</span>
          </button>
          {(editor.mode === 'edit' || editor.dirty) && <button className="icon-button reader-save" onClick={() => void editor.save()} disabled={!editor.dirty || editor.saving || editor.conflict || imageBusy} aria-label={editor.saving ? '正在保存' : project ? `保存到${cloudLabel}` : '保存笔记'} title={project ? `保存到${cloudLabel}（⌘ / Ctrl + S）` : '保存（⌘ / Ctrl + S）'}>{project ? <CloudUpload size={17} /> : <Save size={17} />}</button>}
        </>}
        {!note.real && <select className="reader-view-select" aria-label="内容和版本" value={tab === 'note' ? 'note' : version} onChange={(event) => {
          if (event.target.value === 'note') { setTab('note'); return }
          const next = event.target.value as VersionId
          setTab('result')
          setVersion(next)
          setVisitedVersions((visited) => visited.includes(next) ? visited : [...visited, next])
        }}>
          <option value="note">原始笔记</option>
          {DEMO_VERSIONS.map((item) => <option key={item.id} value={item.id}>AI 结果 · {item.id.toUpperCase()}{item.id === 'v3' ? ' 最新' : ''}</option>)}
        </select>}
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild><button className="icon-button reader-more" aria-label="更多操作" data-sync={syncAlert} aria-description={syncStatus || sourceStatus}><MoreHorizontal size={21} /></button></DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="reader-menu" align="end" sideOffset={8} collisionPadding={12}>
              {(project || syncStatus) && (
                <DropdownMenu.Label className="reader-menu-status">
                  {sourceStatus}{project && editor.sha && ' · ' + editor.sha.slice(0,7)}
                  {syncStatus && <span className={syncIssue ? 'editor-status-error' : undefined}>{syncStatus}</span>}
                </DropdownMenu.Label>
              )}
              {project && <>
                {editor.dirty
                  ? <DropdownMenu.Item className="reader-menu-item" disabled={editor.saving || editor.conflict} onSelect={()=>void editor.save()}><CloudUpload size={16}/>保存到{cloudLabel}</DropdownMenu.Item>
                  : <DropdownMenu.Item className="reader-menu-item" disabled={editor.saving} onSelect={onReload}><RefreshCw size={16}/>从{cloudLabel}刷新</DropdownMenu.Item>}
                {editor.mode==='edit' && projection?.markdown && <DropdownMenu.Item className="reader-menu-item" disabled={editor.saving} onSelect={()=>setRaw(!raw)}><CodeXml size={16}/>{raw?'编辑正文':'HTML 源码'}</DropdownMenu.Item>}
                <DropdownMenu.Separator className="reader-menu-separator"/>
              </>}
              {onHistory&&<DropdownMenu.Item className="reader-menu-item" onSelect={onHistory}><History size={16}/>历史版本</DropdownMenu.Item>}
              {tab === 'note' && !note.real && <DropdownMenu.Item className="reader-menu-item" onSelect={() => resultRef.current?.showSampleResult()}><Sparkles size={16} />AI 理解（示例）</DropdownMenu.Item>}
              <DropdownMenu.Item className="reader-menu-item" onSelect={() => { editor.setMode('preview'); resultRef.current?.openChat() }}><MessageSquare size={16} />AI 对话</DropdownMenu.Item>
              {(tab === 'result' || note.real) && <DropdownMenu.Item className="reader-menu-item" onSelect={() => resultRef.current?.toggleRecords()}><List size={16} />批注与记录</DropdownMenu.Item>}
              {phoneBridgeAvailable && note.real && !project && !historical && note.projectId && note.path && connector &&
                connector.type === '本地服务' && connectorBase(connector) === window.location.origin &&
                <DropdownMenu.Item className="reader-menu-item" disabled={editor.mode === 'edit' || editor.dirty || editor.saving}
                  onSelect={() => void showPhoneBridge(note.projectId, note.path)}><Laptop size={16} />连接 Mac Agent</DropdownMenu.Item>}
              {note.real && <DropdownMenu.Item className="reader-menu-item" disabled={editor.mode === 'edit'} onSelect={() => resultRef.current?.exportHtml?.()}><Download size={16} />导出 HTML（含批注）</DropdownMenu.Item>}
              {note.real && <DropdownMenu.Item className="reader-menu-item" disabled={editor.mode === 'edit'} onSelect={() => resultRef.current?.exportPdf?.()}><Download size={16} />导出 PDF（含批注）</DropdownMenu.Item>}
              <DropdownMenu.Item className="reader-menu-item" onSelect={() => resultRef.current?.exportMarkdown()}><Download size={16} />{note.real ? `导出原格式正文（${(note.ext??'.txt').slice(1).toUpperCase()}）` : '导出 Markdown'}</DropdownMenu.Item>
              {editor.editable && editor.dirty && <DropdownMenu.Item className="reader-menu-item" disabled={editor.saving} onSelect={() => setDiscardOpen(true)}><Undo2 size={16} />放弃草稿并重新读取</DropdownMenu.Item>}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </header>
    {!project && editor.error
      ? <div className="editor-status editor-status-error" role="alert">{editor.error}</div>
      : <span className="sr-only" role="status">{syncStatus}</span>}
    {editor.editable && editor.mode === 'edit' && !project && !pageEditing && ['.html', '.md', '.markdown'].includes(note.ext ?? '') && <EditorImageInput slot={imageSlot} editorRef={editorRef} format={note.ext!} disabled={editor.saving} onChange={editor.change} onBusy={setImageBusy}/>}
    {editor.editable && editor.mode === 'edit' && (pageEditing ? <PageNoteEditor slot={imageSlot} content={editor.draft.content} disabled={editor.saving} autoFocus={newNote} onChange={editor.change} onBusy={setImageBusy}/> : <div className="note-editor-body"><textarea ref={editorRef} autoFocus={newNote} className="note-source-editor" aria-label="笔记原文编辑器" value={markdown ? markdown.text : editor.draft.content} onChange={(event) => editor.change(markdown?replaceMarkdown(editor.draft.content,event.target.value):event.target.value)} readOnly={editor.saving} placeholder="开始写…" spellCheck={false} autoCapitalize="off" /><EditorVoiceInput editorRef={editorRef} disabled={editor.saving} onChange={value=>editor.change(markdown?replaceMarkdown(editor.draft.content,value):value)}/></div>)}
    <div hidden={editor.editable && editor.mode === 'edit'} role="region" aria-label={artifact?`产物版本 V${artifact.number}`:tab === 'note' ? '原始笔记' : `AI 结果 ${version.toUpperCase()}`} className="result-content">
      {note.real ? <RealNoteReader project={projection} onProjectEdit={project && !editor.saving ? editor.change : undefined} githubAnnotations={githubAnnotations} active={!editor.editable||editor.mode==='preview'} annotationsVisible={annotationsVisible} onRevealAnnotations={revealAnnotations} key={artifact?.id??'original'} id={artifact?`${note.id}@${artifact.id}`:note.id} artifactParentId={artifact?.id??null} artifactNoteId={note.id} onSaveArtifact={onSaveArtifact} artifactTask={project ? {requestId:note.id,mode:'tool',noteId:note.id,parentId:null,expectedCurrent:null} : artifactTask} onCancelArtifact={onCancelArtifact} title={artifact?`${note.title} · V${artifact.number}`:note.title} content={editor.editable ? editor.draft.content : note.original} format={note.ext} source={connector && note.projectId && note.path ? { connectorId: connector.id, projectId: note.projectId, path: note.path, base: connectorBase(connector),readOnly:connector.type==='云端目录',assetToken:note.assetToken } : undefined} actionsRef={resultRef} /> : visitedVersions.map((id) => <div className="version-content" key={id} hidden={version !== id}>
        <ResultDemo initialBlocks={getVersionBlocks(note, id)} title={note.title} version={id} active={version === id} view={tab} original={editor.editable ? editor.draft.content : note.original} originalFormat={note.ext} originalSource={connector && note.projectId && note.path ? { connectorId: connector.id, projectId: note.projectId, path: note.path, base: connectorBase(connector),readOnly:connector.type==='云端目录',assetToken:note.assetToken } : undefined} onShowResult={() => setTab('result')} expanded={expanded} actionsRef={version === id ? resultRef : undefined} />
      </div>)}
    </div>
    <AlertDialog.Root open={discardOpen} onOpenChange={setDiscardOpen}>
      <AlertDialog.Portal><AlertDialog.Overlay className="editor-dialog-overlay" /><AlertDialog.Content className="editor-dialog">
        <AlertDialog.Title>放弃未保存的修改？</AlertDialog.Title>
        <AlertDialog.Description>将清除这份笔记的本机草稿，并重新读取文件中的内容。</AlertDialog.Description>
        <div className="form-actions"><AlertDialog.Cancel className="paper-button">继续编辑</AlertDialog.Cancel><AlertDialog.Action className="paper-button primary" onClick={() => { void editor.discard().then(ok=>{if(ok)onReload?.()}) }}>放弃并重新读取</AlertDialog.Action></div>
      </AlertDialog.Content></AlertDialog.Portal>
    </AlertDialog.Root>
  </section>
}
