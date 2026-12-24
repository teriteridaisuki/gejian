export type Part={text:string,kana:string}
export type Word={parts:Part[],rom:string}
export type Line={words:Word[],zh:string}
export type Doc={title:string,artist:string,lines:Line[]}
export const esc=(s:string)=>s.replace(/[\\{}|/\[\]>]/g,'\\$&')
const un=(s:string)=>s.replace(/\\(.)/g,'$1')
export function parseLine(s:string,n=1):Word[]{
 if(!s.trim()) return []
 const out:Word[]=[]
 let i=0,w:Word={parts:[],rom:''}
 function fail(msg:string):never{throw Error('第 '+n+' 行，第 '+(i+1)+' 列：'+msg)}
 function read(stop:string){
  let a=''
  while(i<s.length&&!stop.includes(s[i])){
   if(s[i]==='\\'){if(++i>=s.length)fail('反斜杠后缺少字符')}
   else if('{}|[]/'.includes(s[i]))fail('意外的 '+s[i]+'，请检查括号或使用反斜杠转义')
   a+=s[i++]
  }
  return a
 }
 function field(stop:string){
  const v=read(stop)
  if(s[i]!==stop)fail('缺少 '+stop)
  if(!v.trim())fail('注音或原文不能为空')
  i++;return v
 }
 function push(){
  if(!w.parts.length)fail('分词符之间需要原文')
  out.push(w);w={parts:[],rom:''}
 }
 while(i<s.length){
  if(s[i]==='/'){push();i++;continue}
  if(w.rom)fail('罗马音应放词尾，后面用 / 分词')
  if(s[i]==='{'){i++;w.parts.push({text:field('|'),kana:field('}')})}
  else if(s[i]==='['){i++;w.rom=field(']')}
  else w.parts.push({text:read('{[/'),kana:''})
 }
 push();return out
}
export function parse(s:string):Doc{
 const d:Doc={title:'',artist:'',lines:[]}
 let prev:Line|undefined
 s.replace(/^\uFEFF/,'').split(/\r\n?|\n/).forEach((raw,i)=>{
 const a=raw.trim(),m=a.match(/^\[(歌名|歌手)\]\s*(.*)/)
 if(m&&!d.lines.length){d[m[1]==='歌名'?'title':'artist']=m[2];return}
 if(a.startsWith('>')){
  if(!prev?.words.length)throw Error('第 '+(i+1)+' 行：翻译需要紧跟一句日文')
  prev.zh=a.slice(1).trim();prev=undefined;return
 }
 if(!a&&!d.lines.length)return
 prev={words:parseLine(a,i+1),zh:''};d.lines.push(prev)
 })
 while(d.lines.length&&!d.lines.at(-1)?.words.length)d.lines.pop()
 if(!d.lines.length)throw Error('请填写至少一句原文')
 return d
}
export const encodeWord=(w:Word)=>w.parts.map(p=>p.kana?'{'+esc(p.text)+'|'+esc(p.kana)+'}':esc(p.text)).join('')+(w.rom?'['+esc(w.rom)+']':'')
export const encodeLine=(l:Line)=>l.words.map(encodeWord).join('/')
export const encode=(d:Doc)=>'[歌名] '+d.title+'\n[歌手] '+d.artist+'\n\n'+d.lines.map(l=>encodeLine(l)+(l.zh?'\n> '+l.zh:'')).join('\n')
export const plain=(s:string)=>s.split(/\r\n?|\n/).map(esc).join('\n')
export const example='[歌名] 窓辺の朝\n[歌手] 朝凪\n\n{今日|きょう}[kyou]/も[mo]/{空|そら}[sora]/が[ga]/{青|あお}い[aoi]\n> 今天的天空依然湛蓝'
export const guidance='请将我提供的日文文本整理为 UTF-8 歌词模板，仅输出纯文本。保留原句和段落。用 / 分词，{原字|假名} 只标注对应汉字，送假名放在括号外。每个词末用 [罗马音] 标整词读音。中文翻译紧跟原句另起一行，以 > 开头。未知读音留空并省略相应括号，不能猜测特殊读法。原文中的格式符用反斜杠转义。自查每个词和括号，勿附加解释。示例：\n'+example
import {names} from './groups'
export type Song={id:string,txt:string,fav:boolean,album?:string,tags?:string[],lists?:string[],disk?:{dir:string,name:string}}
export function checkBackup(raw:string){
 const x=JSON.parse(raw)
 if(x?.version!==1||!Array.isArray(x.songs)||!x.settings||typeof x.settings!=='object')throw Error('备份格式或版本不支持')
 const ids=new Set()
 const songs:Song[]=x.songs.map((s:Song)=>{
 if(!s||typeof s.txt!=='string'||typeof s.id!=='string'||!s.id||ids.has(s.id)||typeof s.fav!=='boolean'||!parse(s.txt).title)throw Error('歌曲数据不完整或编号重复')
 if(s.album!==undefined&&typeof s.album!=='string')throw Error('专辑格式错误')
 const out:Song={id:s.id,txt:s.txt,fav:s.fav}
 if(s.disk!==undefined){
  if(!s.disk||typeof s.disk.dir!=='string'||typeof s.disk.name!=='string'||!s.disk.dir||!s.disk.name)throw Error('文件关联格式错误')
  out.disk={dir:s.disk.dir,name:s.disk.name}
 }
 if(s.album!==undefined)out.album=s.album.trim()
 if(s.tags!==undefined)out.tags=names(s.tags)
 if(s.lists!==undefined)out.lists=names(s.lists)
 ids.add(s.id);return out
 })
 return {songs,settings:x.settings,groups:x.groups===undefined?undefined:names(x.groups)}
}
