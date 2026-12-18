import { pcNotebook } from '../lib/pcNotebook'
import { copyGuideSessions } from '../lib/guideSessions'
import { noteDate } from '../lib/noteDate'
import { connectorRequest as request } from './connectorRequest'
import { isOfflineApp, LocalNotebook, localProjects } from '../lib/nativeOffline'
import type { Connector, DemoNote } from '../data/demo'

export interface Project { id: string; name: string; kind: 'local' | 'remote'; path?: string; remote_path?: string }
export interface FileNode { name: string; path: string; type: 'dir' | 'file'; ext?: string; mtime?: number; children?: FileNode[] }
export interface SourceState { status: 'loading' | 'ready' | 'error'; message?: string }
export const CLOUD_NOTES_BASE=''
const READABLE = new Set(['.md', '.markdown', '.txt', '.html'])

export function connectorHeaders(connector:Connector):HeadersInit {
  if(connector.type!=='云端目录')return {}
  if(new URL(connectorBase(connector)).protocol!=='https:')throw new Error('云目录必须使用 HTTPS，Token 不会通过明文连接发送。')
  const token=connector.accessToken?.trim()
  if(!token||token.length>256||/\s/.test(token))throw new Error('请填写有效的云目录 Token。')
  return {Authorization:`Bearer ${token}`}
}
function readRequest<T>(connector:Connector,path:string,options:RequestInit={}) {
  return request<T>(connectorBase(connector),path,{...options,headers:{...Object.fromEntries(new Headers(options.headers).entries()),...connectorHeaders(connector)}})
}

export function connectorBase(connector: Pick<Connector, 'address' | 'port'>): string {
  const url = new URL(connector.address || window.location.origin)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('服务地址需要是 HTTP 或 HTTPS 地址。')
  if (connector.port) url.port = connector.port
  url.pathname = url.pathname.replace(/\/+$/, '')
  url.search = ''; url.hash = ''
  return url.toString().replace(/\/+$/, '')
}

export async function listProjects(base = window.location.origin, signal?: AbortSignal,headers:HeadersInit={}): Promise<Project[]> {
  if (isOfflineApp && base === window.location.origin) return localProjects()
  const data = await request<{ projects: Project[] }>(base, '/api/note-projects', { signal,headers })
  if (!Array.isArray(data.projects)) throw new Error('这个地址不是兼容的 CogniHub 连接器。')
  return data.projects
}

export function projectConnector(project: Project): Connector {
  const url = new URL(window.location.origin)
  return { id: `cognihub-${project.id}`, projectId: project.id, name: project.name, type: '本地服务', address: url.origin, port: '', path: project.path ?? project.remote_path ?? '' }
}

export async function resolveProject(connector: Connector, signal?: AbortSignal): Promise<Project> {
  const projects = await listProjects(connectorBase(connector), signal,connectorHeaders(connector))
  const project = projects.find((item) => (pcNotebook && connector.id===pcNotebook.id && connectorBase(connector)===pcNotebook.address && item.id===pcNotebook.projectId) || (item.path ?? item.remote_path ?? '').replace(/\/+$/, '') === connector.path.trim().replace(/\/+$/, ''))
  if (!project) throw new Error('这个目录尚未登记。请在连接器设置中测试并保存。')
  return project
}

export async function testConnector(connector: Connector, signal?: AbortSignal): Promise<string> {
  const base = connectorBase(connector)
  if (isOfflineApp && base === window.location.origin) { const project = await resolveProject(connector, signal); const data = await LocalNotebook.tree({projectId: project.id}); return `本地笔记可访问 · ${flattenTree(data.tree, connector).length} 份笔记` }
  await readRequest<{ status: string }>(connector, '/api/local-connector/health', { signal })
  const projects = await listProjects(base, signal,connectorHeaders(connector))
  const project = projects.find((item) => (pcNotebook && connector.id===pcNotebook.id && connectorBase(connector)===pcNotebook.address && item.id===pcNotebook.projectId) || (item.path ?? item.remote_path ?? '').replace(/\/+$/, '') === connector.path.trim().replace(/\/+$/, ''))
  if (project) {
    const data = await readRequest<{ tree: FileNode }>(connector, `/api/note-projects/${encodeURIComponent(project.id)}/tree`, { signal })
    return `连接成功，目录可访问 · ${flattenTree(data.tree, connector).length} 份笔记`
  }
  if(connector.type==='云端目录')throw new Error('Token 未授权访问这个云目录，请重新选择已授权目录。')
  if (base === window.location.origin || isOfflineApp) {
    await request(base, '/api/circlenote/path-test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: connector.path }), signal })
    return '连接成功，目录可访问。保存后将登记为笔记来源。'
  }
  throw new Error('服务可连接，但这个路径尚未登记；保存配置时将校验并登记目录。')
}

export async function prepareConnector(connector: Connector): Promise<Connector> {
  const base = connectorBase(connector)
  const projects = await listProjects(base,undefined,connectorHeaders(connector))
  let project = projects.find((item) => (item.path ?? item.remote_path ?? '').replace(/\/+$/, '') === connector.path.trim().replace(/\/+$/, ''))
  if (!project && isOfflineApp && base === window.location.origin) throw new Error('请在设置中的“导入文件夹”选择手机笔记。')
  if (!project) {
    if(connector.type==='云端目录')throw new Error('请从 Token 授权的云目录中选择，不支持登记服务器路径。')
    const data = await request<{ project: Project }>(base, '/api/note-projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: projects.some((item) => item.name === connector.name) ? `${connector.name} (${connector.id.slice(-6)})` : connector.name, kind: 'local', path: connector.path }) })
    project = data.project
  }
  const normalized = { ...connector, path: project.path ?? project.remote_path ?? connector.path, projectId: project.id }
  await testConnector(normalized)
  return normalized
}

export function flattenTree(tree: FileNode, connector: Connector): DemoNote[] {
  const notes: DemoNote[] = []
  const walk = (node: FileNode) => {
    if (node.type === 'dir') { node.children?.forEach(walk); return }
    const ext = (node.ext ?? `.${node.name.split('.').pop()}`).toLowerCase()
    if (!READABLE.has(ext)) return
    notes.push({ id: `${connector.id}:${node.path}`, connectorId: connector.id, path: node.path, title: node.name.replace(/\.[^.]+$/, ''), folders: node.path.split('/').slice(0, -1), original: '', updated: noteDate(node.mtime), mtime: node.mtime, ext, real: true })
  }
  walk(tree)
  return notes
}

export async function loadDirectory(connector: Connector, signal?: AbortSignal): Promise<DemoNote[]> {
  const project = await resolveProject(connector, signal)
  if (isOfflineApp && connectorBase(connector) === window.location.origin) {
    const result = await LocalNotebook.tree({projectId: project.id})
    if (result.guideMoves && Object.keys(result.guideMoves).length) copyGuideSessions(localStorage, window.location.origin, connector.id, result.guideMoves)
    return flattenTree(result.tree, connector)
  }
  const data = await readRequest<{ tree: FileNode }>(connector, `/api/note-projects/${encodeURIComponent(project.id)}/tree`, { signal })
  if (!data.tree || data.tree.type !== 'dir') throw new Error('服务未返回有效文件目录。')
  return flattenTree(data.tree, connector)
}

export async function loadFile(connector: Connector, note: DemoNote, signal?: AbortSignal): Promise<DemoNote> {
  const project = await resolveProject(connector, signal)
  if (isOfflineApp && connectorBase(connector) === window.location.origin) { const data = await LocalNotebook.read({projectId: project.id, path: note.path ?? ''}); return {...note, original: data.content, ext: data.ext, mtime: data.mtime, editable: data.editable, projectId: project.id} }
  const data = await readRequest<{ content: string; ext: string; mtime: number; editable?: boolean;assetToken?:string }>(connector, `/api/note-projects/${encodeURIComponent(project.id)}/file?path=${encodeURIComponent(note.path ?? '')}`, { signal })
  if (typeof data.content !== 'string') throw new Error('文件内容读取失败。')
  return { ...note, original: data.content, ext: data.ext, mtime: data.mtime, editable: connector.type==='云端目录'?false:data.editable,assetToken:connector.type==='云端目录'?data.assetToken:undefined, projectId: project.id }
}

/** Use CogniHub's file write contract; the gateway checks the loaded content before writing. */
export async function saveFile(connector: Connector, note: DemoNote, content: string, expectedContent: string, expectedMtime?: number): Promise<{ mtime: number }> {
  if(connector.type==='云端目录')throw new Error('云目录仅供阅读，请将内容保存到本地笔记后编辑。')
  const current = await loadFile(connector, note)
  if (current.original !== expectedContent) throw new Error('文件已在其他地方修改。草稿已保留，请导出草稿后重新读取文件。')
  const project = await resolveProject(connector)
  if (isOfflineApp && connectorBase(connector) === window.location.origin) return LocalNotebook.save({projectId: project.id, path: note.path ?? '', content, expectedContent})
  const saved = await request<{ mtime: number }>(connectorBase(connector), `/api/note-projects/${encodeURIComponent(project.id)}/file`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: note.path, content, expected_content: expectedContent, expected_mtime: expectedMtime ?? current.mtime }),
  })
  if (!Number.isFinite(saved.mtime)) throw new Error('连接器未确认保存结果。草稿已保留，请重新读取文件核对。')
  return saved
}
