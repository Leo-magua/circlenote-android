import type { ArtifactLedger } from '../services/artifacts'
/** Archive the original browser's annotation session under the first source snapshot.
 * Rollback reuses a snapshot id, so its own cards need no copying or clearing.
 */
export function preserveSourceAnnotations(storage:Pick<Storage,'getItem'|'setItem'>,base:string,noteId:string,ledger:ArtifactLedger):boolean {
  try {for(const version of ledger.versions){const session=version.provenance.annotationSession;if(typeof session==='string'&&storage.getItem(`circlenote.interaction.v1:${base}:${noteId}@${version.id}`)===null)storage.setItem(`circlenote.interaction.v1:${base}:${noteId}@${version.id}`,session)}}catch{return false}
  const snapshot=ledger.versions.find(version=>version.provenance.kind==='source-snapshot')
  if(!snapshot)return true
  try {
    const source=storage.getItem(`circlenote.interaction.v1:${base}:${noteId}`)
    const target=`circlenote.interaction.v1:${base}:${noteId}@${snapshot.id}`
    if(source&&storage.getItem(target)===null)storage.setItem(target,source)
    return true
  }catch{return false}
}
