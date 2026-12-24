import {it,expect,vi} from 'vitest'
import {splitTags,updateList} from '../src/groups'
import {checkBackup,example} from '../src/lyrics'
import {digest,mergeCatalog,fetchChanges} from '../src/catalog'
const song={id:'library-test',txt:example,fav:true,tags:['雨天'],album:'空',lists:['一','二']}
it('renames, removes, backs up and deduplicates classifications',()=>{
 expect(splitTags('雨天，#夜晚,雨天')).toEqual(['雨天','夜晚'])
 const songs=updateList([song],'一','三',[song.id])
 expect(songs[0].lists).toEqual(['二','三'])
 expect(checkBackup(JSON.stringify({version:1,settings:{},songs})).songs).toEqual(songs)
 expect(updateList(songs,'三','',[])[0]).toEqual({...song,lists:['二']})
})
it('preserves personal revisions, deletions and classifications',async()=>{
 const txt=example+'。',id=song.id,revision=await digest(txt)
 const seen={[id]:await digest(example)},changes=[{id,txt,revision}]
 expect((await mergeCatalog([song],seen,changes)).songs).toEqual([{...song,txt}])
 expect((await mergeCatalog([{...song,txt:example+'！'}],seen,changes)).protectedCount).toBe(1)
 expect((await mergeCatalog([],seen,changes)).songs).toEqual([])
 expect((await mergeCatalog([],{},changes)).added).toBe(1)
})
it('skips unchanged files',async()=>{
 const id=song.id,revision=await digest(example)
 const fetch=vi.fn(async()=>Response.json([{id,slug:'test',revision}]))
 vi.stubGlobal('fetch',fetch)
 try{expect(await fetchChanges({[id]:revision})).toEqual({changes:[],failed:0});expect(fetch).toHaveBeenCalledTimes(1)}
 finally{vi.unstubAllGlobals()}
})
