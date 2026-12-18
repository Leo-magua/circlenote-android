import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import DOMPurify from 'dompurify'
import { findQuoteRange } from './annotationPin.ts'
import type { NoteAnnotation } from './noteAnnotations.ts'

const PdfExport = registerPlugin<{ print(args:{ name:string; html:string }):Promise<{ opened:boolean }> }>('PdfExport')
const MAX_BYTES = 24 * 1024 * 1024
const escape = (value:string) => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
export const pdfFileName = (title:string) => (Array.from(title).map(c=>c.charCodeAt(0)<32?'-':c).join('').replace(/[\\/:*?"<>|]/g,'-').replace(/\.(html?|md|markdown|txt)$/i,'').trim().slice(0,100)||'笔记')+'-批注.pdf'

/** Use text anchors, rather than screen coordinates, so references survive paper reflow. */
export function markPdfQuote(root:HTMLElement,quote:string,number:number):boolean {
  const range=findQuoteRange(root,quote)
  if(!range)return false
  const nodes:Text[]=[],walker=root.ownerDocument.createTreeWalker(root,4)
  let node:Node|null
  while((node=walker.nextNode()))if(range.intersectsNode(node))nodes.push(node as Text)
  let first=true
  for(const text of nodes){
    const start=text===range.startContainer?range.startOffset:0,end=text===range.endContainer?range.endOffset:text.length
    if(end<=start)continue
    const slice=text.splitText(start);slice.splitText(end-start)
    const mark=root.ownerDocument.createElement('mark');mark.className='cn-pdf-mark';slice.replaceWith(mark);mark.append(slice)
    if(first){const label=root.ownerDocument.createElement('sup');label.className='cn-pdf-number';label.textContent=`[${number}]`;mark.before(label);first=false}
  }
  return true
}

async function fetchImage(url:string):Promise<string> {
  const parsed=new URL(url,window.location.href)
  if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)throw new Error('图片地址不可导出')
  if(Capacitor.getPlatform()==='android'&&parsed.origin!==window.location.origin){
    const response=await CapacitorHttp.get({url:parsed.href,responseType:'arraybuffer',connectTimeout:15000,readTimeout:15000,disableRedirects:true})
    if(response.status!==200||typeof response.data!=='string'||response.data.length>12*1024*1024)throw new Error('图片无法读取或过大')
    const header=Object.entries(response.headers).find(([key])=>key.toLowerCase()==='content-type')?.[1]??''
    if(!/^image\/(png|jpeg|gif|webp|svg\+xml)(?:;|$)/i.test(header))throw new Error('图片格式不支持')
    return `data:${header.split(';')[0]};base64,${response.data}`
  }
  const response=await fetch(parsed.href,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!response.ok)throw new Error('图片无法读取')
  const blob=await response.blob()
  if(blob.size>8*1024*1024||!/^image\/(png|jpeg|gif|webp|svg\+xml)$/i.test(blob.type))throw new Error('图片格式不支持或过大')
  return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('图片读取失败'));reader.readAsDataURL(blob)})
}

async function rasterImage(image:HTMLImageElement):Promise<string>{
  function draw(source:HTMLImageElement){
    if(!source.complete||!source.naturalWidth||!source.naturalHeight)throw new Error('图片未加载')
    const ratio=Math.min(1,2400/Math.max(source.naturalWidth,source.naturalHeight))
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(source.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(source.naturalHeight*ratio))
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('图片处理不可用')
    ctx.drawImage(source,0,0,canvas.width,canvas.height)
    return canvas.toDataURL('image/png')
  }
  try{return draw(image)}catch{/* Cross-origin or lazy images need an embedded copy. */}
  const src=image.getAttribute('src')??''
  const data=/^data:image\/(png|jpeg|gif|webp);base64,/i.test(src)?src:await fetchImage(src)
  return new Promise((resolve,reject)=>{
    const copy=new Image(),timer=setTimeout(()=>reject(new Error('图片处理超时')),15000)
    copy.onload=()=>{clearTimeout(timer);try{resolve(draw(copy))}catch{reject(new Error('图片处理失败'))}}
    copy.onerror=()=>{clearTimeout(timer);reject(new Error('图片处理失败'))};copy.src=data
  })
}

/** A self-contained, inert reading copy. No source URLs, credentials, scripts or chat history. */
export async function buildNotePdfHtml({title,root,annotations,output='pdf'}:{title:string;root:HTMLElement;annotations:NoteAnnotation[];output?:'pdf'|'html'}):Promise<string>{
  const doc=document.implementation.createHTMLDocument(''),body=doc.body
  body.innerHTML=DOMPurify.sanitize(root.innerHTML,{FORBID_TAGS:['script','style','iframe','object','embed','base','meta','link','form','input','button','textarea','select','audio','video','canvas','nav'],FORBID_ATTR:['srcset','action','formaction','poster']})
  body.querySelectorAll('[hidden],[aria-hidden="true"]').forEach(el=>el.remove())
  const originals=Array.from(root.querySelectorAll('img')),images=Array.from(body.querySelectorAll('img'))
  for(let i=0;i<images.length;i++){
    const image=images[i],original=originals.find(el=>el.getAttribute('src')===image.getAttribute('src'))
    if(!original||!image.getAttribute('src'))throw new Error(`第 ${i+1} 张图片地址不可用，文件未导出。`)
    try{image.src=await rasterImage(original)}catch{throw new Error(`第 ${i+1} 张图片未能嵌入，请确认图片已加载、网络可用后重试。文件未导出。`)}
    image.removeAttribute('loading');image.removeAttribute('width');image.removeAttribute('height')
  }
  body.querySelectorAll('*').forEach(el=>{
    // Keep SVG geometry/presentation; discard page layout and interactive attributes.
    const svg=el.namespaceURI==='http://www.w3.org/2000/svg'
    for(const attr of Array.from(el.attributes))if(!(el.tagName==='IMG'&&['src','alt'].includes(attr.name))&&!(svg&&!/^(on|href|xlink:href)/i.test(attr.name)))el.removeAttribute(attr.name)
    if(svg){el.removeAttribute('style');el.removeAttribute('class')}
  })
  body.querySelectorAll('svg image,svg foreignObject').forEach(el=>el.remove())
  const found=annotations.map((a,i)=>markPdfQuote(body,a.quote,i+1))
  const notes=annotations.map((a,i)=>`<section class="cn-pdf-entry"><h3>[${i+1}] 批注${found[i]?'':' · 正文引用未定位'}</h3><blockquote>${escape(a.quote)}</blockquote><p>${escape(a.text||'（尚未填写意见）').replaceAll('\n','<br>')}</p></section>`).join('')
  const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"><title>${escape(output==='html'?title:pdfFileName(title))}</title><style>
  @page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;color:#24272c;background:white;font:12pt/1.65 system-ui,sans-serif;overflow-wrap:anywhere}h1{font-size:23pt;line-height:1.3;margin:0 0 10pt}h2{font-size:18pt;margin:20pt 0 8pt}h3{font-size:14pt;margin:14pt 0 6pt}p{margin:7pt 0}img,svg{max-width:100%;height:auto;break-inside:avoid}table{width:100%;border-collapse:collapse;font-size:10pt}th,td{border:1px solid #cbd0d8;padding:5pt;vertical-align:top}pre{white-space:pre-wrap;font:10pt/1.5 monospace;background:#f4f5f7;padding:8pt}blockquote{margin:6pt 0;padding:5pt 10pt;border-left:3pt solid #a4adba;color:#424b58}h1,h2,h3{break-after:avoid}li{margin:3pt 0}.cn-pdf-meta{font-size:10pt;color:#667085;margin-bottom:18pt}.cn-pdf-mark{background:#fff0a8;color:inherit;-webkit-print-color-adjust:exact;print-color-adjust:exact}.cn-pdf-number{color:#965208;font-weight:700;font-size:9pt}.cn-pdf-annotations{break-before:page}.cn-pdf-entry{margin-bottom:18pt;border-bottom:1px solid #e2e5ea;padding-bottom:10pt}.cn-pdf-entry blockquote{white-space:pre-wrap}.cn-pdf-source>h1:first-child{font-size:19pt}
  ${output==='html'?'body{max-width:1040px;margin:auto;padding:28px 22px;font-size:16px}.cn-pdf-annotations{break-before:auto;border-top:1px solid #cbd0d8;margin-top:32px}table{font-size:inherit}pre{overflow:auto}':''}
  </style></head><body><h1>${escape(title)}</h1><p class="cn-pdf-meta">CircleNote · 当前内容与 ${annotations.length} 条批注 · ${escape(new Date().toLocaleString('zh-CN'))}<br>正文编号对应末尾批注；屏幕圈线已转换为引用高亮。</p><article class="cn-pdf-source">${body.innerHTML}</article>${annotations.length?`<section class="cn-pdf-annotations"><h2>批注与意见</h2>${notes}</section>`:''}</body></html>`
  if(new TextEncoder().encode(html).length>MAX_BYTES)throw new Error('内容过大，请减少图片或拆分笔记后导出。')
  return html
}

export async function exportNotePdf(input:Parameters<typeof buildNotePdfHtml>[0]):Promise<void>{
  const html=await buildNotePdfHtml(input)
  if(Capacitor.getPlatform()==='android'){
    if(!Capacitor.isPluginAvailable('PdfExport'))throw new Error('请安装支持 PDF 导出的新版 APK。')
    await PdfExport.print({name:pdfFileName(input.title),html});return
  }
  // A preview provides a fresh user gesture for browser print, after image preparation.
  const overlay=document.createElement('div');overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','PDF 导出预览')
  overlay.style.cssText='position:fixed;inset:0;z-index:10000;background:#fff;display:flex;flex-direction:column;color:#222'
  const bar=document.createElement('div');bar.style.cssText='padding:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap'
  const label=document.createElement('span');label.textContent='PDF 预览 · 打印时选择“另存为 PDF”'
  const print=document.createElement('button');print.textContent='保存为 PDF';print.disabled=true
  const close=document.createElement('button');close.textContent='关闭'
  const frame=document.createElement('iframe');frame.title='PDF 正文与批注';frame.setAttribute('sandbox','allow-same-origin allow-modals');frame.style.cssText='flex:1;border:0;width:100%;min-height:0'
  const previous=document.activeElement
  const dispose=()=>{overlay.remove();if(previous instanceof HTMLElement)previous.focus()}
  close.onclick=dispose;overlay.onkeydown=e=>{if(e.key==='Escape')dispose();if(e.key==='Tab'){const buttons=[print,close].filter(b=>!b.disabled);const index=buttons.indexOf(document.activeElement as HTMLButtonElement);e.preventDefault();buttons[(index+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus()}}
  print.onclick=()=>{frame.contentWindow?.focus();frame.contentWindow?.print()}
  frame.onload=()=>{print.disabled=false;print.focus()};frame.srcdoc=html
  bar.append(label,print,close);overlay.append(bar,frame);document.body.append(overlay);close.focus()
}
