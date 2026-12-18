import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ArrowLeft, ChevronRight, Cloud, Folder, Monitor, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { Connector } from '../data/demo'
import type { SourceState } from '../services/connectors'

export default function ConnectorsPage({ connectors, sources, onSave, onRefresh }: { connectors: Connector[]; sources: Record<string, SourceState>; onSave: (next: Connector[]) => boolean; onRefresh: () => void }) {
  const location = useLocation()
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string>(location.state?.notice ?? '')
  return <section className="settings-page">
    <header className="page-header"><Link className="icon-button" to="/settings" aria-label="返回设置"><ArrowLeft size={20} /></Link><h1>连接器管理</h1><div className="reader-tools"><button className="icon-button" onClick={onRefresh} aria-label="刷新连接状态" title="刷新连接状态"><RefreshCw size={20} /></button><Link className="icon-button" to="/settings/connectors/new" aria-label="新增连接器"><Plus size={21} /></Link></div></header>
    <div className="settings-body connectors-body">
      <div className="section-heading"><p className="eyebrow">笔记来源</p><span>{connectors.length} 个来源</span></div>
      <p className="connector-intro">把设备上的文件夹，变成随时可以打开的笔记目录。</p>
      {notice && <p className="status-message status-success" role="status">{notice}</p>}
      <div className="connector-list">{connectors.map((connector) => <article className="connector-card" key={connector.id}>
        <Link className="connector-card-link" to={`/settings/connectors/${encodeURIComponent(connector.id)}/edit`}>
          <div className="connector-card-head"><span className="setting-symbol">{connector.type==='云端目录'?<Cloud size={22}/>:<Monitor size={22} />}</span><div><h2>{connector.name}</h2><span className="connector-state">{sources[connector.id]?.status === 'ready' ? '已连接 · 目录可访问' : sources[connector.id]?.status === 'error' ? '连接失败' : '正在连接…'}</span></div><ChevronRight size={18} /></div>
          <dl><div><dt>服务地址</dt><dd>{connector.address}</dd></div><div><dt><Folder size={12} />笔记文件夹</dt><dd>{connector.path}</dd></div></dl>
        </Link>
        <div className="connector-actions"><span className="mock-tag">{connector.type}</span><Link className="paper-button" to={`/settings/connectors/${encodeURIComponent(connector.id)}/edit`}>查看 / 编辑</Link><button className="icon-button danger-button" onClick={() => setDeleteId(connector.id)} aria-label={`删除 ${connector.name}`}><Trash2 size={15} /></button></div>
        {deleteId === connector.id && <div className="delete-confirm" role="alert"><p>移除「{connector.name}」的配置？设备上的文件不受影响。</p><button className="paper-button danger-button" onClick={() => {
          if (onSave(connectors.filter((item) => item.id !== connector.id))) {
            setDeleteId(null)
            setNotice('连接器配置已移除。')
          }
        }}>移除配置</button><button className="paper-button" onClick={() => setDeleteId(null)}>取消</button></div>}
      </article>)}</div>
      {!connectors.length && <div className="paper-empty"><Monitor size={32} /><h2>连接你的第一台设备</h2><p>从一个笔记文件夹开始。</p></div>}
      <p className="form-hint">移除配置不会删除设备文件，也不会移除 CogniHub 的共享目录登记。</p>
    </div>
  </section>
}
