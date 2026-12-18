import * as Dialog from '@radix-ui/react-dialog'
import { Check, X, Undo2 } from 'lucide-react'
import type { ArtifactLedger, ArtifactVersion } from '../services/artifacts'

export default function ArtifactHistory({ledger,selectedVersion,error,onClose,onSelect,onRollback,onRefresh}: {ledger:ArtifactLedger;selectedVersion?:string;error?:string;onClose:()=>void;onSelect:(id?:string)=>void;onRollback:(version:ArtifactVersion)=>void;onRefresh:()=>void}) {
  return <Dialog.Root open onOpenChange={open=>{if(!open)onClose()}}><Dialog.Portal><Dialog.Overlay className="editor-dialog-overlay"/><Dialog.Content className="artifact-history">
    <header><div><Dialog.Title>历史版本</Dialog.Title><Dialog.Description>点击查看；回退会恢复该版本的内容和批注。</Dialog.Description></div><button className="icon-button" aria-label="关闭历史版本" onClick={onClose}><X size={18}/></button></header>
    {error&&<p role="alert" className="interaction-error">{error}<button className="paper-button" onClick={onRefresh}>重试</button></p>}
    <div className="artifact-history-scroll">
      {ledger.versions.map(version=><div className="artifact-history-row" key={version.id}>
        <button className={`artifact-history-select ${selectedVersion===version.id?'history-selected':''}`} onClick={()=>onSelect(version.id)} aria-label={`查看 V${version.number}`} aria-current={selectedVersion===version.id?'true':undefined}>
          <span><strong>V{version.number}</strong><span>{version.title}</span>{version.id===ledger.currentId&&<small>当前</small>}{selectedVersion===version.id&&<Check size={14}/>}</span>
          <time>{new Date(version.created).toLocaleString('zh-CN')}</time>
        </button>
        {version.id!==ledger.currentId&&<button className="icon-button history-rollback" title={`回退到 V${version.number}`} aria-label={`回退到 V${version.number}`} onClick={()=>onRollback(version)}><Undo2 size={16}/></button>}
      </div>)}
      {!ledger.versions.length&&!error&&<p className="source-path">还没有修改记录。首次修改会保存原文副本。</p>}
    </div>
    <footer><button className="paper-button" onClick={()=>onSelect()}>查看来源原文</button>{ledger.currentId&&selectedVersion!==ledger.currentId&&<button className="paper-button primary" onClick={()=>onSelect(ledger.currentId!)}>返回当前版本</button>}</footer>
  </Dialog.Content></Dialog.Portal></Dialog.Root>
}
