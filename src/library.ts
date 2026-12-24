import {encode,parse,type Song} from './lyrics'
import {details} from './groups'

export async function readUtf8(file:Blob){
 const bytes=await file.arrayBuffer()
 try{
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  if(text.includes('\0')||text.includes('\uFFFD'))throw Error()
  return text
 }catch{throw Error('文本编码异常，请确认原文并另存为 UTF-8 后重试')}
}

// Titles, artists and even identical text may belong to intentional copies.
export function restoreSongs(current:Song[],incoming:Song[],overwrite:boolean,legacy:boolean){
 const byId=new Map(current.map(s=>[s.id,s]))
 for(const song of incoming){
  const old=byId.get(song.id)
  if(old&&!overwrite)continue
  byId.set(song.id,old&&legacy?{...song,...details(old)}:song)
 }
 return [...byId.values()]
}

export function diskText(name:string,raw:string){
 const doc=parse(raw)
 doc.title ||= name.slice(0,-4)
 if(!doc.title.trim())throw Error('请填写歌名')
 return encode(doc)
}
export type DiskEntry={name:string,raw:string,txt:string}
export function diskMatches(songs:Song[],dir:string,label:string,files:DiskEntry[]){
 const matches=new Map<string,Song>()
 const used=new Set<string>()
 const bind=(file:DiskEntry,song:Song)=>{matches.set(file.name,song);used.add(song.id)}
 // Reserve all current paths first, even when two files have identical contents.
 for(const file of files){
  const found=songs.find(s=>s.disk?.dir===dir&&s.disk.name===file.name)
  if(found)bind(file,found)
 }
 const legacy='disk:'+encodeURIComponent(label)+'/'
 const candidates=songs.filter(s=>!used.has(s.id)&&(s.disk?.dir===dir||(!s.disk&&s.id.startsWith(legacy))))
 const pending=files.filter(f=>!matches.has(f.name))
 const possible=pending.map(file=>{
  const fallback=!parse(file.raw).title
  const body=file.txt.slice(file.txt.indexOf('\n'))
  return candidates.filter(s=>{
   if(s.txt===file.txt)return true
   if(!fallback)return false
   let name=s.disk?.name
   if(!name){
    try{name=decodeURIComponent(s.id.slice(legacy.length))}catch{return false}
   }
   return s.txt==='[歌名] '+name.slice(0,-4)+body
  })
 })
 // Ambiguous renames must not silently inherit another copy's personal data.
 pending.forEach((file,i)=>{
  const list=possible[i]
  if(list.length===1&&possible.filter(a=>a.includes(list[0])).length===1)bind(file,list[0])
 })
 return matches
}
