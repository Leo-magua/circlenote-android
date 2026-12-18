import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { checkUpdates, reportUpdateStatus, supportsUpdates, updater, useUpdateStatus } from '../hooks/useUiUpdates'
import './UiUpdates.css'

export default function UiUpdates() {
  const {status, unavailable} = useUpdateStatus()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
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
  async function check() {
    const next = await checkUpdates()
    if (next.pending || next.failed) return
    setMessage(!next.configured ? '仅检查了本机文件，可在更新来源中配置远程更新。'
      : next.lastSource === 'mirror' ? '已检查备用更新源，暂无新版本。' : '已检查 GitHub，暂无新版本。')
  }
  async function setup(base?:string) {
    setBusy(true)
    setMessage('')
    try {
      const result = base === undefined ? await updater.importPackage() : await updater.setEndpoint({base})
      reportUpdateStatus(result)
      if (base !== undefined) {
        if (result.configured) await check()
        else setMessage('已清空备用地址。')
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
  return <section className="cn-updates" aria-label="界面更新">
    <div><span><strong>界面更新</strong>
      <small>{unavailable ? '无法读取更新状态' : !status ? '检查版本…' : status.active ? '当前修订 '+status.active : '正在使用安装包内置界面'}</small>
    </span>
    {status && <button disabled={busy} onClick={() => void run(false)}>
      <RefreshCw size={14}/>{busy ? '检查中…' : '检查更新'}</button>}</div>
    {status?.githubRepo && <small>GitHub · {status.githubRepo}
      {status.last > 0 && <br/>}
      {status.last > 0 && (status.lastSource === 'mirror' ? '备用源检查于 ' : '上次检查 ' )+new Date(status.last).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small>}
    {status?.githubRepo && <small>{status.githubNotice || (status.lastSource === 'github' ? '已连接 GitHub，自动下载界面更新。' : '将尝试使用已有 GitHub 授权。')}</small>}
    {status?.lastSource === 'mirror' && status.githubNotice && <small>上次使用备用源。连接 GitHub 后可直接通过互联网更新。</small>}
    {!!status?.active && !status.pending && <small>已校验并应用修订 {status.active}，上次更新下载了 {status.fetched} 个文件，共 {(status.size / 1024).toFixed(1)} KB。</small>}
    {status?.githubRepo && (!status.githubCredential || status.githubNotice) && <button disabled={busy} onClick={()=>void github()}>连接 GitHub 更新</button>}
    {!!status?.pending && <div className="cn-pending"><span>修订 {status.pending} 已下载
      <small>更新 {status.fetched}/{status.total} 个文件 · {(status.size / 1024).toFixed(1)} KB</small>
    </span><button disabled={busy} onClick={() => void run(true)}>立即生效</button></div>}
    {!!status?.failed && !status.pending && <small>修订 {status.failed} 启动失败，已回退至可用版本。</small>}
    {status && <details><summary>更新来源与离线导入</summary>
      {status.githubRepo && <small>仅需更新仓库的 Contents 读取权限。专用令牌仅在手机加密保存。</small>}
      {status.githubCredential && !status.githubNotice && <button disabled={busy} onClick={()=>void github()}>{status.dedicated?'更换更新令牌':'使用单独的只读令牌'}</button>}
      {status.dedicated && <button disabled={busy} onClick={()=>void github(true)}>清除更新专用令牌</button>}
      <small>可填写提供签名更新的 HTTPS 服务地址。</small>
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
    {message && !status?.pending && <small role="status">{message}</small>}
  </section>
}
