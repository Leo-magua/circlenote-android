import {useEffect,useState} from 'react'
import {useChat} from '../context/chatContext'
import {aiStatus} from '../services/chatTransport'
export default function AgentSettings(){
 const chat=useChat(),[available,setAvailable]=useState<string[]>(['hermes'])
 useEffect(()=>{const controller=new AbortController();aiStatus(undefined,controller.signal).then(data=>{if(!controller.signal.aborted)setAvailable(data.providers.filter(p=>p.available).map(p=>p.id))}).catch(()=>{});return()=>controller.abort()},[])
 return <section className="cloud-voice-settings agent-settings" aria-label="Agent 设置"><h2>Agent</h2><label>对话引擎<select aria-label="选择 Agent" value={chat.active.provider} onChange={e=>chat.changeProvider(e.target.value as 'hermes'|'codex')}><option value="hermes" disabled={!available.includes('hermes')}>Hermes</option><option value="codex" disabled={!available.includes('codex')}>Codex</option></select></label><p>更换 Agent 会新建对话，已有历史保留。模型在对话输入区切换，Key 在下方配置。</p></section>
}
