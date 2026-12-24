import {encode,parse,type Song} from './lyrics'

type Entry={id:string,slug:string,revision:string}
export type Versions=Record<string,string>
// The initial two releases were inline. Treat them as seen on existing devices,
// including when someone deliberately removed one of them.
export const firstRelease:Versions={
 'library-calc-kano':'f8f49f15e799ed41262f35efd57b3e03c2fdb1e69a2272b67c43776c1acebd98',
 'library-bokura-john':'4279eb37fe1125050e13221a2a33d81d38e4183a54c6e2ac30596e76efe30246'
}
export async function digest(txt:string){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(txt))
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
}
async function request(url:string){
 const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)})
 if(!r.ok)throw Error('无法加载曲库')
 return r
}
export async function fetchChanges(seen:Versions){
 const index:Entry[]=await (await request('/catalog/index.json')).json()
 if(!Array.isArray(index)||new Set(index.map(e=>e.id)).size!==index.length)throw Error('曲库清单异常')
 const result=[]
 for(const entry of index){
  const {id,slug,revision}=entry
  if(!/^library-[a-z0-9_-]+$/.test(id)||!/^[a-z0-9_-]+$/.test(slug)||!/^\w{64}$/.test(revision))throw Error('曲库条目异常')
  if(seen[id]===revision)continue
  const raw=await (await request('/catalog/'+slug+'.txt?v='+revision)).text()
  const doc=parse(raw),txt=encode(doc)
  if(!doc.title||await digest(txt)!==revision)throw Error('曲库内容与清单不同')
  result.push({id,revision,txt})
 }
 return result
}
export async function mergeCatalog(existing:Song[],seen:Versions,changes:{id:string,revision:string,txt:string}[]){
 const result=[...existing],versions={...seen}
 let updated=0,added=0,protectedCount=0
 for(const {id,revision,txt} of changes){
  const at=result.findIndex(s=>s.id===id)
  const old=seen[id]
  versions[id]=revision
  if(at>=0){
   const current=result[at]
   if(encode(parse(current.txt))===txt)continue
   if(old&&await digest(encode(parse(current.txt)))===old){
    result[at]={...current,txt};updated++
   }else protectedCount++
  }else if(!old){
   const doc=parse(txt)
   const same=result.some(s=>{
    const d=parse(s.txt)
    return d.title===doc.title&&d.artist.split('·')[0].trim()===doc.artist.split('·')[0].trim()
   })
   if(!same){result.push({id,txt,fav:false});added++}
  }
 }
 return {songs:result,versions,updated,added,protectedCount}
}
