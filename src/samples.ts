import {encode,parse,type Song} from './lyrics'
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
 return kept
}
