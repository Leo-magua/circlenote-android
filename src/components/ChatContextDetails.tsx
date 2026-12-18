import type { TurnContextSummary } from '../lib/chatSessions'
export function ChatContextFacts({context}: {context:TurnContextSummary}) {
  return <div className="chat-context-facts">
    <dl><div><dt>当前笔记</dt><dd>{context.note.title}<small>{context.note.path} · {context.note.format}</small></dd></div>
      <div><dt>正文</dt><dd>{context.currentChars.toLocaleString()} 字符{context.currentChars<context.originalChars?'（已截取）':''}</dd></div>
      <div><dt>圈选</dt><dd>{context.quoteChars?`${context.quoteChars.toLocaleString()} 字符`:'未附带'}</dd></div>
      <div><dt>批注</dt><dd>{typeof context.annotationCount==='number'?`${context.annotationCount} 条 / ${context.annotationChars??0} 字符`:'旧记录未保存此项'}{typeof context.annotationTotal==='number'&&context.annotationTotal>(context.annotationCount??0)&&<small>共 {context.annotationTotal} 条，受容量限制仅带入最近部分</small>}{!!context.annotationTruncated&&<small>{context.annotationTruncated} 条长批注已截取</small>}</dd></div>
      <div><dt>历史问答</dt><dd>{context.historyTurns} 轮 / {context.historyMessages} 条消息</dd></div>
      <div><dt>历史笔记</dt><dd>{context.historicalNotes.length?context.historicalNotes.map(({note,chars})=><small key={note.id}>{note.title} · {chars.toLocaleString()} 字符摘录</small>):'未附带'}</dd></div>
    </dl>
    {(context.omittedMessages>0||context.truncatedMessages>0)&&<p>本轮未带入 {context.omittedMessages} 条记录，截取 {context.truncatedMessages} 条长消息。完整记录仍在历史中。</p>}
    <p>仅完整、成功的历史问答会带入；笔记摘录可能只覆盖部分正文。</p>
  </div>
}
export default function ChatContextDetails({context,label}: {context:TurnContextSummary;label?:string}) {
  return <details className="chat-context-details"><summary>{label??`依据 ${context.note.title} · ${context.historyTurns} 轮历史`}</summary><ChatContextFacts context={context}/></details>
}
