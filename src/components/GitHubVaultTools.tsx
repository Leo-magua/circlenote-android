import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as AlertDialog from '@radix-ui/react-alert-dialog'
import { Plus, X } from 'lucide-react'
import { useNavigate } from 'react-router'
import { projectPages } from '../hooks/useProjectPages'
import { cloudProviderLabel, initialGitHubNoteContent, isVaultSource, normalizeGitHubNotePath } from '../lib/githubDirectory'
import { phoneNotePath, phoneFolder, usesSourceFolders } from '../lib/notebookFolders'
import type { GitHubSource } from '../lib/githubDirectory'
import type { DemoNote } from '../data/demo'

export function GitHubNoteCreateButton({ source, onRefresh }: { source: GitHubSource; onRefresh: () => Promise<unknown> | void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const vault = isVaultSource(source)
  const grouped = usesSourceFolders(source)

  async function create() {
    if (busy) return
    const normalized = normalizeGitHubNotePath(name)
    if (!normalized) return
    const path = grouped ? phoneNotePath(normalized) : normalized
    setBusy(true)
    setError('')
    try {
      const created = await projectPages.create({
        id: source.id,
        name: path,
        content: initialGitHubNoteContent(path),
      })
      const noteId = `github:${source.id}/${created.name}`
      await onRefresh()
      setOpen(false)
      setName('')
      navigate(`/note/${encodeURIComponent(noteId)}`, { state: { editNewNoteId: noteId } })
    } catch (e) {
      setError(e instanceof Error ? e.message : '新建失败，文件名已保留。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        className="icon-button source-create"
        aria-label={`在 ${source.label} 新建云端笔记`}
        title="新建云端笔记"
        onClick={() => { setError(''); setOpen(true) }}
      >
        <Plus size={17} />
      </button>
      <Dialog.Root open={open} onOpenChange={value => { if (!busy) setOpen(value) }}>
        <Dialog.Portal>
          <Dialog.Overlay className="editor-dialog-overlay" />
          <Dialog.Content
            className="editor-dialog"
            onEscapeKeyDown={e => { if (busy) e.preventDefault() }}
            onInteractOutside={e => { if (busy) e.preventDefault() }}
          >
            <header className="local-note-create-head">
              <div>
                <Dialog.Title>新建云端笔记</Dialog.Title>
                <Dialog.Description>
                  {grouped ? '默认保存到「' + phoneFolder + '」，支持子目录，默认 .md 后缀。' : vault
                    ? `将直接保存到私有云 ${source.label}，支持子目录，默认 .md 后缀。`
                    : `将直接提交到 ${source.repo}（${source.branch}），支持子目录，默认 .md 后缀。`}
                </Dialog.Description>
              </div>
              <button className="icon-button" aria-label="关闭新建云端笔记" disabled={busy} onClick={() => setOpen(false)}>
                <X size={18} />
              </button>
            </header>
            <form className="local-note-create-form" onSubmit={e => { e.preventDefault(); void create() }}>
              <input
                autoFocus
                aria-label="云端笔记路径"
                placeholder="例如：灵感.md 或 daily/2026-12-20"
                value={name}
                disabled={busy}
                onChange={e => setName(e.target.value)}
                required
                maxLength={200}
              />
              {error && <p role="alert" className="interaction-error">{error}</p>}
              <div className="form-actions">
                <button type="button" className="paper-button" disabled={busy} onClick={() => setOpen(false)}>取消</button>
                <button className="paper-button primary" disabled={busy || !name.trim()}>
                  {busy ? '正在创建…' : '创建并保存'}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}

export interface GitHubDeleteTarget {
  note: DemoNote
  source: GitHubSource
  sha?: string
}

export function GitHubNoteDeleteDialog({
  target,
  selectedId,
  onClose,
  onRefresh,
}: {
  target: GitHubDeleteTarget | null
  selectedId?: string
  onClose: () => void
  onRefresh: () => Promise<unknown> | void
}) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const vault = isVaultSource(target?.source)
  const provider = cloudProviderLabel(target?.source)

  async function remove() {
    if (!target || busy || !target.note.path) return
    setBusy(true)
    setError('')
    try {
      await projectPages.deleteNote({
        id: target.source.id,
        name: target.note.path,
        sha: target.sha,
      })
      if (target.note.id === selectedId) navigate('/')
      onClose()
      await onRefresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败，云端文件保留。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog.Root open={!!target} onOpenChange={open => { if (!open && !busy) { setError(''); onClose() } }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="editor-dialog-overlay" />
        <AlertDialog.Content className="editor-dialog" onEscapeKeyDown={e => { if (busy) e.preventDefault() }}>
          <AlertDialog.Title>从{provider}删除“{target?.note.path?.split('/').pop()}”？</AlertDialog.Title>
          <AlertDialog.Description>
            {vault
              ? `将把该文件移入私有云服务端回收站（.trash），并清理本机草稿。`
              : `将从 ${target?.source.repo}（${target?.source.branch}）删除该文件及本机草稿；历史版本仍保留在 Git 提交记录中，可随时找回。`}
          </AlertDialog.Description>
          {target && error && <p role="alert" className="interaction-error">{error}</p>}
          <div className="form-actions">
            <AlertDialog.Cancel className="paper-button" disabled={busy}>取消</AlertDialog.Cancel>
            <button className="paper-button primary" disabled={busy} onClick={() => void remove()}>
              {busy ? '正在删除…' : '确认删除'}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
