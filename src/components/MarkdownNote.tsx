import { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSlug from 'rehype-slug'
import { Link, useLocation } from 'react-router'
import { noteHref, noteResource } from '../lib/noteResources'
import type { NoteSource } from '../lib/noteResources'

export default function MarkdownNote({ content, source }: { content: string; source?: NoteSource }) {
  const articleRef = useRef<HTMLElement>(null)
  const route=useLocation()
  useEffect(() => {
    const heading=new URLSearchParams(route.search).get('heading')
    if (!heading && !route.hash) return
    const frame = requestAnimationFrame(() => {
      if(heading){[...(articleRef.current?.querySelectorAll('h2')??[])].find(el=>el.textContent===heading)?.scrollIntoView({block:'start'});return}
      try { articleRef.current?.querySelector(`#${CSS.escape(decodeURIComponent(window.location.hash.slice(1)))}`)?.scrollIntoView({ block: 'start' }) } catch { /* Invalid anchor */ }
    })
    return () => cancelAnimationFrame(frame)
  }, [content, source?.path,route.search,route.hash])
  return <article ref={articleRef} className="source-document markdown-note">
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSlug]} skipHtml
      urlTransform={(url, key) => (key === 'src' ? noteResource(url, source) : noteHref(url, source)) ?? ''}
      components={{
        table: ({ children }) => <div className="note-table-scroll" role="region" aria-label="笔记表格" tabIndex={0}><table>{children}</table></div>,
        img: ({ src, alt, title }) => src ? <img src={src} alt={alt ?? ''} title={title} loading="lazy" referrerPolicy="no-referrer" /> : <span className="note-image-fallback">{alt || '图片地址不可用'}</span>,
        a: ({ href, children, title }) => href?.startsWith('/note/') ? <Link to={href} title={title}>{children}</Link> : <a href={href || undefined} title={title} target={href && /^(https?:|mailto:|tel:)/i.test(href) ? '_blank' : undefined} rel="noopener noreferrer" onClick={(event) => {
          if (href?.startsWith('#')) {
            event.preventDefault()
            try { event.currentTarget.closest('article')?.querySelector(`#${CSS.escape(decodeURIComponent(href.slice(1)))}`)?.scrollIntoView({ block: 'start' }) } catch { /* Invalid anchor */ }
          }
        }}>{children}</a>,
      }}>{content || '（空笔记）'}</Markdown>
  </article>
}
