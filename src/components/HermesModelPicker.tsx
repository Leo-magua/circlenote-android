import {useEffect,useState} from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import {Check,ChevronDown} from 'lucide-react'
import {Link} from 'react-router'
import {EmbeddedHermes,hermesPresets,isHermesApp} from '../lib/embeddedHermes'
import type {HermesSettings} from '../lib/embeddedHermes'
const names:Record<string,string>={'step-5-preview':'Step 5 Preview','step-3.5-flash':'Step 3.5 Flash','kimi-for-coding':'Kimi Code','kimi-for-coding-highspeed':'Kimi 高速','k3-256k':'K3 256K',k3:'K3','deepseek-flash':'DeepSeek Flash','deepseek-v4-pro':'DeepSeek V4 Pro'}
export default function HermesModelPicker({onError}:{onError:(value:string)=>void}){
 const [cfg,setCfg]=useState<HermesSettings|null>(null),[saving,setSaving]=useState(false)
 useEffect(()=>{if(!isHermesApp)return;let live=true;EmbeddedHermes.getSettings().then(v=>{if(live)setCfg(v)}).catch(()=>{});return()=>{live=false}},[])
 async function choose(provider:string,model:string){setSaving(true);onError('');try{setCfg(await EmbeddedHermes.saveSettings({provider,model,apiKey:''}))}catch{onError('模型切换失败，请到设置中检查模型与 Key。')}finally{setSaving(false)}}
 if(!isHermesApp)return <Link className="chat-model-trigger" to="/settings" aria-label="模型设置">模型设置<ChevronDown size={12}/></Link>
 return <DropdownMenu.Root modal={false} onOpenChange={open=>{if(open)void EmbeddedHermes.getSettings().then(setCfg).catch(()=>onError('无法读取模型设置。'))}}>
  <DropdownMenu.Trigger asChild><button type="button" className="chat-model-trigger" aria-label="切换模型" title={cfg?.model??'选择模型'} disabled={saving}><span>{saving?'切换中…':cfg?names[cfg.model]??cfg.model:'模型'}</span><ChevronDown size={12}/></button></DropdownMenu.Trigger>
  <DropdownMenu.Portal><DropdownMenu.Content className="chat-model-menu" side="top" align="start" sideOffset={7} collisionPadding={10}>
   {hermesPresets.map(p=>{const saved=cfg?.profiles?.[p.id],models:string[]=[...p.models];if(saved?.model&&!models.includes(saved.model))models.push(saved.model);return <DropdownMenu.Group key={p.id}><DropdownMenu.Label className="chat-model-group">{p.name}</DropdownMenu.Label>{models.map(model=><DropdownMenu.Item key={model} className="chat-provider-option" disabled={!saved?.keyConfigured||saving} onSelect={()=>void choose(p.id,model)}><span>{names[model]??model}</span>{cfg?.provider===p.id&&cfg.model===model&&<Check size={13}/>}</DropdownMenu.Item>)}{!saved?.keyConfigured&&<DropdownMenu.Item asChild className="chat-provider-option"><Link to="/settings">配置 {p.name} Key</Link></DropdownMenu.Item>}</DropdownMenu.Group>})}
   <DropdownMenu.Separator className="chat-menu-separator"/><DropdownMenu.Item asChild className="chat-provider-option"><Link to="/settings">模型与 Agent 设置</Link></DropdownMenu.Item>
  </DropdownMenu.Content></DropdownMenu.Portal>
 </DropdownMenu.Root>
}
