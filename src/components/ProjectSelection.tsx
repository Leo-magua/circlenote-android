import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { applyProjectEdits } from '../lib/projectProjection'
import type { NoteAnnotation } from '../lib/noteAnnotations'

export default function ProjectSelection({html,annotation,apply,close}:{
  html:string;annotation:NoteAnnotation;apply:(updated:string,quote:string)=>void;close:()=>void
}){
  const hits=annotation.hits!
  const [values,setValues]=useState(()=>hits.map(hit=>hit.text))
  const [error,setError]=useState('')
  return <Dialog.Root open onOpenChange={open=>{if(!open)close()}}><Dialog.Portal>
    <Dialog.Overlay className="editor-dialog-overlay"/>
    <Dialog.Content className="editor-dialog project-selection">
      <Dialog.Title>修改圈选原文</Dialog.Title>
      <Dialog.Description>先预览草稿，再确认保存到 GitHub。</Dialog.Description>
      {hits.map((hit,i)=><label key={i}><span>{hit.text}</span>
        <textarea rows={Math.min(6,Math.max(2,Math.ceil(values[i].length/24)))} aria-label={'替换文字 '+(i+1)} value={values[i]}
          onFocus={e=>e.currentTarget.select()} onChange={e=>{const next=values.slice();next[i]=e.target.value;setValues(next)}}/>
      </label>)}
      {error && <p role="alert">{error}</p>}
      <div className="form-actions"><Dialog.Close className="paper-button">取消</Dialog.Close>
      <button className="paper-button primary" disabled={hits.every((h,i)=>h.text===values[i])} onClick={()=>{
        try { apply(applyProjectEdits(html,hits,values),values.join('\n')) }
        catch(e){setError(e instanceof Error?e.message:'请重新圈选。')}
      }}>应用到草稿</button></div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>
}
