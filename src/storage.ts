const db=new Promise<IDBDatabase>((ok,no)=>{
 const req=indexedDB.open('gejian-library',1)
 req.onupgradeneeded=()=>req.result.createObjectStore('library')
 req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
})
let revision=0
// Handles stay in this browser and are never included in exported backups.
export async function directoryId(dir:FileSystemDirectoryHandle){
 const database=await db
 const req=database.transaction('library').objectStore('library').get('directories')
 const records=await new Promise<{id:string,handle:FileSystemDirectoryHandle}[]>((ok,no)=>{
  req.onsuccess=()=>ok(req.result??[]);req.onerror=()=>no(req.error)
 })
 for(const record of records){
  if(await dir.isSameEntry(record.handle))return record.id
 }
 const id=crypto.randomUUID()
 const tx=database.transaction('library','readwrite')
 tx.objectStore('library').put([...records,{id,handle:dir}],'directories')
 await new Promise<void>((ok,no)=>{tx.oncomplete=()=>ok();tx.onabort=()=>no(tx.error)})
 return id
}
export async function load(){
 const r=(await db).transaction('library').objectStore('library').get('state')
 return new Promise<string|undefined>((ok,no)=>{r.onsuccess=()=>{revision=r.result?.rev||0;ok(r.result?.data)};r.onerror=()=>no(r.error)})
}
export async function save(data:string){
 const t=(await db).transaction('library','readwrite'),s=t.objectStore('library'),req=s.get('state')
 return new Promise<void>((ok,no)=>{
 req.onsuccess=()=>{
 if((req.result?.rev||0)!==revision){t.abort();return}
 if(req.result)s.put(req.result,'previous')
 s.put({data,rev:revision+1},'state')
 }
 t.oncomplete=()=>{revision++;ok()};t.onabort=()=>no(t.error||Error('另一窗口修改了曲库，请导出草稿并刷新'))
 })
}
export function download(name:string,data:string){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
