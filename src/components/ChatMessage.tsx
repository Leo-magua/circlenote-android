import { lazy, Suspense } from 'react'
import type { ChatProviderId, ConversationMessage } from '../lib/chatSessions'
const ChatAnswer=lazy(()=>import('./ChatAnswer'))
export default function ChatMessage({message,provider,retry,onSaveHtml}: {message:ConversationMessage;provider:ChatProviderId;retry?:()=>void;onSaveHtml?:(content:string)=>void}) {
  const assistant=message.role==='assistant',streaming=message.state==='streaming'
  const service=(message.provider??provider)==='hermes'?'Hermes':'Codex'
  const status=streaming?'回复中':message.state==='error'?'失败':message.state==='cancelled'?'已停止':message.state==='completed'?'已完成':''
  const created=message.createdAt?new Date(message.createdAt):undefined
  return <article className={`real-message real-message-${message.role}`} aria-label={assistant?`${service} 回答`:'你的消息'}>
    <div className="message-meta"><span>{assistant?service:'你'}</span>{created&&<time dateTime={created.toISOString()} title={created.toLocaleString('zh-CN')}>{created.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time>}{status&&<span className={`message-state message-state-${message.state}`}>{status}</span>}</div>

    <div className={assistant?'chat-answer':'chat-question'}>{assistant?<Suspense fallback={<div className="chat-question">{message.content}</div>}><ChatAnswer content={message.content} streaming={streaming} onSaveHtml={onSaveHtml}/></Suspense>:message.content}
      {streaming&&!message.content&&<span className={message.status?'chat-reading chat-reading-text':'chat-reading'} role="status" aria-label={message.status||'正在回复'}>{message.status||<span aria-hidden="true">•••</span>}</span>}{streaming&&message.content&&<span className="stream-cursor" aria-hidden>▍</span>}
    </div>
    {message.artifactTask?.savedVersionId&&<p className="message-note">{message.artifactTask.mode==='tool'?'已更新文件，修改前内容和批注已备份 ·':'已保存为'} V{message.artifactTask.savedNumber}</p>}
    {message.state==='completed'&&message.artifactTask?.revisionContent&&!message.artifactTask.savedVersionId&&!message.artifactTask.error&&<p className="message-note" role="status">{message.artifactTask.noteId.startsWith('github:')?'已生成修订建议，尚未提交到 GitHub。':'正在备份批注并更新文件…'}</p>}
    {message.artifactTask?.error&&<p className="message-error" role="alert">{message.artifactTask.error}</p>}
    {message.quote&&<details className="message-quote"><summary>引用片段</summary><blockquote>{message.quote}</blockquote></details>}
    {message.error&&<p className="message-error" role="alert">{message.error}{retry&&<button type="button" onClick={retry} title="按当前笔记重新发送这条问题">重试</button>}</p>}
  </article>
}
