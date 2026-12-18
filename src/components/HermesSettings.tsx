import {useEffect,useState} from 'react'
import {EmbeddedHermes,hermesPresets} from '../lib/embeddedHermes'
import type {HermesSettings as Config} from '../lib/embeddedHermes'
export default function HermesSettings(){
 const [cfg,setCfg]=useState<Config|null>(null),[provider,setProvider]=useState('stepfun'),[model,setModel]=useState('step-5-preview'),[apiKey,setKey]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('')
 function fill(next:Config){setCfg(next);setProvider(next.provider);setModel(next.model);setKey('')}
 useEffect(()=>{let active=true;EmbeddedHermes.getSettings().then(next=>{if(active)fill(next)}).catch(()=>{if(active)setError('读取 Hermes 设置失败，请重试打开设置')});return()=>{active=false}},[])
 async function action(task:()=>Promise<void>){setBusy(true);setMessage('');setError('');try{await task()}catch(e){setError(e instanceof Error?e.message:'操作失败')}finally{setBusy(false)}}
 const profile=cfg?.profiles?.[provider]??(cfg?.provider===provider?cfg:undefined),preset=hermesPresets.find(p=>p.id===provider)!
 const modelOptions:string[]=[...preset.models]
 return <section className="cloud-voice-settings" aria-label="内置 Hermes 设置"><h2>内置 Hermes</h2><p>Hermes Agent 与 Python 已随应用安装。选择模型，即可直接处理当前笔记，无需 Mac Mini 或 Termux。模型推理需要联网。</p><fieldset disabled={busy||!cfg}>
 <label>模型服务<select value={provider} onChange={e=>{const id=e.target.value;setProvider(id);setModel(cfg?.profiles?.[id]?.model??hermesPresets.find(p=>p.id===id)!.model);setKey('');setMessage('');setError('')}}>{hermesPresets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
 <label>模型<select value={modelOptions.includes(model)?model:'custom'} onChange={e=>setModel(e.target.value==='custom'?'':e.target.value)}>{modelOptions.map(id=><option key={id} value={id}>{id}</option>)}<option value="custom">自定义模型…</option></select></label>
 {!modelOptions.includes(model)&&<label>模型标识<input value={model} onChange={e=>setModel(e.target.value)} maxLength={200} autoCapitalize="off" spellCheck={false}/></label>}
 <label>API Key<input type="password" autoComplete="new-password" value={apiKey} onChange={e=>setKey(e.target.value)} maxLength={4096} placeholder={profile?.keyConfigured?'已保存自己的 Key，留空保留':'填写所选模型服务的 Key'}/></label>
 <p>{profile?.keyConfigured?'当前使用你保存的 API Key。': '此服务尚未配置 Key。'}</p>
 <div className="form-actions"><button type="button" className="paper-button primary" onClick={()=>void action(async()=>{fill(await EmbeddedHermes.saveSettings({provider,model,apiKey}));setMessage('已保存。回到笔记打开 AI 对话即可使用 Hermes；保存不代表模型鉴权已通过。')})}>保存 Hermes 设置</button><button type="button" className="paper-button" onClick={()=>void action(async()=>{const status=await EmbeddedHermes.verifyRuntime();setMessage(`${status.engine} / Python ${status.python} 已就绪，未调用模型。`)})}>验证内置环境</button><button type="button" className="paper-button" onClick={()=>void action(async()=>{fill(await EmbeddedHermes.clearCredentials({provider}));setMessage('已清除当前 Key，笔记和对话保留。')})}>{'清除当前 Key'}</button></div>
 </fieldset>{busy&&<p role="status">正在处理，首次启动 Python 可能需要稍候…</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert" className="voice-setting-error">{error}</p>}
 <p>你填写的 Key 在本应用中加密保存，只在此应用中使用。每轮发送当前笔记、批注及相关历史给所选模型服务；服务可能按用量收费。工具限定于当前笔记和关联笔记快照；明确要求修订时，先备份旧文件与批注，再更新当前文件。</p></section>
}
