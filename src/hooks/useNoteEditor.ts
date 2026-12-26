import { checkProjectForPublish } from '../lib/projectProjection'
import { cloudProviderLabel } from '../lib/githubDirectory'
import { projectPages } from './useProjectPages'
import { isOfflineApp } from '../lib/nativeOffline'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Connector, DemoNote } from '../data/demo'
import { connectorBase, saveFile } from '../services/connectors'

interface Draft { content: string; base: string; mtime?: number }

function loadDraftForSource(project: DemoNote['github'], editable: boolean, draftKey: string, note: DemoNote): Draft {
  if (project) return {content:project.draft?.html ?? project.html, base:project.html, mtime:undefined}
  if (editable) {
    try {
      const value = JSON.parse(localStorage.getItem(draftKey) ?? 'null')
      if (value && typeof value.content === 'string' && typeof value.base === 'string' && (value.mtime === undefined || Number.isFinite(value.mtime))) return value as Draft
    } catch { /* Unavailable or malformed storage falls back to the file. */ }
  }
  return { content: note.original, base: note.original, mtime: note.mtime }
}

export function useNoteEditor(note: DemoNote, connector?: Connector, saveVersion?:(content:string,format:string,expectedContent:string)=>Promise<{mtime:number}>, versionId?:string, startEditing = false, onProjectChange?:()=>void) {
  const project = note.github
  const providerLabel = cloudProviderLabel(project?.provider)
  const targetId = note.connectorId
  const targetName = note.path ?? ''
  const [sha,setSha] = useState(project?.draft?.base ?? project?.sha ?? '')
  const [conflict] = useState(!!project?.draft && project.sha !== project.draft.base)
  const pending = useRef(Promise.resolve())
  const editable = Boolean(note.real && note.editable !== false && (connector || project) && (isOfflineApp ? ['.md', '.markdown', '.txt', '.html'] : ['.md', '.markdown', '.txt']).includes(note.ext ?? ''))
  const draftKey = `circlenote.draft.v1:${connector ? connectorBase(connector) : ''}:${connector?.path}:${note.path}${versionId?'@'+versionId:''}`
  const [draftState, setDraftState] = useState(() => ({
    draftKey,
    original: note.original,
    mtime: note.mtime,
    draft: loadDraftForSource(project, editable, draftKey, note),
  }))
  const sourceSynced = !project && (
    draftState.draftKey !== draftKey ||
    ((draftState.original !== note.original || draftState.mtime !== note.mtime) && draftState.draft.content === draftState.draft.base)
  )
  const draft = sourceSynced ? loadDraftForSource(project, editable, draftKey, note) : draftState.draft
  const setDraft = useCallback((value: Draft | ((prev: Draft) => Draft)) => {
    setDraftState(prev => {
      const baseDraft = !project && (
        prev.draftKey !== draftKey ||
        ((prev.original !== note.original || prev.mtime !== note.mtime) && prev.draft.content === prev.draft.base)
      ) ? loadDraftForSource(project, editable, draftKey, note) : prev.draft
      const nextDraft = typeof value === 'function' ? value(baseDraft) : value
      return { draftKey, original: note.original, mtime: note.mtime, draft: nextDraft }
    })
  }, [project, editable, draftKey, note])
  const [mode, setMode] = useState<'preview' | 'edit'>(startEditing || (!project && draft.content !== draft.base) ? 'edit' : 'preview')
  const creationStarted = useRef(startEditing)
  // The refreshed directory can mount a new default note before navigation arrives.
  useEffect(() => {
    if (startEditing && !creationStarted.current) { creationStarted.current = true; setMode('edit') }
  }, [startEditing])
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(draft.content !== draft.base ? '已恢复未保存草稿' : '')
  const [error, setError] = useState('')
  const busy = useRef(false)
  const mounted = useRef(true)
  const draftRef = useRef(draft)
  const shaRef = useRef(sha)
  const dirty = draft.content !== draft.base || (conflict && !!project?.draft)
  useEffect(() => { draftRef.current = draft; shaRef.current = sha }, [draft, sha])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const persist = (next: Draft, discard = false) => {
    if (project) {
      const changed = !discard && (next.content !== next.base || conflict)
      const task = projectPages.stage({id:targetId,name:targetName,base:shaRef.current,html:changed ? next.content : undefined})
      pending.current = task
      void task.then(()=>{
        if (discard || changed !== dirty) onProjectChange?.()
      }).catch(e=>{
        if (mounted.current && pending.current === task) setError(e instanceof Error ? e.message : '草稿暂未保留，请勿退出。')
      })
      return true
    }
    try {
      if (next.content === next.base) localStorage.removeItem(draftKey)
      else localStorage.setItem(draftKey, JSON.stringify(next))
      return true
    } catch { return false }
  }
  const change = (content: string) => {
    if (busy.current) return
    const next = { ...draft, content }
    draftRef.current = next
    setDraft(next)
    setError(persist(next) ? '' : '浏览器无法保存草稿，请在离开前保存文件。')
    setMessage(content !== next.base ? (project ? (project.autoSync && project.provider !== 'vault' ? `草稿 · 将随云端同步提交到${providerLabel}` : `草稿 · 尚未同步到${providerLabel}`) : '未保存 · 草稿保留在此浏览器') : '')
  }
  const discard = async () => {
    if (project) {
      persist({...draft,content:draft.base},true)
      try { await pending.current; return true } catch { return false }
    }
    const next = { ...draft, content: draft.base }
    setDraft(next); setMessage('已撤销本次修改')
    setError(persist(next) ? '' : '草稿缓存无法清除，请检查浏览器存储。')
    return true
  }
  const publishCloud = useCallback(async (auto: boolean) => {
    if (!project || busy.current) return
    const snapshot = draftRef.current
    const currentSha = shaRef.current
    if (snapshot.content === snapshot.base && !(conflict && project.draft)) return
    if (conflict) {
      if (!auto) setError('云端已变更。请复制要保留的修改，再通过更多操作放弃草稿并重新读取。')
      return
    }
    busy.current = true
    if (mounted.current) { setSaving(true); setError('') }
    try {
      if ((note.ext ?? '.html').toLowerCase() === '.html') checkProjectForPublish(snapshot.base, snapshot.content)
      await pending.current
      const result = await projectPages.publish({
        id: targetId,
        name: targetName,
        base: currentSha,
        html: snapshot.content,
        silent: auto || Boolean(project.autoSync),
      })
      if (!result.cancelled && result.sha) {
        shaRef.current = result.sha
        if (mounted.current) {
          setSha(result.sha)
          setDraft(prev => prev.content === snapshot.content
            ? {content: snapshot.content, base: snapshot.content, mtime: undefined}
            : {content: prev.content, base: snapshot.content, mtime: undefined})
          if (!auto) setMode('preview')
          setMessage(auto ? `已自动同步到${providerLabel}` : `已同步到${providerLabel}`)
          onProjectChange?.()
        }
      }
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : '提交失败，草稿已保留。')
    } finally {
      busy.current = false
      if (mounted.current) setSaving(false)
    }
  }, [project, conflict, note.ext, targetId, targetName, providerLabel, onProjectChange])

  // Vault sources push shortly after edits; GitHub sources coalesce edits into cloud sync cycles.
  const immediateAutoSync = Boolean(project?.autoSync && project.provider === 'vault' && project.connected && !conflict)
  useEffect(() => {
    if (!immediateAutoSync || !dirty) return
    const timer = window.setTimeout(() => { void publishCloud(true) }, 3500)
    return () => window.clearTimeout(timer)
  }, [immediateAutoSync, dirty, draft.content, publishCloud])

  useEffect(() => {
    if (!immediateAutoSync) return
    const onHide = () => { if (document.hidden && draftRef.current.content !== draftRef.current.base) void publishCloud(true) }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [immediateAutoSync, publishCloud])

  const save = async () => {
    if (!editable || !dirty || busy.current) return
    if (project) {
      await publishCloud(false)
      return
    }
    if (!connector) return
    busy.current = true; setSaving(true); setError('')
    const snapshot = draft
    try {
      const saved = await (saveVersion?saveVersion(snapshot.content,note.ext??'.html',snapshot.base):saveFile(connector, note, snapshot.content, snapshot.base, snapshot.mtime))
      const next = { content: snapshot.content, base: snapshot.content, mtime: saved.mtime }
      // A save can finish after switching notes. Keep any newer draft written
      // by a newly mounted editor instead of clearing it with this snapshot.
      let stored = true
      try {
        const cached = JSON.parse(localStorage.getItem(draftKey) ?? 'null') as Draft | null
        if (cached && cached.base === snapshot.base && cached.content !== snapshot.content) {
          stored = persist({ ...cached, base: snapshot.content, mtime: saved.mtime })
        } else if (mounted.current || cached?.content === snapshot.content) stored = persist(next)
      } catch { stored = false }
      if (mounted.current) { setDraft(next); setMessage(saveVersion?'已保存为当前版本':'已保存到文件'); setError(stored ? '' : '文件已保存，但草稿缓存无法清除。') }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : '保存失败，草稿已保留。')
    } finally {
      busy.current = false
      if (mounted.current) setSaving(false)
    }
  }
  const activeMessage = sourceSynced ? (draft.content !== draft.base ? '已恢复未保存草稿' : '') : message
  const activeError = sourceSynced ? '' : error
  return { editable, sha, conflict, draft, mode, setMode, dirty, saving, message: activeMessage, error: activeError, change, discard, save }
}
