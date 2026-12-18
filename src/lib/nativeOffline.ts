import { Capacitor, registerPlugin } from '@capacitor/core'
import type { ArtifactLedger, ArtifactDetail, ArtifactVersion } from '../services/artifacts'
import type { FileNode, Project } from '../services/connectors'
export const isOfflineApp = import.meta.env?.VITE_OFFLINE === '1' && Capacitor.getPlatform() === 'android'
interface LocalProject extends Project { assetRoot: string }
interface NotebookPlugin {
  artifactsList(args:{projectId:string}):Promise<{artifacts:Record<string,ArtifactLedger>}>
  artifactRead(args:{projectId:string;path:string;versionId:string}):Promise<ArtifactDetail>
  artifactSave(args:{projectId:string;path:string;requestId:string;expectedCurrent:string|null;parentId?:string|null;content?:string;format?:string;title?:string;provenance?:Record<string,unknown>;expectedContent?:string;updateSource?:boolean;expectedSource?:string;annotationSession?:string}):Promise<{version:ArtifactVersion;ledger:ArtifactLedger}>
  artifactActivate(args:{projectId:string;path:string;requestId:string;expectedCurrent:string|null;versionId:string}):Promise<{version:ArtifactVersion;ledger:ArtifactLedger}>
  projects(): Promise<{ projects: LocalProject[] }>
  tree(args: { projectId: string }): Promise<{ tree: FileNode; guideMoves?: Record<string,string> }>
  read(args: { projectId: string; path: string }): Promise<{content: string; ext: string; mtime: number; editable: boolean}>
  save(args: { projectId: string; path: string; content: string; expectedContent: string }): Promise<{mtime: number}>
  create(args: { projectId: string; path: string; content: string }): Promise<{path: string}>
  deleteNote(args: {projectId: string; path: string; expectedContent: string}): Promise<{deleted: boolean; receipt: string}>
  restoreDeleted(args: {projectId: string; receipt: string}): Promise<{restored: boolean; path: string}>
  importFolder(): Promise<{cancelled?: boolean; project?: LocalProject; files?: number; skipped?: number}>
  export(args: {name: string; content: string}): Promise<{cancelled?: boolean; saved?: boolean}>
}
export const LocalNotebook = registerPlugin<NotebookPlugin>('LocalNotebook')
const assetRoots = new Map<string, string>()
export async function localProjects() {
  const result = await LocalNotebook.projects()
  result.projects.forEach(project => assetRoots.set(project.id, Capacitor.convertFileSrc(project.assetRoot)))
  return result.projects
}
export function localAssetUrl(projectId: string, path: string) {
  const root = assetRoots.get(projectId)
  return root ? `${root}/${path.split('/').map(encodeURIComponent).join('/')}` : undefined
}
interface VoicePlugin { transcribe(args: {audioBase64: string; language: string}): Promise<{text: string; elapsedMs: number}> }
const VoiceAsr = registerPlugin<VoicePlugin>('VoiceAsr')
export async function offlineTranscribe(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return VoiceAsr.transcribe({audioBase64: btoa(binary), language: 'auto'})
}
export async function exportOfflineNote(name: string, content: string) {
  return LocalNotebook.export({name, content})
}
