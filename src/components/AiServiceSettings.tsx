import {useState} from 'react'
import type {Connector} from '../data/demo'
import {connectorBase} from '../services/connectors'
import {aiStatus} from '../services/chatTransport'
import {normalizeAiBase,readAiService,saveAiService,AI_SERVICE_KEY} from '../lib/remoteChat'
import {isOfflineApp} from '../lib/nativeOffline'
export default function AiServiceSettings({connectors}:{connectors:Connector[]}){
  const [base,setBase]=useState(()=>readAiService(localStorage)?.base??''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
  const sources=connectors.filter(c=>{try{return connectorBase(c)!==window.location.origin}catch{return false}})
  function change(value:string){setBase(value);setMessage('');setError('')}
  async function testAndSave(){
    setBusy(true);setMessage('');setError('')
    try{const next=normalizeAiBase(base),status=await aiStatus(next);saveAiService(localStorage,next);setBase(next);setMessage(`已连接并保存。${status.providers.map(p=>`${p.id==='hermes'?'Hermes':'Codex'}：${p.available?'已安装':'不可用'}`).join('；')}。可回到笔记发送问题。`)}
    catch(e){setError(e instanceof Error?e.message:'无法连接 AI 服务，原配置保留。')}
    finally{setBusy(false)}
  }
  if(!isOfflineApp)return null
  return <section className="cloud-voice-settings ai-service-settings" aria-label="AI 服务连接设置"><h2>AI 服务连接</h2><p>通过 Mac Mini 上的 Hermes / Codex 处理当前笔记、批注和对话。只在发送问题时提交上下文，本地笔记不需要先同步。</p><fieldset disabled={busy}>
    <label>Mac Mini 服务地址<input type="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="填写手机可访问的 CircleNote 网关地址（含端口）" value={base} onChange={e=>change(e.target.value)} maxLength={2048}/></label>
    {sources.length>0&&<label>复用已配置的来源<select value="" onChange={e=>{if(e.target.value)change(e.target.value)}}><option value="">选择已有 Mac Mini 地址…</option>{sources.map(c=><option key={c.id} value={connectorBase(c)}>{c.name} · {connectorBase(c)}</option>)}</select></label>}
    <div className="form-actions"><button type="button" className="paper-button primary" disabled={!base.trim()} onClick={()=>void testAndSave()}>{busy?'正在连接…':'测试并保存 AI 连接'}</button><button type="button" className="paper-button" onClick={()=>{try{localStorage.removeItem(AI_SERVICE_KEY);change('');setMessage('AI 连接已清除，本地笔记和对话记录保留。')}catch{setError('配置清除失败。')}}}>清除 AI 连接</button></div>
    </fieldset>{error&&<p className="voice-setting-error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}<p>手机与 Mac Mini 需通过 Tailscale 或可达网络连接，Mac 上的 CircleNote 网关需运行。这里填写网关地址，不是笔记目录或模型 API 地址。模型账号和凭证继续由 Mac 管理。</p><p>断网仍可查看和编辑本地笔记；远程 AI 需要联网。测试检查服务可达和安装状态，不会发送笔记，也不代表模型账号已可调用。</p></section>
}
