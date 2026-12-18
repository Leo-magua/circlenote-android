import { isOfflineApp } from '../lib/nativeOffline'
import { remoteServiceError } from '../services/connectorRequest'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeft, CheckCircle2, LoaderCircle, XCircle } from 'lucide-react'
import type { Connector } from '../data/demo'
import { CLOUD_NOTES_BASE,connectorHeaders,connectorBase, listProjects, prepareConnector, testConnector } from '../services/connectors'
import type { Project } from '../services/connectors'

type EditorProps = { connectors: Connector[]; onSave: (next: Connector[]) => boolean }
type TestState = { status: 'idle' | 'testing' | 'success' | 'failure'; message: string }
const idle: TestState = { status: 'idle', message: '' }
const emptyForm = (): Connector => ({ id: '', name: '', type: '本地服务', address: isOfflineApp ? '' : window.location.origin, port: '', path: '' })
function validationError(form: Connector): string | null {
  if (!form.name.trim() || !form.address.trim() || (!form.path.trim()&&form.type!=='云端目录')) return '请填写名称、服务地址和笔记文件夹。'
  try { const error = remoteServiceError(connectorBase(form)); if (error) return error } catch (error) { return error instanceof Error ? error.message : '服务地址无效。' }
  if(form.type==='云端目录'){try{connectorHeaders(form)}catch(error){return error instanceof Error?error.message:'Token 无效。'};return form.path?null:'请先填写 Token，并选择一个已授权目录。'}
  if (form.type !== '本地服务') return '当前支持兼容 CogniHub 的本地连接器。'
  if (!form.path.startsWith('/') && !(isOfflineApp && connectorBase(form) === window.location.origin)) return '文件夹需要是设备上的绝对路径。'
  return null
}
function newId() { return `connector-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (item) => item.toString(16).padStart(2, '0')).join('')}` }

export default function ConnectorEditorPage(props: EditorProps) {
  const { connectorId } = useParams()
  return <ConnectorEditor key={connectorId ?? 'new'} {...props} connectorId={connectorId} />
}
function ConnectorEditor({ connectors, onSave, connectorId }: EditorProps & { connectorId?: string }) {
  const navigate = useNavigate()
  const existing = connectors.find((connector) => connector.id === connectorId)
  const [form, setForm] = useState<Connector | null>(() => connectorId ? existing ? { ...existing } : null : emptyForm())
  const [error, setError] = useState('')
  const [test, setTest] = useState<TestState>(idle)
  const [saving, setSaving] = useState(false)
  const [projects, setProjects] = useState<Project[]>([])
  const [projectError, setProjectError] = useState('')
  const [projectsLoading, setProjectsLoading] = useState(false)
  let base = ''
  try { if (form?.address.trim()) base = connectorBase(form) } catch { /* Keep incomplete addresses editable. */ }
  const cloud=form?.type==='云端目录',accessToken=form?.accessToken??''
  const localNotebook = isOfflineApp && base === window.location.origin
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setProjects([]); setProjectError('')
      if (!base || (isOfflineApp && !localNotebook && !cloud) || (cloud&&!accessToken.trim())) { setProjectsLoading(false); return }
      setProjectsLoading(true)
      let headers:HeadersInit={}
      try{if(cloud)headers=connectorHeaders({type:'云端目录',address:base,accessToken} as Connector)}catch(reason){setProjectsLoading(false);setProjectError(reason instanceof Error?reason.message:'Token 无效。');return}
      listProjects(base, controller.signal,headers).then(result => {
        if (!controller.signal.aborted){setProjects(result);if(cloud&&result.length===1)setForm(previous=>previous&&!result.some(p=>p.path===previous.path)?{...previous,path:result[0].path??''}:previous)}
      }).catch(reason => {
        if (!controller.signal.aborted) setProjectError(reason instanceof Error ? reason.message : '无法读取服务目录。')
      }).finally(() => { if (!controller.signal.aborted) setProjectsLoading(false) })
    }, 400)
    return () => { clearTimeout(timer); controller.abort() }
  }, [base, localNotebook,cloud,accessToken])
  useEffect(() => () => abortRef.current?.abort(), [])
  const change = (key: keyof Connector, value: string) => {
    abortRef.current?.abort(); setTest(idle); setError('')
    if (key === 'address' || key === 'port' || key==='accessToken' || key==='type') { setProjects([]); setProjectError(''); setProjectsLoading(false) }
    setForm((previous) => previous ? { ...previous, [key]: value, ...(key === 'address' ? { port: '',...(previous.type==='云端目录'?{accessToken:''}:{}) } : {}),...(key==='type'?{path:'',accessToken:''}: {}) } : null)
  }
  const testConnection = async () => {
    if (!form) return
    const invalid = validationError(form)
    if (invalid) { setError(invalid); return }
    abortRef.current?.abort()
    const controller = new AbortController(); abortRef.current = controller
    setError(''); setTest({ status: 'testing', message: '正在检测服务与文件夹…' })
    try {
      const message = await testConnector(form, controller.signal)
      if (!controller.signal.aborted) setTest({ status: 'success', message })
    } catch (reason) {
      if (!controller.signal.aborted) setTest({ status: 'failure', message: reason instanceof Error ? reason.message : '连接失败。' })
    }
  }
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!form || saving) return
    const invalid = validationError(form)
    if (invalid) { setError(invalid); return }
    setSaving(true); setError('')
    try {
      const saved = await prepareConnector({ ...form, id: form.id || newId(), name: form.name.trim(), address: connectorBase(form), port: '', path: form.path.trim(),accessToken:cloud?form.accessToken?.trim():undefined })
      const next = form.id ? connectors.map((connector) => connector.id === form.id ? saved : connector) : [...connectors, saved]
      if (onSave(next)) navigate('/settings/connectors', { state: { notice: '连接器已保存，真实文件目录已接入。' } })
    } catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败。') }
    finally { setSaving(false) }
  }
  if (!form) return <section className="settings-page"><header className="page-header"><Link className="icon-button" to="/settings/connectors" aria-label="返回连接器管理"><ArrowLeft size={20} /></Link><h1>连接器不存在</h1></header><div className="paper-empty"><Link className="paper-button" to="/settings/connectors">返回连接器管理</Link></div></section>
  return <section className="settings-page">
    <header className="page-header"><Link className="icon-button" to="/settings/connectors" aria-label="返回连接器管理"><ArrowLeft size={20} /></Link><h1>{form.id ? '编辑连接器' : '新增连接器'}</h1></header>
    <div className="settings-body connector-editor-body">
      <p className="connector-intro">{isOfflineApp ? '远程来源由你填写名称、服务地址和电脑上的目录路径；手机本地笔记独立保存，文件夹从设置页导入。' : '通过 CogniHub 连接器，读取设备上的真实笔记文件夹。'}</p>
      <form className="connector-form" onSubmit={save}>
        <fieldset disabled={saving} className="connector-fields">
          <label>名称<input autoFocus required value={form.name} onChange={(event) => change('name', event.target.value)} placeholder="例如：我的笔记" /></label>
          <label>笔记位置<select aria-label="笔记位置" value={cloud?'cloud':localNotebook?'phone':'remote'} onChange={event=>{
            const value=event.target.value
            change('type',value==='cloud'?'云端目录':'本地服务');change('address',value==='cloud'?CLOUD_NOTES_BASE:value==='phone'?window.location.origin:'');change('path','')
            if(value==='cloud'&&!form.name)change('name','云端笔记')
          }}><option value="remote">Mac Mini / 远程服务</option><option value="cloud">云端目录 · Token 连接</option>{isOfflineApp&&<option value="phone">手机本地</option>}</select></label>
          <label>服务地址<input required type="url" readOnly={localNotebook} value={form.address} onChange={(event) => change('address', event.target.value)} placeholder={isOfflineApp ? "https://你的服务地址" : "http://设备地址:8765"} /></label>
          <p className="form-hint">{cloud?'使用 HTTPS 云目录，无需 Tailscale；只显示 Token 授权的内容。':isOfflineApp ? localNotebook ? '应用内本地存储，不需要连接服务器。' : '填写手机可访问的 CircleNote 服务地址及端口，支持自定义 HTTPS 服务。电脑与服务需在线，不要填写手机的 localhost。' : '默认地址通过当前页面连接本机 CogniHub 服务，手机不用填写 localhost。'}</p>
          {cloud&&<label>访问 Token<input type="password" aria-label="访问 Token" autoComplete="off" autoCapitalize="none" spellCheck={false} value={accessToken} onChange={event=>change('accessToken',event.target.value)} placeholder="粘贴云目录访问 Token"/><span className="form-hint">仅保存在此应用；不会随 APK 分享。云目录只读，批注保存在此设备。</span></label>}
          {(!isOfflineApp || localNotebook || cloud) && projectsLoading && <p className="form-hint" role="status">正在读取服务目录…</p>}
          {(!isOfflineApp || localNotebook || cloud) && projectError && <p className="status-message status-failure" role="alert">{projectError}</p>}
          {(!isOfflineApp || localNotebook || cloud) && projects.length > 0 && <label>{cloud?'已授权目录':'已登记目录'}<select aria-label={cloud?'已授权目录':'已登记目录'} value={!projectsLoading && projects.some((project) => (project.path ?? project.remote_path) === form.path) ? form.path : ''} onChange={(event) => { if (event.target.value) change('path', event.target.value) }}><option value="">选择一个已登记文件夹</option>{projects.map((project) => <option key={project.id} value={project.path ?? project.remote_path}>{project.name} · {project.path ?? project.remote_path}</option>)}</select></label>}
          {!cloud&&<label>笔记文件夹<input required value={form.path} onChange={(event) => change('path', event.target.value)} placeholder={localNotebook ? '选择已登记的本地笔记本' : '/电脑上的绝对路径/笔记文件夹'} /></label>}
          <p className="form-hint">{cloud?'粘贴 Token 后选择已授权目录，再点击测试并保存。云端内容更新后，在文件目录点击刷新即可看到。':localNotebook ? '选择本应用的本地笔记本，手机文件夹请从设置导入。' : '填写服务所在电脑上的绝对路径，不需要预先登记。测试只检查可访问性，保存时接入此目录；读取 HTML、Markdown 和文本。'}</p>
          {error && <p className="status-message status-failure" role="alert">{error}</p>}
          {test.status !== 'idle' && <p className={`status-message status-${test.status}`} role="status">{test.status === 'testing' ? <LoaderCircle className="spin" size={16} /> : test.status === 'success' ? <CheckCircle2 size={16} /> : <XCircle size={16} />}{test.message}</p>}
          <div className="form-actions"><button type="button" className="paper-button" disabled={test.status === 'testing'} onClick={testConnection}>测试连接</button><button type="button" className="paper-button" onClick={() => navigate('/settings/connectors')}>取消</button><button type="submit" className="paper-button primary-button">{saving ? '保存中…' : '保存'}</button></div>
        </fieldset>
      </form>
    </div>
  </section>
}
