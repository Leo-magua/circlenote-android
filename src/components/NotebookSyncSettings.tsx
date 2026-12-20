import { useEffect, useState } from 'react'
import { Cloud, Github, RefreshCw } from 'lucide-react'
import { notebookSync, type NotebookSyncStatus } from '../hooks/useNotebookSync'
import {
  cloudProviderLabel,
  normalizeVaultEndpointInput,
  parseGitHubRepoInput,
  type CloudProvider,
} from '../lib/githubDirectory'
import './GitHubSettings.css'

export default function NotebookSyncSettings({ onSynced }: { onSynced?: () => void }) {
  const [status, setStatus] = useState<NotebookSyncStatus | null>(null)
  const [editing, setEditing] = useState(false)
  const [provider, setProvider] = useState<CloudProvider>('vault')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    void notebookSync.status().then(st => {
      setStatus(st)
      if (st.provider) setProvider(st.provider)
    }).catch(() => {})
  }, [])

  async function run(task: () => Promise<NotebookSyncStatus>, notice = '') {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const next = await task()
      setStatus(next)
      setEditing(false)
      if (notice) setMessage(notice)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '操作失败，本机笔记不受影响。')
    } finally {
      setBusy(false)
    }
  }

  async function syncNow() {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const report = await notebookSync.syncNow({ force: true })
      if (report.status) setStatus(report.status)
      if (report.localChanged) onSynced?.()
      if (report.errors.length) {
        setMessage(`部分文件未同步：${report.errors[0]}`)
      } else if (report.conflicts.length) {
        setMessage(`同步完成，已保留 ${report.conflicts.length} 份冲突副本避免覆盖。`)
      } else if (report.changed) {
        setMessage(`已双向同步（上传 ${report.pushed} · 更新 ${report.pulled}）。`)
      } else {
        setMessage('已是最新状态。')
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '同步失败，本机修改已保留。')
    } finally {
      setBusy(false)
    }
  }

  const label = cloudProviderLabel(status?.provider)
  const isVault = status?.provider === 'vault'
  const desc = !status?.configured
    ? ''
    : isVault
      ? `${status.endpoint?.replace(/^https:\/\//i, '') || ''} / ${status.folder || '全库'}`
      : `${status.repo || ''} · ${status.branch || 'main'} / ${status.folder || '根目录'}`

  return (
    <section className="gh-settings" aria-label="主笔记云端同步">
      <header>
        <Cloud size={18} />
        <strong>主笔记云端同步</strong>
        {!editing && !status?.configured && (
          <button disabled={busy} onClick={() => { setProvider('vault'); setEditing(true); setMessage('') }}>
            开启同步
          </button>
        )}
      </header>
      {!editing && !status?.configured && (
        <small>
          手机始终只有一个笔记目录：本地保存、离线可编辑，联网后自动与阿里云 Vault 或 GitHub 私人仓双向同步，Mac / Windows / Agent 随时访问同一份笔记。
        </small>
      )}
      {!editing && status?.configured && (
        <div className="gh-source">
          <div>
            {isVault ? <Cloud size={15} /> : <Github size={15} />}
            <b>{status.label || (isVault ? '私有云 Vault' : 'GitHub 私人仓')}</b>
            <span>{label} · {status.connected ? '双向同步已开启' : '未连接令牌'}</span>
          </div>
          <small>
            {desc}{status.headSha ? ` · ${status.headSha.slice(0, 7)}` : ''}
            {status.lastSummary ? ` · ${status.lastSummary}` : ''}
          </small>
          <div className="gh-actions">
            {status.connected ? (
              <button className="gh-connect" disabled={busy} onClick={() => void syncNow()}>
                <RefreshCw size={14} />立即双向同步
              </button>
            ) : (
              <button
                className="gh-connect"
                disabled={busy}
                onClick={() => void run(async () => {
                  const res = await notebookSync.connect()
                  if (res.report?.localChanged) onSynced?.()
                  return res
                }, '已连接并完成首次双向同步。')}
              >
                连接{label}令牌
              </button>
            )}
            {status.connected && (
              <button
                disabled={busy}
                onClick={() => void run(async () => {
                  const res = await notebookSync.connect()
                  if (res.report?.localChanged) onSynced?.()
                  return res
                }, '已更新同步令牌。')}
              >
                更换令牌
              </button>
            )}
            <button disabled={busy} onClick={() => { setProvider(status.provider ?? 'vault'); setEditing(true); setMessage('') }}>
              切换 / 编辑
            </button>
            <button
              disabled={busy}
              onClick={() => {
                if (window.confirm('关闭主笔记云端同步？将清除本机同步令牌，但保留所有手机本地笔记和云端文件。')) {
                  void run(() => notebookSync.disconnect({ remove: true }), '已关闭云端同步，本地笔记完整保留。')
                }
              }}
            >
              关闭同步
            </button>
          </div>
        </div>
      )}
      {editing && (
        <form
          onSubmit={event => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const field = (key: string) => String(form.get(key) || '').trim()
            const folder = field('folder').replace(/^\/+|\/+$/g, '')
            if (provider === 'vault') {
              const endpoint = normalizeVaultEndpointInput(field('endpoint'))
              const nextLabel = field('label') || '私有云 Vault'
              void run(() => notebookSync.configure({ provider: 'vault', endpoint, folder, label: nextLabel }), '配置已保存，请点击连接令牌。')
            } else {
              const repo = parseGitHubRepoInput(field('repo'))
              const branch = field('branch') || 'main'
              const nextLabel = field('label') || repo.split('/').pop() || 'GitHub 同步'
              void run(() => notebookSync.configure({ provider: 'github', repo, branch, folder, label: nextLabel }), '配置已保存，请点击连接令牌。')
            }
          }}
        >
          <div className="gh-provider-tabs" role="tablist" aria-label="同步后端">
            <button
              type="button"
              role="tab"
              aria-selected={provider === 'vault'}
              className={provider === 'vault' ? 'gh-tab-active' : ''}
              onClick={() => { setProvider('vault'); setMessage('') }}
            >
              <Cloud size={14} />自托管 Vault（推荐）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={provider === 'github'}
              className={provider === 'github' ? 'gh-tab-active' : ''}
              onClick={() => { setProvider('github'); setMessage('') }}
            >
              <Github size={14} />GitHub 私人仓
            </button>
          </div>
          {provider === 'vault' ? (
            <>
              <label>
                服务地址
                <input
                  name="endpoint"
                  required
                  defaultValue={status?.provider === 'vault' ? status.endpoint : ''}
                  placeholder="https://你的域名/circlenote-vault"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </label>
              <label>
                名称
                <input name="label" maxLength={80} defaultValue={status?.provider === 'vault' ? status.label : ''} placeholder="默认：私有云 Vault" />
              </label>
              <label>
                子目录
                <input name="folder" defaultValue={status?.provider === 'vault' ? status.folder : ''} placeholder="留空同步整个 Vault" autoCapitalize="none" spellCheck={false} />
              </label>
            </>
          ) : (
            <>
              <label>
                仓库
                <input
                  name="repo"
                  required
                  defaultValue={status?.provider === 'github' ? status.repo : ''}
                  placeholder="所有者/私人仓库名 或 链接"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </label>
              <label>
                名称
                <input name="label" maxLength={80} defaultValue={status?.provider === 'github' ? status.label : ''} placeholder="默认使用仓库名" />
              </label>
              <label>
                分支
                <input name="branch" required defaultValue={status?.provider === 'github' ? (status.branch || 'main') : 'main'} autoCapitalize="none" spellCheck={false} />
              </label>
              <label>
                子目录
                <input name="folder" defaultValue={status?.provider === 'github' ? status.folder : ''} placeholder="留空同步整个仓库" autoCapitalize="none" spellCheck={false} />
              </label>
            </>
          )}
          <small>
            主笔记本地文件与云端自动双向同步（支持增量索引、离线排队补传、批注同步与冲突副本保护，绝不静默覆盖）。
          </small>
          <div className="gh-actions">
            <button disabled={busy} className="gh-connect">保存同步配置</button>
            <button type="button" disabled={busy} onClick={() => { setEditing(false); setMessage('') }}>取消</button>
          </div>
        </form>
      )}
      {(message || status?.lastError) && (
        <small role={status?.lastError && !message ? 'alert' : 'status'}>
          {message || status?.lastError}
        </small>
      )}
      {busy && <small role="status">正在同步主笔记…</small>}
    </section>
  )
}
