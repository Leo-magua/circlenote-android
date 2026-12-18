import {createContext,useContext} from 'react'
import type {ChatNote,NoteContext} from '../lib/chatSessions'
export interface NotebookLinks {currentId:string;choices:ChatNote[];resolve:(id:string)=>Promise<NoteContext>}
export const NotebookLinksContext=createContext<NotebookLinks|null>(null)
export const useNotebookLinks=()=>useContext(NotebookLinksContext)
