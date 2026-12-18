import type { NoteAnnotation } from './noteAnnotations'
export interface AnnotationState { revision:number; annotations:NoteAnnotation[] }
export interface AnnotationChange { id:string; expected:NoteAnnotation|null; value:NoteAnnotation|null }
export type SyncStatus={state:'loading'|'saving'|'saved'|'error';message?:string}
export interface AnnotationIO { load:(legacy:NoteAnnotation[])=>Promise<AnnotationState>;read:()=>Promise<AnnotationState>;write:(changes:AnnotationChange[])=>Promise<AnnotationState> }
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).filter(([,field])=>field!==undefined).sort(([a],[b])=>a.localeCompare(b))):v)
export const annotationEqual=(a:unknown,b:unknown)=>canonical(a)===canonical(b)
export function annotationChanges(before:NoteAnnotation[],after:NoteAnnotation[]):AnnotationChange[]{
 const old=new Map(before.map(a=>[a.id,a])),next=new Map(after.map(a=>[a.id,a]))
 return [...new Set([...old.keys(),...next.keys()])].filter(id=>!annotationEqual(old.get(id)??null,next.get(id)??null)).map(id=>({id,expected:old.get(id)??null,value:next.get(id)??null}))
}
export function applyAnnotationChanges(items:NoteAnnotation[],changes:AnnotationChange[]):NoteAnnotation[]{
 const result=new Map(items.map(a=>[a.id,a]));for(const change of changes){if(change.value)result.set(change.id,change.value);else result.delete(change.id)}return [...result.values()]
}
type Flight={changes:AnnotationChange[];desired:NoteAnnotation[]}
/** Durable per-card optimistic writes; a lost acknowledgement is retried before later edits. */
export class AnnotationSync {
 private desired:NoteAnnotation[];private pending:AnnotationChange[]=[];private flight:Flight|null=null;private live=true;private loaded=false;private running:Promise<void>|null=null;private starting:Promise<void>|null=null
 private io:AnnotationIO;private storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>;private key:string;private changed:(annotations:NoteAnnotation[])=>void;private status:(state:SyncStatus)=>void
 constructor(io:AnnotationIO,storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>,key:string,initial:NoteAnnotation[],changed:(annotations:NoteAnnotation[])=>void,status:(state:SyncStatus)=>void){
  this.io=io;this.storage=storage;this.key=key;this.changed=changed;this.status=status
  this.desired=initial
  try{const journal=JSON.parse(storage.getItem(key)||'null');if(journal&&Array.isArray(journal.pending)&&Array.isArray(journal.desired)){this.pending=journal.pending;this.desired=journal.desired;if(journal.flight&&Array.isArray(journal.flight.changes)&&Array.isArray(journal.flight.desired))this.flight=journal.flight}}catch{/* Keep visible local cards if a journal is damaged. */}
 }
 private persist(){if(!this.live)return;try{if(this.pending.length||this.flight)this.storage.setItem(this.key,JSON.stringify({desired:this.desired,pending:this.pending,flight:this.flight}));else this.storage.removeItem(this.key)}catch{throw new Error('无法保存批注同步队列。请先导出本机批注。')}}
 private notify(){if(this.live)this.changed(this.desired)}
 update(next:NoteAnnotation[]){
  const delta=annotationChanges(this.desired,next);if(!delta.length)return
  const pending=new Map(this.pending.map(c=>[c.id,c]));for(const change of delta){const previous=pending.get(change.id);const expected=previous?previous.expected:change.expected;const value=change.value;if(annotationEqual(expected,value))pending.delete(change.id);else pending.set(change.id,{id:change.id,expected,value})}
  this.desired=next;this.pending=[...pending.values()];this.persist()
 }
 start():Promise<void>{
  if(this.starting)return this.starting
  this.status({state:'loading'})
  this.starting=(async()=>{try{const state=await this.io.load(this.desired);if(!this.live)return;this.loaded=true;const intended=this.desired;this.desired=applyAnnotationChanges(state.annotations,this.pending);if(this.flight){this.desired=applyAnnotationChanges(applyAnnotationChanges(state.annotations,this.flight.changes),annotationChanges(this.flight.desired,intended))}this.notify();this.persist();this.status({state:'saved'})}catch(e){this.status({state:'error',message:e instanceof Error?e.message:'批注加载失败，本机记录保留。'});throw e}finally{this.starting=null}})()
  return this.starting
 }
 async flush():Promise<void>{
  if(!this.live)return
  if(this.running){await this.running;if(this.pending.length||this.flight||!this.loaded)return this.flush();return}
  this.running=Promise.resolve().then(async()=>{
   try{
    if(!this.loaded)await(this.starting??this.start())
    while(this.live&&(this.pending.length||this.flight)){
     if(!this.flight)this.flight={changes:this.pending,desired:this.desired}
     const flight=this.flight;this.persist();this.status({state:'saving'})
     const state=await this.io.write(flight.changes)
     if(!this.live)return
     const delta=annotationChanges(flight.desired,this.desired)
     this.desired=applyAnnotationChanges(state.annotations,delta);this.pending=annotationChanges(state.annotations,this.desired);this.flight=null;this.persist();this.notify()
    }
    if(this.live)this.status({state:'saved'})
   }catch(e){if(this.live)this.status({state:'error',message:e instanceof Error?e.message:'批注同步失败，本机记录保留。'});throw e}finally{this.running=null}
  })
  return this.running
 }
 async refresh(){
  if(!this.loaded||this.pending.length||this.flight)return this.flush()
  if(this.running)return this.running
  this.running=Promise.resolve().then(async()=>{try{const state=await this.io.read();if(this.live&&!this.pending.length&&!this.flight){this.desired=state.annotations;this.notify();this.status({state:'saved'})}}catch(e){if(this.live)this.status({state:'error',message:e instanceof Error?e.message:'无法刷新批注。'});throw e}finally{this.running=null}});return this.running
 }
 async useServer(){
  if(this.running)await this.running.catch(()=>{})
  const state=await this.io.read();this.storage.setItem(this.key+'.backup',JSON.stringify(this.desired));this.pending=[];this.flight=null;this.desired=state.annotations;this.loaded=true;this.persist();this.notify();this.status({state:'saved'})
 }
 close(){this.live=false}
}
