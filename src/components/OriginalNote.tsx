import { lazy, Suspense } from 'react'
import type { NoteSource } from '../lib/noteResources'
const HtmlNote = lazy(() => import('./HtmlNote'))
const MarkdownNote = lazy(() => import('./MarkdownNote'))

/** One reader, format-specific rendering. Source files remain unchanged. */
export default function OriginalNote({ content, format = '.md', source, project }: { project?:boolean; content: string; format?: string; source?: NoteSource }) {
  if (format.toLowerCase() === '.txt') return <article className="source-document"><pre className="text-note-preview">{content}</pre></article>
  return <Suspense fallback={<p className="editor-status" role="status">正在呈现笔记…</p>}>
    {format.toLowerCase() === '.html' ? <HtmlNote project={project} content={content} source={source} /> : <MarkdownNote content={content} source={source} />}
  </Suspense>
}
