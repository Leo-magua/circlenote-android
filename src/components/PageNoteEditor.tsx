import { useLayoutEffect, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { ImageAction } from './EditorImageInput'
import { MAX_IMAGE_NOTE_BYTES, prepareNoteImage } from '../lib/noteImage'
import { useChat } from '../context/chatContext'
import VoiceInput from './VoiceInput'

const cleanBody = (html: string) => DOMPurify.sanitize(html, {
  ALLOWED_TAGS: ['p', 'div', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'img', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
  ALLOWED_ATTR: ['href', 'src', 'alt', 'colspan', 'rowspan'],
  ALLOW_DATA_ATTR: false,
})

/** Only app-created page notes use this editor. Authored HTML retains its source editor. */
export default function PageNoteEditor({ slot, content, disabled, autoFocus, onChange, onBusy }: {
  slot: HTMLDivElement | null; content: string; disabled: boolean; autoFocus: boolean
  onChange: (content: string) => void; onBusy: (busy: boolean) => void
}) {
  const editor = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null)
  const source = useRef(content), emitted = useRef<string | null>(null), selection = useRef<Range | null>(null)
  const voiceSource = useRef(''), imageWorking = useRef(false), alive = useRef(false)
  const [imageBusy, setImageBusy] = useState(false), [error, setError] = useState('')
  const chat = useChat()
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useLayoutEffect(() => {
    source.current = content
    const el = editor.current
    if (!el || emitted.current === content) return
    const doc = new DOMParser().parseFromString(content, 'text/html')
    el.innerHTML = cleanBody(doc.body.innerHTML)
    el.dataset.empty = String(!el.textContent?.trim() && !el.querySelector('img,hr,table'))
    selection.current = null
  }, [content])
  useLayoutEffect(() => { if (autoFocus) editor.current?.focus() }, [autoFocus])

  function captureSelection() {
    const range = window.getSelection()
    if (range?.rangeCount && editor.current?.contains(range.getRangeAt(0).commonAncestorContainer)) selection.current = range.getRangeAt(0).cloneRange()
  }
  function emit() {
    const el = editor.current
    if (!el) return
    const doc = new DOMParser().parseFromString(source.current, 'text/html')
    doc.body.innerHTML = cleanBody(el.innerHTML)
    const next = '<!doctype html>\n' + doc.documentElement.outerHTML
    if (new TextEncoder().encode(next).length > MAX_IMAGE_NOTE_BYTES) setError('笔记超过 2 MB，请减少内容或图片后保存。')
    emitted.current = next; source.current = next
    el.dataset.empty = String(!el.textContent?.trim() && !el.querySelector('img,hr,table'))
    onChange(next)
  }
  function restoreSelection() {
    const el = editor.current
    if (!el) return false
    el.focus()
    const range = selection.current && el.contains(selection.current.commonAncestorContainer) ? selection.current : document.createRange()
    if (range !== selection.current) { range.selectNodeContents(el); range.collapse(false) }
    const active = window.getSelection()
    active?.removeAllRanges(); active?.addRange(range)
    return true
  }
  function insertText(text: string) {
    if (!restoreSelection()) return false
    // The browser edit command preserves native undo and composition behavior.
    if (!document.execCommand('insertText', false, text)) {
      const range = window.getSelection()?.getRangeAt(0)
      if (!range) return false
      const node = document.createTextNode(text)
      range.deleteContents(); range.insertNode(node); range.setStartAfter(node); range.collapse(true)
    }
    emit(); captureSelection(); return true
  }
  async function insertImage(file: File) {
    if (disabled || imageWorking.current) return
    imageWorking.current = true; setImageBusy(true); onBusy(true); setError('')
    const snapshot = source.current
    try {
      const data = await prepareNoteImage(file)
      if (!alive.current) return
      if (source.current !== snapshot) throw new Error('正文已发生变化，请重新选择插入位置。')
      if (new TextEncoder().encode(source.current).length + data.length + 512 > MAX_IMAGE_NOTE_BYTES) throw new Error('插入后笔记超过 2 MB，请减少图片或缩小图片。')
      if (!restoreSelection()) return
      const img = document.createElement('img'); img.src = data; img.alt = file.name.replace(/\.[^.]+$/, '')
      if (!document.execCommand('insertHTML', false, img.outerHTML + '<br>')) throw new Error('图片插入失败，请重新选择插入位置。')
      emit(); captureSelection()
    } catch (reason) { if (alive.current) setError(reason instanceof Error ? reason.message : '图片插入失败。') }
    finally { imageWorking.current = false; if (alive.current) { setImageBusy(false); onBusy(false) } }
  }
  return <>
    <ImageAction slot={slot} disabled={disabled} busy={imageBusy} onPrepare={captureSelection}
      onChoose={() => { captureSelection(); input.current?.click() }}/>
    <input ref={input} type="file" accept="image/*" hidden aria-label="选择插入的图片" onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void insertImage(file) }}/>
    {error && <div role="alert" className="editor-status editor-status-error">{error}</div>}
    <div className="note-editor-body page-note-editor-body">
      <div ref={editor} role="textbox" aria-label="笔记正文编辑器" aria-multiline="true" aria-readonly={disabled} className="page-note-editor" contentEditable={!disabled} suppressContentEditableWarning data-placeholder="开始写…" spellCheck
        onInput={() => { setError(''); emit(); captureSelection() }} onKeyUp={captureSelection} onMouseUp={captureSelection} onBlur={captureSelection}
        onPaste={event => { event.preventDefault(); captureSelection(); insertText(event.clipboardData.getData('text/plain')) }}
        onDrop={event => { event.preventDefault() }} onClick={event => { if ((event.target as Element).closest('a')) event.preventDefault() }}/>
      <VoiceInput editorMode disabled={disabled || imageBusy} provider={chat.active.provider} onPrepare={() => { captureSelection(); voiceSource.current = source.current }} onInsert={(_, text) => {
        if (disabled || imageWorking.current || !text.trim()) return false
        if (voiceSource.current !== source.current) selection.current = null
        const inserted = insertText(text)
        voiceSource.current = source.current
        return inserted
      }}/>
    </div>
  </>
}
