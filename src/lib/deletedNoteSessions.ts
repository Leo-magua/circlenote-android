/** Keep annotations with the deleted file rather than a future file reusing its name. */
export function archiveDeletedSessions(storage:Storage,base:string,noteId:string,receipt:string) {
 const prefix=`circlenote.interaction.v1:${base}:${noteId}`,entries:Record<string,string>={}
 for(let i=0;i<storage.length;i++){const key=storage.key(i);if(key&&(key===prefix||key.startsWith(prefix+'@')||key.startsWith(prefix+':annotation'))){const value=storage.getItem(key);if(value!==null)entries[key]=value}}
 storage.setItem(`circlenote.deleted-annotations.v1:${receipt}`,JSON.stringify(entries))
 for(const key of Object.keys(entries))storage.removeItem(key)
}
export function restoreDeletedSessions(storage:Storage,receipt:string) {
 const key=`circlenote.deleted-annotations.v1:${receipt}`,entries=JSON.parse(storage.getItem(key)||'{}') as Record<string,string>
 for(const [name,value] of Object.entries(entries)){if(typeof value!=='string'||!name.startsWith('circlenote.interaction.v1:'))continue;if(storage.getItem(name)===null)storage.setItem(name,value)}
 storage.removeItem(key)
}
