import { createContext, memo, useContext, useMemo, useState } from 'react'
import type { Components } from 'react-markdown'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import DOMPurify from 'dompurify'
import { chatLink, remarkLiteralHtml } from '../lib/chatOutput'
import ChatCopyButton from './ChatCopyButton'
function htmlDocument(code: string) {
  const cleaned=DOMPurify.sanitize(code,{WHOLE_DOCUMENT:true,FORBID_TAGS:['script','iframe','object','embed','base','meta','link','form','input','button'],FORBID_ATTR:['src','srcset','href','action','formaction']})
  const doc=new DOMParser().parseFromString(cleaned,'text/html')
  const policy=doc.createElement('meta');policy.httpEquiv='Content-Security-Policy'
  policy.content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
  const viewport=doc.createElement('meta');viewport.name='viewport';viewport.content='width=device-width, initial-scale=1'
  const style=doc.createElement('style');style.textContent=':where(body){margin:12px;font-family:system-ui,sans-serif;overflow-wrap:anywhere}:where(img,svg){max-width:100%}:where(pre){overflow:auto}'
  doc.head.prepend(policy,viewport,style)
  return '<!doctype html>'+doc.documentElement.outerHTML
}
function CodeBlock({code,language,streaming}: {code:string;language:string;streaming:boolean}) {
  const [preview,setPreview]=useState(false)
  const html=/^(html|htm)$/i.test(language)
  const save=useContext(ArtifactSaveContext)
  const document=useMemo(()=>preview&&!streaming?htmlDocument(code):'', [preview,streaming,code])
  return <div className="chat-code"><div className="chat-code-toolbar"><span>{language||'代码'}</span><span>{html&&!streaming&&<button type="button" onClick={()=>setPreview(v=>!v)} aria-expanded={preview}>{preview?'收起预览':'预览 HTML'}</button>}{html&&!streaming&&save&&<button type="button" onClick={()=>save(code)}>保存产物版本</button>}<ChatCopyButton text={code} label="复制代码"/></span></div>
    <pre><code>{code}</code></pre>{preview&&!streaming&&<iframe title="HTML 片段预览" sandbox="" referrerPolicy="no-referrer" srcDoc={document}/>}</div>
}
const StreamingContext=createContext(false)
const ArtifactSaveContext=createContext<((content:string)=>void)|undefined>(undefined)
const answerComponents:Components={
  pre:({children})=><>{children}</>,code:MarkdownCode,
  table:({children})=><div className="chat-table-scroll" role="region" aria-label="回答表格" tabIndex={0}><table>{children}</table></div>,
  a:({href,children})=><a href={href||undefined} target="_blank" rel="noopener noreferrer">{children}</a>,
  img:({alt})=><span className="chat-image-placeholder">[图片{alt?`：${alt}`:''}]</span>
}
function MarkdownCode({className,children}: React.ComponentProps<'code'>) {
  const streaming=useContext(StreamingContext)
  const code=String(children),language=/language-([^ ]+)/.exec(className??'')?.[1]??''
  return language||code.includes('\n')?<CodeBlock code={code.replace(/\n$/,'')} language={language} streaming={streaming}/>:<code>{children}</code>
}
export default memo(function ChatAnswer({content,streaming,onSaveHtml}: {content:string;streaming:boolean;onSaveHtml?:(content:string)=>void}) {
  return <ArtifactSaveContext.Provider value={onSaveHtml}><StreamingContext.Provider value={streaming}><Markdown remarkPlugins={[remarkGfm,remarkLiteralHtml]} skipHtml urlTransform={chatLink} components={answerComponents}>{content}</Markdown></StreamingContext.Provider></ArtifactSaveContext.Provider>
})
