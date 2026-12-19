import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { checkUpdates, reportUpdateStatus, supportsUpdates, updater, useUpdateStatus } from '../hooks/useUiUpdates'
import './UiUpdates.css'

export default function UiUpdates() {
  const {status, unavailable} = useUpdateStatus()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [downloading, setDownloading] = useState(false)
  if (!supportsUpdates) return null
  async function github(remove = false) {
    if (remove && !window.confirm('清除更新专用令牌？已连接的 GitHub 目录不受影响。')) return
    setBusy(true)
    setMessage('')
    try {
      const result = await (remove ? updater.forgetGitHub() : updater.connectGitHub())
      if (result.cancelled) return
      reportUpdateStatus(result)
      setMessage(remove ? '已清除更新专用令牌。' : '已验证 GitHub 更新源。')
    } catch (err) { setMessage(err instanceof Error ? err.message : '授权失败，请重试。') }
    finally { setBusy(false) }
  }
  async function install(version:number) {
    setDownloading(true)
    setBusy(true)
    setMessage('')
    try {
      const result = await updater.installApk({version})
      setMessage(result.permission ? '允许此来源后，返回这里再点一次「下载并安装」。' : '请在系统安装器中确认更新。')
    } catch (err) { setMessage(err instanceof Error ? err.message : '安装失败，请重试。') }
    finally { setDownloading(false); setBusy(false) }
  }
  async function check() {
    const next = await checkUpdates()
    if (next.pending || next.failed || next.apkCode) return
    setMessage(!next.configured ? '已检查本机文件。可在更新来源中配置远程更新。'
      : next.apkError ? '已检查界面更新，暂时无法检查安装包。' : '已是最新版本。')
  }
  async function setup(base?:string) {
    setBusy(true)
    setMessage('')
    try {
      const result = base === undefined ? await updater.importPackage() : await updater.setEndpoint({base})
      reportUpdateStatus(result)
      if (base !== undefined) {
        if (result.configured) await check()
        else setMessage('已清空自定义地址。')
      } else if (!result.cancelled && !result.pending) setMessage('该修订已使用或已有更新版本。')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '更新配置失败')
      await updater.status().then(reportUpdateStatus).catch(() => {})
    }
    finally { setBusy(false) }
  }
  async function run(apply: boolean) {
    if (apply && !window.confirm('现在重新打开 CircleNote？请先保存未完成的编辑。')) return
    setBusy(true)
    setMessage('')
    try {
      if (apply) await updater.applyUpdate()
      else await check()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '更新失败，原界面已保留')
      await updater.status().then(reportUpdateStatus).catch(() => {})
    }
    finally { setBusy(false) }
  }
  return <section className="cn-updates" aria-label="应用更新">
    <div><span><strong>应用更新</strong>
      <small>{unavailable ? '无法读取更新状态' : !status ? '检查版本…' : status.active ? '当前修订 '+status.active : '正在使用安装包内置界面'}</small>
    </span>
    {status && <button disabled={busy} onClick={() => void run(false)}>
      <RefreshCw size={14}/>{busy && !downloading ? '检查中…' : '检查更新'}</button>}</div>
    {status && <small>{status.lastSource === 'github' ? 'GitHub' : status.lastSource === 'mirror' ? '自定义更新源'
      : status.cloud ? '阿里云' : status.endpoint ? '自定义更新源' : status.githubCredential ? 'GitHub' : '本机文件'}
      {status.last > 0 && ' · 上次检查 '+new Date(status.last).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small>}
    {status?.cloud && !status.apkCode && !status.pending && !status.apkError &&
      <small>打开应用时自动接收版本通知，无需开启笔记连接。</small>}
    {!!status?.apkCode && <div className="cn-pending"><span>新版本 {status.apkName}
      <small>{(status.apkBytes/1048576).toFixed(1)} MB · 需系统确认</small>
    </span><button disabled={busy} onClick={() => void install(status.apkCode)}>{downloading ? '下载并校验中…' : '下载并安装'}</button></div>}
    {downloading && <small role="status">正在通过网络下载安装包，请保持应用在前台。完成校验后会打开系统安装器。</small>}
    {status?.apkError && <small>暂时无法获取最新安装包信息。</small>}
    {!!status?.active && !status.pending && <small>已验证签名 · 复用 {status.total - status.fetched} 个本地文件，下载 {(status.size / 1024).toFixed(1)} KB。</small>}
    {!!status?.pending && <div className="cn-pending"><span>界面修订 {status.pending} 已就绪
      <small>仅下载 {status.fetched}/{status.total} 个文件 · {(status.size / 1024).toFixed(1)} KB</small>
    </span><button disabled={busy} onClick={() => void run(true)}>立即生效</button></div>}
    {!!status?.failed && !status.pending && <small>修订 {status.failed} 启动失败，已回退至可用版本。</small>}
    {message && (!status?.pending || !!status.apkCode) && <small role="status">{message}</small>}
    {status && <details><summary>更新来源与离线导入</summary>
      {status.cloud && <small>默认通过阿里云检查更新，无需连接笔记或授权 GitHub。</small>}
      {status.githubRepo && <small>备用源 GitHub · {status.githubRepo}，仅需 Contents 读取权限。{status.githubNotice}</small>}
      {status.githubRepo && (!status.githubCredential || status.githubNotice) && <button disabled={busy} onClick={()=>void github()}>连接 GitHub 更新</button>}
      {status.githubCredential && !status.githubNotice && <button disabled={busy} onClick={()=>void github()}>{status.dedicated?'更换更新令牌':'使用单独的只读令牌'}</button>}
      {status.dedicated && <button disabled={busy} onClick={()=>void github(true)}>清除更新专用令牌</button>}
      <small>可指定优先检查的 HTTPS 界面更新地址，留空恢复默认。</small>
      <form key={status.endpoint} onSubmit={event => {
        event.preventDefault()
        void setup(String(new FormData(event.currentTarget).get('base') || ''))
      }}>
        <input type="url" aria-label="更新地址" placeholder="HTTPS 更新地址" name="base" defaultValue={status.endpoint} />
        <button disabled={busy}>保存并检查</button>
      </form>
      <small>只接受 CircleNote 签名的更新。</small>
      <button disabled={busy} onClick={() => void setup()}>导入离线更新包</button>
    </details>}
  </section>
}
