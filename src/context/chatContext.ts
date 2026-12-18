import { createContext, useContext } from 'react'
import type { ChatBoard, ChatProviderId, Conversation, NoteContext, ChatNote } from '../lib/chatSessions'
export interface ChatController {
  board: ChatBoard; active: Conversation; open: boolean; storageError: string
  setOpen: (open: boolean)=>void; select: (id:string)=>void; create: (provider?:ChatProviderId)=>void
  remove: (id:string)=>void; changeProvider: (provider:ChatProviderId)=>void; draft: (text:string)=>void
  attach:(note:ChatNote)=>void; detach:(id:string)=>void
  artifactResult:(roomId:string,messageId:string,result:{savedVersionId?:string;savedNumber?:number;error?:string})=>void
  send: (note:NoteContext,quote:string,retry?:boolean,roomId?:string,submittedText?:string)=>Promise<void>; stop: ()=>void
}
export const ChatContext=createContext<ChatController|null>(null)
export function useChat() {const value=useContext(ChatContext);if(!value)throw new Error('ChatProvider missing');return value}
