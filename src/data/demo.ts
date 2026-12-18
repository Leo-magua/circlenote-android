import { buildSeedBlocks } from './doc'
import type { Block } from '../types'

export interface Connector {
  id: string
  projectId?: string
  name: string
  type: 'WebDAV' | '本地服务' | '云端目录'
  accessToken?: string
  address: string
  port: string
  path: string
}

export const CONNECTORS_KEY = 'circlenote.connectors.v2'
export const DEFAULT_CONNECTORS: Connector[] = [
  { id: 'mac-mini', name: '我的 Mac Mini', type: '本地服务', address: 'http://localhost', port: '8765', path: '/srv/demo/Notes' },
]

export function readConnectors(): Connector[] | null {
  try {
    const saved = localStorage.getItem(CONNECTORS_KEY)
    if (!saved) return null
    const data: unknown = JSON.parse(saved)
    if (Array.isArray(data) && data.every((item) => item &&
      ['id', 'name', 'address', 'port', 'path'].every((key) => typeof item[key] === 'string') &&
      (item.accessToken === undefined || typeof item.accessToken === 'string') &&
      (item.type === 'WebDAV' || item.type === '本地服务' || item.type === '云端目录'))) return data.map(item=>item.name==='手机本地笔记'&&item.path==='CircleNote'?{...item,name:'本地笔记'}:item)
  } catch { /* 损坏或不可用的存储回退到内置演示数据。 */ }
  return null
}

export interface DemoNote {
  github?: import('../hooks/useProjectPages').ProjectRead
  id: string
  connectorId: string
  title: string
  folders: string[]
  original: string
  updated: string
  template?: 'launch' | 'meeting' | 'ideas' | 'weekly'
  mtime?: number
  projectId?: string
  editable?: boolean
  real?: boolean
  path?: string
  ext?: string
  assetToken?: string
}

const templates: Omit<DemoNote, 'id' | 'connectorId'>[] = [
  { title: 'Q3 新品上市方案', folders: ['工作', '星环项目'], template: 'launch', updated: '10 月 12 日', original: '# Q3 新品上市方案\n\n今天和市场组讨论星环耳机的上市。目标 Q3 出货 12 万台。\n\n7 月 1 日开始预热，7 月 21 日全渠道首发，后续持续投放测评内容。\n\n预算：渠道 120 万、内容 68 万、活动 42 万、预留 31 万。\n\n风险：备货不足，竞品同期发新品。突出降噪 -52dB 和续航 40 小时。\n\n待办：确认 KOL 名单，完成直播脚本，召开预算终审会。' },
  { title: '产品评审会议记录', folders: ['工作', '会议记录'], template: 'meeting', updated: '10 月 11 日', original: '# 产品评审会议记录\n\n参与：设计、研发、产品。\n\n讨论折叠态目录导航，展开态同时看目录和笔记。连接器先用 mock 跑通。\n\n本周先完成页面结构，下周讨论语音整理和 AI 版本留存。' },
  { title: '本周工作回顾', folders: ['工作'], template: 'weekly', updated: '10 月 10 日', original: '# 本周工作回顾\n\n完成用户访谈，验证圈选与语音批注原型。\n\n发现：目录导航需要更清晰；原始笔记与 AI 结果需要区分。\n\n下周：补齐四个页面，梳理连接器配置流程。' },
  { title: '灵感收集', folders: ['个人', '随手记'], template: 'ideas', updated: '10 月 9 日', original: '# 灵感收集\n\n让笔记像纸一样自然，用圈选表达意图。\n\n折叠时专注一份内容，展开时自由切换目录。\n\n保留原始表达，也保留每次修改的共识。' },
]

/** 每个连接器的 path 作为目录根；配置变更会即时反映在管理页。 */
export function getDemoNotes(connectors: Connector[]): DemoNote[] {
  return connectors.flatMap((connector) => templates.map((note) => ({
    ...note, id: `${connector.id}:${note.template}`, connectorId: connector.id,
  })))
}

export const DEMO_VERSIONS = [
  { id: 'v3', label: 'V3 · 最新', date: '10 月 12 日', description: '补充细节与行动安排' },
  { id: 'v2', label: 'V2 · 修订稿', date: '10 月 11 日', description: '整理为精简结构' },
  { id: 'v1', label: 'V1 · 初稿', date: '10 月 10 日', description: '首次整理笔记' },
] as const
export type VersionId = typeof DEMO_VERSIONS[number]['id']

export function getVersionBlocks(note: DemoNote, version: VersionId): Block[] {
  let blocks: Block[]
  if (note.template === 'launch') blocks = buildSeedBlocks()
  else blocks = [
    { id: 'b1', type: 'h1', text: note.title },
    ...note.original.split('\n\n').slice(1).map((text, index): Block => ({
      id: `b${index + 2}`, type: 'p', text,
      variants: { concise: text.split('。')[0] + '。', formal: `本次记录：${text}`, detailed: `${text}\n后续将继续收集反馈，明确负责人和完成时间。` },
    })),
  ]
  const style = version === 'v3' ? 'detailed' : version === 'v2' ? 'concise' : null
  return blocks.map((block) => ({ ...block,
    text: style ? block.variants?.[style] ?? block.text : block.text,
    cells: style ? block.cellVariants?.[style] ?? block.cells : block.cells,
  }))
}
