import calc from './catalog/calc.txt?raw'
import bokura from './catalog/bokura.txt?raw'
import {encode,parse,type Song} from './lyrics'

export const seeds:Song[]=[
 {id:'library-calc-kano',txt:encode(parse(calc)),fav:false},
 {id:'library-bokura-john',txt:encode(parse(bokura)),fav:false}
]

// Match full original samples only. A user edit, even under the same name, survives.
const originals=new Map([
 ['窓辺の朝','675af26bad77deedafccb2edd25b692ecf193404375e970652ff396bfca4ceaa'],
 ['小さな駅','c1402638bfaf4a9d426ce391b427f57a32fa5cf37fef5704114d86cfb9a789dd'],
 ['雨の手紙','e0cecc1e47c87bb73a576363577cf5df5ca9d0349ee5866badd77b63af5fba99']
])
async function isOriginal(song:Song){
 const doc=parse(song.txt),expected=originals.get(doc.title)
 if(!expected)return false
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(encode(doc)))
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')===expected
}
export async function upgradeLibrary(existing:Song[]){
 const remove=await Promise.all(existing.map(isOriginal))
 const kept=existing.filter((_,i)=>!remove[i])
 const docs=kept.map(s=>parse(s.txt))
 const additions=seeds.filter(seed=>{
  const d=parse(seed.txt)
  return !kept.some((s,i)=>s.id===seed.id||s.txt.trim()===seed.txt||
   (docs[i].title===d.title&&docs[i].artist.split('·')[0].trim()===d.artist.split('·')[0].trim()))
 })
 return [...additions,...kept]
}
