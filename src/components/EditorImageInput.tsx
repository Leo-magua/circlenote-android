import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ImagePlus } from 'lucide-react'
import { insertNoteImage, prepareNoteImage } from '../lib/noteImage'

export function ImageAction({slot, busy, disabled, onPrepare, onChoose}: {
  slot: HTMLDivElement | null; busy: boolean; disabled: boolean
  onPrepare?: () => void; onChoose: () => void
}) {
  const label = busy ? '正在插入图片…' : '插入图片'
  return slot && createPortal(
    <button type="button" className="icon-button" disabled={disabled || busy}
      aria-label={label} title={label} aria-busy={busy}
      onPointerDown={event => { event.preventDefault(); onPrepare?.() }} onClick={onChoose}>
      <ImagePlus size={17}/>
    </button>, slot)
}

export default function EditorImageInput({ slot, editorRef, format, disabled, onChange, onBusy }: {
  slot: HTMLDivElement | null; editorRef: RefObject<HTMLTextAreaElement | null>; format: string; disabled: boolean
  onChange: (content: string) => void; onBusy: (busy: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null), mounted = useRef(true), working = useRef(false)
  const selection = useRef({ source: '', start: 0, end: 0 })
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function insert(file: File) {
    if (working.current || disabled) return
    working.current = true; setBusy(true); onBusy(true); setError('')
    try {
      const data = await prepareNoteImage(file)
      const editor = editorRef.current, range = selection.current
      if (!mounted.current || !editor) return
      if (editor.value !== range.source) throw new Error('正文已发生变化，请重新选择插入位置和图片。')
      const next = insertNoteImage(editor.value, format, data, file.name, range.start, range.end)
      onChange(next.content)
      requestAnimationFrame(() => { if (mounted.current && editorRef.current === editor) { editor.focus(); editor.setSelectionRange(next.cursor, next.cursor) } })
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : '图片插入失败，请重试。') }
    finally { working.current = false; if (mounted.current) { setBusy(false); onBusy(false) } }
  }
  return <>
    <ImageAction slot={slot} disabled={disabled} busy={busy} onChoose={() => {
      const editor = editorRef.current
      if (!editor) return
      selection.current = { source: editor.value, start: editor.selectionStart, end: editor.selectionEnd }
      input.current?.click()
    }}/>
    <input ref={input} type="file" accept="image/*" hidden aria-label="选择插入的图片" onChange={event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''
      if (file) void insert(file)
    }}/>
    {error && <div role="alert" className="editor-status editor-status-error">{error}</div>}
  </>
}
