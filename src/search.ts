import type {Doc} from './lyrics'

// Preserve the long vowel mark, small kana and voicing. Fold half-width kana first.
export function normalize(text:string){
 return text.normalize('NFKC').toLowerCase()
  .replace(/[\u30a1-\u30f6\u30fd\u30fe]/g,c=>String.fromCharCode(c.charCodeAt(0)-96))
  .replace(/[\s\p{P}]+/gu,'')
}

export function indexSong(doc:Doc){
 const rows=doc.lines.flatMap((line,index)=>{
  if(!line.words.length)return []
  const parts=line.words.flatMap(w=>w.parts)
  const original=parts.map(p=>p.text).join('')
  const kana=parts.map(p=>p.kana||p.text).join('')
  const roman=line.words.map(w=>w.rom).join(' ')
  return [{index,original,kana,roman,zh:line.zh,
   fields:[original,kana,line.zh,roman].map(normalize)}]
 })
 return {meta:normalize(doc.title+' '+doc.artist),rows}
}

export function findSong(song:ReturnType<typeof indexSong>,term:string){
 if(!term||song.meta.includes(term))return {index:-1,snippet:''}
 for(const row of song.rows){
  const match=row.fields.findIndex(f=>f.includes(term))
  if(match>=0)return {index:row.index,snippet:match===2?row.zh:match===3?row.roman:row.original}
 }
 return null
}
