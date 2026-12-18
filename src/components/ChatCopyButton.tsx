import { useEffect, useRef, useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { copyChatText } from '../lib/chatOutput'
export default function ChatCopyButton({text,label}: {text:string;label:string}) {
  const [copied,setCopied]=useState(false),[error,setError]=useState('')
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  useEffect(()=>()=>clearTimeout(timer.current),[])
  async function copy() {try {await copyChatText(text);setCopied(true);setError('');clearTimeout(timer.current);timer.current=setTimeout(()=>setCopied(false),1800)} catch {setError('请选中文本复制')}}
  return <span className="chat-copy"><button type="button" title={error||label} aria-label={copied?'已复制':label} onClick={()=>void copy()}>{copied?<Check size={13}/>:<Copy size={13}/>}<span>{error||(copied?'已复制':'复制')}</span></button></span>
}
