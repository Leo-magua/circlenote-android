import { pcBase } from '../lib/pcNotebook'
import * as Dialog from '@radix-ui/react-dialog'
import { openJournalMessage } from '../lib/openJournalMessage'
import { isOfflineApp } from '../lib/nativeOffline'
import { useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router'
import DOMPurify from 'dompurify'
import { noteHref, noteResource } from '../lib/noteResources'
import type { NoteSource } from '../lib/noteResources'

function previewDocument(content: string, source?: NoteSource, project?:boolean): string {
  const doc = new DOMParser().parseFromString(content, 'text/html')
  // Retain authored styles and layout; remove navigation/execution capabilities.
  doc.querySelectorAll('script, iframe, object, embed, base, meta, form').forEach((node) => node.remove())
  doc.querySelectorAll('img, source').forEach((node) => {
    const src = noteResource(node.getAttribute('src') ?? '', source)
    if (src) node.setAttribute('src', src); else node.removeAttribute('src')
    node.removeAttribute('srcset')
    node.setAttribute('referrerpolicy', 'no-referrer')
  })
  doc.querySelectorAll('a').forEach((node) => {
    const href = noteHref(node.getAttribute('href') ?? '', source)
    if (href) node.setAttribute('href', href); else node.removeAttribute('href')
    node.removeAttribute('target'); node.removeAttribute('download'); node.removeAttribute('ping')
  })
  doc.querySelectorAll('link').forEach((node) => {
    const href = noteResource(node.getAttribute('href') ?? '', source)
    if (node.rel.toLowerCase() !== 'stylesheet' || !href || !(href.includes('/asset/') || (isOfflineApp && href.includes('/_capacitor_file_/'))) || !/\.css(?:\?[^#]*)?(?:#.*)?$/i.test(href)) node.remove()
    else node.href = href
  })
  const rewriteCss = (css: string) => css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_match, _quote, url: string) => {
    if (url.trim().startsWith('#')) return _match
    const resolved = noteResource(url.trim(), source)
    return resolved ? `url("${resolved.replaceAll('"', '%22')}")` : 'url("")'
  }).replace(/@import\s+(['"])(.*?)\1/gi, (_match, _quote, url: string) => {
    const resolved = noteResource(url, source)
    return (resolved?.includes('/asset/') || (isOfflineApp && resolved?.includes('/_capacitor_file_/'))) ? `@import url("${resolved}")` : '@import url("")'
  })
  doc.querySelectorAll('style').forEach((node) => { node.textContent = rewriteCss(node.textContent ?? '') })
  doc.querySelectorAll('[style]').forEach((node) => { node.setAttribute('style', rewriteCss(node.getAttribute('style') ?? '')) })
  const clean = DOMPurify.sanitize(doc.documentElement.outerHTML, { WHOLE_DOCUMENT: true, ADD_TAGS: ['link'], ADD_ATTR: ['rel'], FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'base', 'meta'] })
  const safeDoc = new DOMParser().parseFromString(clean, 'text/html')
  const origin = source ? new URL(source.base).origin : window.location.origin
  const policy = safeDoc.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content = project ? "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'" : `default-src 'none'; script-src 'none'; style-src 'unsafe-inline' ${origin}; img-src data: https: ${origin}; font-src data: ${origin}; base-uri 'none'; form-action 'none'`
  const viewport = safeDoc.createElement('meta'); viewport.name = 'viewport'; viewport.content = 'width=device-width, initial-scale=1'
  const fallback = safeDoc.createElement('style')
  fallback.textContent = ':where(html){color:#242521;background:#fff;font-family:system-ui,sans-serif;overflow-wrap:anywhere}:where(body){margin:24px}:where(img,svg){max-width:100%;height:auto}:where(pre){overflow-x:auto}:where(table){max-width:100%}'
  safeDoc.head.prepend(policy, viewport, fallback)
  return '<!doctype html>' + safeDoc.documentElement.outerHTML
}

export default function HtmlNote({ content, source, project }: { project?:boolean; content: string; source?: NoteSource }) {
  const [preview,setPreview]=useState('')
  const frameRef = useRef<HTMLIFrameElement>(null)
  const cleanupRef = useRef<() => void>(() => {})
  const scrollPosRef = useRef<{ x: number; y: number } | null>(null)
  const restoringRef = useRef(false)
  const navigate = useNavigate()
  const {hash}=useLocation()
  useEffect(()=>{
    if(!hash)return
    try{frameRef.current?.contentDocument?.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({block:'start'})}catch{/* malformed fragment */}
  },[hash])
  const document = useMemo(() => previewDocument(content, source,project), [content, source,project])
  const lastDocRef = useRef(document)
  useLayoutEffect(() => {
    if (lastDocRef.current !== document) {
      lastDocRef.current = document
      restoringRef.current = true
    }
  }, [document])
  useEffect(() => () => cleanupRef.current(), [])
  const attach = () => {
    cleanupRef.current()
    const frame = frameRef.current
    const doc = frame?.contentDocument
    const win = frame?.contentWindow
    if (!frame || !doc?.body || !win) return
    const click = (event: MouseEvent) => {
      const anchor = (event.target as Element)?.closest?.('a')
      const href = anchor?.getAttribute('href')
      if (!href) return
      event.preventDefault()
      const attachment=href.match(/^#cn-preview-([a-f0-9]{64})(?:-([a-z0-9-]+))?$/)
      if(attachment && !project){
        setPreview((pcBase ? pcBase+'/' : import.meta.env.BASE_URL)+'notebook-previews/'+attachment[1]+'.html?scene='+(attachment[2]||''))
        return
      }
      if (href.startsWith('#')) {
        try { doc.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: 'start' }) } catch { /* Invalid anchor */ }
      } else if (project) {
        if (/^https:\/\//i.test(href)) window.open(href,'_blank','noopener,noreferrer')
      } else if (href.startsWith('/note/')) navigate(href)
      else if (isOfflineApp && openJournalMessage(href)) return
      else if (/^(https?:|mailto:|tel:)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
    }
    const onScroll = () => {
      if (restoringRef.current) return
      if (frame.offsetWidth === 0 && frame.offsetHeight === 0) return
      scrollPosRef.current = { x: win.scrollX, y: win.scrollY }
    }
    let userMoved = false
    const cancelRestore = () => { userMoved = true; restoringRef.current = false }
    doc.addEventListener('click', click)
    win.addEventListener('scroll', onScroll, { passive: true })
    win.addEventListener('wheel', cancelRestore, { passive: true })
    win.addEventListener('touchstart', cancelRestore, { passive: true })
    win.addEventListener('pointerdown', cancelRestore, { passive: true })
    let frame1 = 0, frame2 = 0
    const saved = scrollPosRef.current
    if (window.location.hash) {
      restoringRef.current = false
      frame1 = requestAnimationFrame(() => {
        try { doc.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'start' }) } catch { /* Invalid anchor */ }
      })
    } else if (saved && (saved.x > 0 || saved.y > 0)) {
      restoringRef.current = true
      win.scrollTo(saved.x, saved.y)
      frame1 = requestAnimationFrame(() => {
        if (!userMoved) win.scrollTo(saved.x, saved.y)
        frame2 = requestAnimationFrame(() => {
          if (!userMoved) win.scrollTo(saved.x, saved.y)
          restoringRef.current = false
        })
      })
    } else {
      restoringRef.current = false
    }
    cleanupRef.current = () => {
      cancelAnimationFrame(frame1)
      cancelAnimationFrame(frame2)
      restoringRef.current = false
      doc.removeEventListener('click', click)
      win.removeEventListener('scroll', onScroll)
      win.removeEventListener('wheel', cancelRestore)
      win.removeEventListener('touchstart', cancelRestore)
      win.removeEventListener('pointerdown', cancelRestore)
    }
  }
  // Same-origin access is solely for parent sizing/link handling. No scripts or
  // forms can run in the document; never combine this sandbox with allow-scripts.
  return <><iframe ref={frameRef} className="html-note-preview" title="HTML 笔记内容" sandbox="allow-same-origin" referrerPolicy="no-referrer" srcDoc={document} onLoad={attach} />
    <Dialog.Root open={!!preview} onOpenChange={open=>{if(!open)setPreview('')}}><Dialog.Portal><Dialog.Overlay className="editor-dialog-overlay"/><Dialog.Content aria-describedby={undefined} className="bundle-preview"><header><Dialog.Title>交互稿</Dialog.Title><Dialog.Close className="paper-button">返回笔记</Dialog.Close></header>{preview&&<iframe title="交互稿演示" sandbox="allow-scripts" src={preview}/>}</Dialog.Content></Dialog.Portal></Dialog.Root></>
}
