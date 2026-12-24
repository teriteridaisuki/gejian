import {it,expect,vi} from 'vitest'
import {diskMatches,diskText,readUtf8,restoreSongs} from '../src/library'
import {example,checkBackup} from '../src/lyrics'
import {digest,fetchChanges,mergeCatalog} from '../src/catalog'

const song={id:'a',txt:example,fav:true,lists:['一'],tags:['test'],album:'春'}
const copy={...song,id:'b',txt:example+'！'}
it('keeps same-title copies regardless of order or overwrite choice',()=>{
 for(const overwrite of [true,false]){
  const incoming=[copy,{...song,fav:false},{...song,id:'c'}]
  const restored=restoreSongs([song],incoming,overwrite,false)
  expect(restored.map(s=>s.id)).toEqual(['a','b','c'])
  expect(restored[0].fav).toBe(!overwrite)
  expect(restoreSongs(restored,incoming,overwrite,false)).toEqual(restored)
 }
})
it('refuses invalid UTF-8 before editing, permits a UTF-8 BOM',async()=>{
 await expect(readUtf8(new Blob([new Uint8Array([0x82,0xa0])]))).rejects.toThrow(/UTF-8/)
 expect(await readUtf8(new Blob(['\uFEFFあ']))).toBe('あ')
})
const linked={...song,disk:{dir:'dir-a',name:'x.txt'}}
const file=(name:string,raw=example)=>({name,raw,txt:diskText(name,raw)})
it('preserves directory identity across backups and separates same-name directories',()=>{
 const {songs}=checkBackup(JSON.stringify({version:1,settings:{},songs:[linked]}))
 expect(songs).toEqual([linked])
 expect(diskMatches(songs,'dir-b','Lyrics',[file('x.txt')]).size).toBe(0)
 expect(diskMatches(songs,'dir-a','Lyrics',[file('y.txt')]).get('y.txt')).toEqual(linked)
})
it('recognizes headerless renames and migrates old keys by content',()=>{
 const old={...song,id:'disk:Lyrics/x.txt',txt:diskText('x.txt','あ')}
 expect(diskMatches([old],'dir-a','Lyrics',[file('y.txt','あ')]).get('y.txt')).toEqual(old)
 expect(diskMatches([old],'dir-a','Lyrics',[file('x.txt','い')]).size).toBe(0)
})
it('does not transfer metadata on ambiguous rename or copy',()=>{
 const matches=(names:string[])=>diskMatches([linked],'dir-a','Lyrics',names.map(n=>file(n)))
 expect(matches(['y.txt','z.txt']).size).toBe(0)
 expect([...matches(['y.txt','x.txt']).keys()]).toEqual(['x.txt'])
})
it('a failed download does not block other revisions or advance its version',async()=>{
 const revision=await digest(example)
 const index=['bad','good'].map(slug=>({id:'library-'+slug,slug,revision}))
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('.json')?Response.json(index):
  url.includes('bad.txt')?new Response('',{status:503}):new Response(example)))
 try{
  const {changes,failed}=await fetchChanges({})
  expect(failed).toBe(1)
  const result=await mergeCatalog([copy],{},changes)
  expect(result.added).toBe(1)
  expect(result.versions).toEqual({'library-good':revision})
 }finally{vi.unstubAllGlobals()}
})
