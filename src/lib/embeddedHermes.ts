import {registerPlugin} from '@capacitor/core'
import {isOfflineApp} from './nativeOffline'
import type {NativeChatBridge} from './remoteChat'
export const isHermesApp=import.meta.env?.VITE_EMBEDDED_HERMES==='1'&&isOfflineApp
export const HERMES_LOCAL_ENDPOINT='hermes:local'
export const hermesPresets=[
 {id:'stepfun',name:'StepFun',model:'step-5-preview',models:['step-5-preview','step-3.5-flash']},
 {id:'kimicode',name:'Kimi Code',model:'kimi-for-coding',models:['kimi-for-coding','kimi-for-coding-highspeed','k3-256k','k3']},
 {id:'deepseek',name:'DeepSeek',model:'deepseek-flash',models:['deepseek-flash','deepseek-v4-pro']},
 {id:'openrouter',name:'OpenRouter',model:'stepfun/step-3.5-flash',models:['stepfun/step-3.5-flash']}
] as const
export interface HermesProfile {provider:string;base:string;model:string;keyConfigured:boolean;keySource?:'custom'|'none'}
export interface HermesSettings extends HermesProfile {profiles?:Record<string,HermesProfile>}
interface HermesBridge extends NativeChatBridge {
 getSettings():Promise<HermesSettings>
 saveSettings(args:{provider:string;model:string;apiKey:string}):Promise<HermesSettings>
 clearCredentials(args?:{provider:string}):Promise<HermesSettings>
 verifyRuntime():Promise<{ready:boolean;engine:string;python:string}>
 status():Promise<{providers:{id:string;available:boolean}[]}>
 create(args:{body:unknown}):Promise<{id:string}>
 cancel(args:{jobId:string}):Promise<void>
}
export const EmbeddedHermes=registerPlugin<HermesBridge>('EmbeddedHermes')
