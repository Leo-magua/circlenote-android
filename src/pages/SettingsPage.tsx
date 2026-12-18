import UiUpdates from '../components/UiUpdates'
import GitHubSettings from '../components/GitHubSettings'
import { pcBase, pcNotebook, inPhoneArchive, switchNotebook } from '../lib/pcNotebook'
import VoiceInputSettings from '../components/VoiceInputSettings'
import AgentSettings from '../components/AgentSettings'
import SelectionSettings from '../components/SelectionSettings'
import {isHermesApp} from '../lib/embeddedHermes'
import HermesSettings from '../components/HermesSettings'
import AiServiceSettings from '../components/AiServiceSettings'
import CloudVoiceSettings from '../components/CloudVoiceSettings'
import { isCloudVoiceApp } from '../lib/cloudVoice'
import { OfflineFolderImport } from '../components/OfflineNotebookTools'
import type { Connector } from '../data/demo'
import { isOfflineApp } from '../lib/nativeOffline'
import { ArrowLeft, ChevronRight, Plug } from 'lucide-react'
import { Link } from 'react-router'

export default function SettingsPage({ connectors,onSave,onRefresh }: {connectors:Connector[];onSave:(next:Connector[])=>boolean;onRefresh:()=>void}) {
  return <section className="settings-page">
    <header className="page-header"><Link className="icon-button" to="/" aria-label="返回笔记管理页"><ArrowLeft size={20} /></Link><h1>设置</h1></header>
    <div className="settings-body"><div className="settings-brand"><span className="stage-logo" /><h2>CircleNote</h2><p>让想法与 AI，一步步达成共识。</p></div><p className="eyebrow">应用配置</p>
      {isHermesApp && <UiUpdates/>}
      {isHermesApp && <GitHubSettings/>}
      {pcBase && <button className="settings-row" onClick={switchNotebook}><span><strong>{inPhoneArchive ? '返回电脑项目' : '查看手机旧笔记'}</strong><small>{inPhoneArchive ? '打开电脑上的项目原件' : '打开此设备之前保存的内容'}</small></span><ChevronRight size={18}/></button>}
      {!pcNotebook && <Link className="settings-row"  to="/settings/connectors"><span className="setting-symbol"><Plug size={23} /></span><span><strong>连接器管理</strong><small>管理设备、地址与笔记文件路径</small></span><span className="setting-count">{connectors.length}</span><ChevronRight size={18} /></Link>}
      <SelectionSettings/>
      <VoiceInputSettings/>
      {isOfflineApp&&!pcNotebook&&<OfflineFolderImport connectors={connectors} onSave={onSave} onRefresh={onRefresh}/>}
      <AgentSettings/>
      {isHermesApp && <HermesSettings/>}
      {isOfflineApp && !isHermesApp && <AiServiceSettings connectors={connectors}/>}
      {isCloudVoiceApp && <CloudVoiceSettings/>}
      {isOfflineApp && !isCloudVoiceApp && <p className="source-path">离线语音：CogniHub 同款 sherpa-onnx + SenseVoice int8。首次识别需要加载模型；录音不上传。Hermes / Codex 通过上方 AI 服务连接访问 Mac Mini。</p>}
      <div className="settings-placeholder"><span>更多设置</span><p>后续配置项将在这里扩展</p></div>
      <p className="demo-footnote">{isHermesApp ? 'CircleNote Android · 0.1.23' : isCloudVoiceApp ? 'CircleNote 云语音 · 0.3.4' : isOfflineApp ? 'CircleNote 离线 · 0.2.4' : 'CircleNote · 页面结构预览'}<br />{isHermesApp ? '本地笔记可断网使用；内置 Hermes 通过云模型 Key 运行，语音和推理需联网。' : isCloudVoiceApp ? '本地笔记可断网使用；语音与远程 AI 需联网。' : isOfflineApp ? '页面与 ASR 已内置，本地笔记可断网使用；远程来源需要联网。卸载前请导出本地数据。' : '连接器配置保存在当前浏览器'}</p>
    </div>
  </section>
}
