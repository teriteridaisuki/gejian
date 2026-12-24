import type {Song} from './lyrics'
export const defaultLists=['歌单一','歌单二','歌单三']
export const suggestions=['雨天循环','夜晚散步','耳机限定','治愈系','失恋也要唱','开口就跪','副歌上头','动画回忆','V 家','想学会','练习中','已拿下']
export function names(input:unknown):string[]{
 if(input===undefined)return []
 if(!Array.isArray(input)||input.some(s=>typeof s!=='string'||!s.trim()))throw Error('歌单或标签格式错误')
 return [...new Set(input.map(s=>s.trim()))]
}
export function splitTags(input:string){
 return names(input.split(/[,，、;；#＃\n]/u).map(t=>t.trim()).filter(Boolean))
}
export function details(song?:Song){
 return {album:song?.album??'',tags:[...song?.tags??[]],lists:[...song?.lists??[]]}
}
export function updateList(songs:Song[],old:string,next:string,selected:string[]){
 return songs.map(song=>{
  const lists=(song.lists||[]).filter(n=>n!==old)
  if(next&&selected.includes(song.id))lists.push(next)
  return {...song,lists}
 })
}
export function mergeGroups(current:string[],restored:string[],songs:Song[]){
 return names([...current,...restored,...songs.flatMap(s=>s.lists??[])])
}
