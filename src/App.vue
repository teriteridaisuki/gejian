<script setup lang="ts">
import {computed,ref,watch,nextTick,onMounted} from 'vue'
import {BookOpen,Heart,Search,Plus,FolderOpen,Settings2,Maximize2,Minimize2,ChevronLeft,Check,X,Pencil,Download,Trash2,Archive,Upload,RefreshCw,Music2,Ellipsis,ChevronDown,Menu} from 'lucide-vue-next'
import {parse,encode,checkBackup,type Song} from './lyrics'
import {upgradeLibrary} from './samples'
import {save,load,download,directoryId} from './storage'
import {diskMatches,diskText,readUtf8,restoreSongs,type DiskEntry} from './library'
import Verse from './Verse.vue'
import {indexSong,findSong,normalize} from './search'
import Editor from './Editor.vue'
import Organizer from './Organizer.vue'
import {ListMusic,Tag} from 'lucide-vue-next'
import {fetchChanges,firstRelease,mergeCatalog,type Versions} from './catalog'
import {defaultLists,details,mergeGroups,updateList} from './groups'
const defaults=()=>({theme:0,on:[true,true,true,true],size:0,gap:0,space:true})
const prefs=ref(defaults()),songs=ref<Song[]>([]),id=ref(''),q=ref(''),liked=ref(false),panel=ref(''),drawer=ref(false),focus=ref(false),busy=ref(false),ready=ref(false),notice=ref(''),failure=ref('')
const reader=ref<HTMLElement>(),restoreInput=ref<HTMLInputElement>(),tip=ref(''),editSong=ref(''),origin=ref('')
const themes=['暖白横线纸','薄荷点阵纸','深蓝方格纸']
const labels=['原文','假名','罗马音','中文']
const items=computed(()=>songs.value.map(s=>({...s,...parse(s.txt)})))
const current=computed(()=>items.value.find(s=>s.id===id.value))
const groups=ref([...defaultLists]),playlist=ref(''),tag=ref(''),album=ref(''),editingList=ref('')
const allTags=computed(()=>[...new Set(songs.value.flatMap(s=>s.tags??[]))])
const albums=computed(()=>[...new Set(songs.value.flatMap(s=>s.album?[s.album]:[]))])
const indexed=computed(()=>items.value.map(song=>({song,search:indexSong(song),
 metadata:[song.album??'',...song.tags??[]].map(normalize)})))
const term=computed(()=>normalize(q.value))
const visible=computed(()=>indexed.value.flatMap(({song,search,metadata})=>{
 if(liked.value&&!song.fav)return []
 if(playlist.value&&!song.lists?.includes(playlist.value))return []
 if(tag.value&&!song.tags?.includes(tag.value))return []
 if(album.value&&song.album!==album.value)return []
 const hit=metadata.some(x=>x.includes(term.value))?{index:-1,snippet:''}:findSong(search,term.value)
 return hit?[{...song,...hit}]:[]
}))
const matchLine=ref(-1)
watch(q,()=>matchLine.value=-1)
const density=computed(()=>{let p=prefs.value;return {'--offset':(p.size+Math.max(0,4-p.on.filter(Boolean).length))+'px','--gap':(p.gap+6)+'px'}})
let timer:number
function say(s:string){notice.value=s;clearTimeout(timer);timer=window.setTimeout(()=>notice.value='',4200)}
function readPrefs(p:any){
 if(!p||!Number.isInteger(p.theme)||!themes[p.theme]||!Array.isArray(p.on)||p.on.length!==4||p.on.some((v:any)=>typeof v!=='boolean')||typeof p.space!=='boolean'||!Number.isInteger(p.size)||p.size< -3||p.size>10||!Number.isInteger(p.gap)||p.gap< -4||p.gap>22)throw Error('阅读设置格式错误')
 return {theme:p.theme,on:p.on,space:p.space,size:p.size,gap:p.gap}
}
let versions:Versions={}
const checking=ref(false)
const snapshot=()=>JSON.stringify({version:1,catalogVersion:2,versions,songs:songs.value,groups:groups.value,settings:prefs.value,current:id.value})
let queue=Promise.resolve()
function persist(){
 if(!ready.value)return
 const data=snapshot()
 queue=queue.catch(()=>{}).then(()=>save(data))
 queue.then(()=>failure.value='',()=>failure.value='本机存储失败，请先导出备份并刷新，避免丢失修改')
 return queue
}
async function checkUpdates(manual=false){
 if(checking.value||busy.value||!ready.value)return
 checking.value=true
 try{
  const {changes,failed}=await fetchChanges(versions)
  const warning=failed?'有 '+failed+' 首更新失败，可稍后重试':''
  if(!changes.length){if(manual||failed)say(warning||'已是最新曲库');return}
  const before=snapshot()
  const result=await mergeCatalog(songs.value,versions,changes)
  if(busy.value||snapshot()!==before||panel.value==='editor'){if(manual)say('编辑完成后请再检查更新');return}
  versions=result.versions
  songs.value=result.songs
  if(!current.value)id.value=songs.value[0]?.id||''
  await persist()
  if(manual||result.protectedCount||failed)say('新增 '+result.added+' 首，更新 '+result.updated+' 首，保留个人修改 '+result.protectedCount+' 首'+(warning?'。'+warning:''))
 }catch{
  if(manual||!songs.value.length)say('未能更新，请联网后在曲库管理中重试')
 }finally{checking.value=false}
}
let damaged:string|undefined
onMounted(async()=>{
 try{
 const raw=await load()
 damaged=raw
 const stored=raw?JSON.parse(raw):null
 const upgrade=!stored?.catalogVersion
 versions=stored?.versions??(stored?.catalogVersion===1?{...firstRelease}:{})
 const b=raw?checkBackup(raw):null
 const existing=b?.songs??[]
 songs.value=upgrade?await upgradeLibrary(existing):existing
 groups.value=mergeGroups([],b?.groups??defaultLists,songs.value)
 if(b){prefs.value=readPrefs(b.settings);id.value=stored.current}
 if(!current.value)id.value=songs.value[0]?.id||''
 ready.value=true
 damaged=undefined
 if(upgrade)await persist()
 await checkUpdates()
 }catch{failure.value='本机曲库无法读取，请检查浏览器存储权限后刷新'}
})
watch(prefs,()=>{
 if(!ready.value)return
 const el=reader.value
 const first=el&&[...el.querySelectorAll<HTMLElement>('.line')].find(x=>x.offsetTop+x.offsetHeight>el.scrollTop)
 const dy=first&&el?first.offsetTop-el.scrollTop:0
 nextTick(()=>{if(el&&first)el.scrollTop=first.offsetTop-dy})
 persist()
},{deep:true})
function select(key:string,index=-1){
 id.value=key;drawer.value=false;panel.value='';matchLine.value=index
 nextTick(()=>{
  const el=reader.value
  const row=el?.querySelector<HTMLElement>('.line.hit')
  if(el)el.scrollTop=row?row.offsetTop-(el.clientHeight-row.offsetHeight)/2:0
 })
 persist()
}
function star(key:string){const s=songs.value.find(x=>x.id===key)!;s.fav=!s.fav;persist()}
function browse(list='',favorites=false){
 playlist.value=list;liked.value=favorites;tag.value='';album.value='';q.value=''
}
function manage(list=''){editingList.value=list;panel.value='group'}
async function changeGroup(next:string,selected:string[]){
 const old=editingList.value
 songs.value=updateList(songs.value,old,next,selected)
 if(old)groups.value.splice(groups.value.indexOf(old),1,...next?[next]:[])
 else groups.value.push(next)
 browse(next);try{await persist()}catch{return}panel.value='';say(next?'歌单已保存':'已删除歌单，歌曲已保留')
}
async function organize(data:ReturnType<typeof details>,created:string[]){
 const s=songs.value.find(s=>s.id===id.value)
 if(!s)return
 groups.value=mergeGroups(groups.value,created,[])
 Object.assign(s,data)
 try{await persist()}catch{return}panel.value='';say('已保存歌曲分类')
}
watch(allTags,v=>{if(!v.includes(tag.value))tag.value=''})
watch(albums,v=>{if(!v.includes(album.value))album.value=''})
function toggle(key:string){panel.value=panel.value===key?'':key}
function start(edit=false){origin.value=edit?id.value:'';editSong.value=edit?current.value!.txt:'';panel.value='editor';drawer.value=false}
function filename(s:string){return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,120)+'.txt'}
function exportSong(){const s=current.value!;download(filename([s.artist,s.title].filter(Boolean).join(' - ')),s.txt);panel.value=''}
function backup(){download('歌笺-'+new Date().toISOString().slice(0,10)+'.json',snapshot());say('已生成本机曲库备份')}
function replace(s:Song){const i=songs.value.findIndex(v=>v.id===s.id);if(i<0)songs.value.unshift(s);else songs.value[i]=s}
async function restore(e:Event){
 const el=e.target as HTMLInputElement,f=el.files?.[0];el.value='';if(!f||busy.value)return
 busy.value=true
 try{
 if(!ready.value&&damaged===undefined)throw Error('本机存储尚不可用，请检查浏览器存储权限并刷新')
 const b=checkBackup(await readUtf8(f)),p=readPrefs(b.settings)
 const base=ready.value?songs.value:[]
 const existing=new Set(base.map(s=>s.id))
 const count=b.songs.filter(s=>existing.has(s.id)).length
 if(!confirm('新增 '+(b.songs.length-count)+' 首，相同编号 '+count+' 首。同名不同编号会分别保留。将恢复阅读设置并先下载现有数据。继续？'))return
 const overwrite=count>0&&confirm('确定：用备份覆盖相同编号的歌曲。取消：跳过相同编号。不会改写磁盘原件。')
 if(ready.value)backup()
 else download('歌笺-恢复前原始数据.json',damaged!)
 const next=restoreSongs(base,b.songs,overwrite,!b.groups)
 const keep=ready.value?groups.value.filter(n=>!defaultLists.includes(n)||!b.groups||b.groups.includes(n)):[]
 const lists=mergeGroups(keep,b.groups??defaultLists,next)
 const currentId=next.find(s=>s.id===id.value)?.id??next[0]?.id??''
 const nextVersions=ready.value?versions:{}
 // Publish the staged state only after IndexedDB commits, even in recovery mode.
 await queue.catch(()=>{})
 await save(JSON.stringify({version:1,catalogVersion:2,versions:nextVersions,songs:next,groups:lists,settings:p,current:currentId}))
 if(overwrite)for(const song of b.songs)handles.delete(song.id)
 songs.value=next;groups.value=lists;id.value=currentId;versions=nextVersions
 ready.value=true;damaged=undefined;failure.value=''
 prefs.value=p;browse();panel.value='';matchLine.value=-1
 if(reader.value)reader.value.scrollTop=0
 say('已恢复到本机曲库')
 }catch(e){alert('恢复未完成。'+String(e))}finally{busy.value=false}
}
const handles=new Map<string,{file:FileSystemFileHandle,raw:string}>()
let folder:any,dir=''
const folderName=ref(''),canFolder='showDirectoryPicker' in window
async function scan(pick=false){
 if(busy.value||!ready.value)return
 busy.value=true
 try{
 if(pick||!folder){
  const next=await (window as any).showDirectoryPicker({mode:'readwrite'})
  const token=await directoryId(next)
  if(dir!==token)handles.clear()
  dir=token;folder=next;folderName.value=folder.name
 }
 const errors:string[]=[],files:(DiskEntry&{file:FileSystemFileHandle})[]=[]
 for await(const file of folder.values()){
  if(file.kind!=='file'||!file.name.toLowerCase().endsWith('.txt'))continue
  try{
   const raw=await readUtf8(await file.getFile())
   files.push({file,name:file.name,raw,txt:diskText(file.name,raw)})
  }catch(e){errors.push(file.name+' '+String(e))}
 }
 const matches=diskMatches(songs.value,dir,folder.name,files)
 const links=new Map(handles)
 handles.clear()
 let first=''
 for(const {name,file,raw,txt} of files){
  const old=matches.get(name)
  const same=old??songs.value.find(x=>x.id.startsWith('library-')&&!x.disk&&x.txt===txt)
  const key=same?.id??'disk:'+crypto.randomUUID()
  if(old&&!links.has(key)&&old.txt!==txt&&!confirm(name+' 与本机副本不同。要用磁盘版本替换副本吗？'))continue
  replace({id:key,txt,disk:{dir,name},fav:same?.fav??false,...details(same)})
  handles.set(key,{file,raw});first ||= key
 }
 // A missing file might have been moved or renamed. Keep its local copy detached.
 if(!current.value||!handles.has(id.value))id.value=first||current.value?.id||songs.value[0]?.id||''
 browse();panel.value='';await persist();say('已读取 '+handles.size+' 个 TXT 文件')
 if(errors.length)alert('以下文件未导入，原件未改动：\n'+errors.join('\n'))
 }catch(e:any){if(e.name!=='AbortError')alert(String(e))}finally{busy.value=false}
}
async function commit(txt:string,copy:boolean){
 if(busy.value)return;busy.value=true
 try{
 let key=copy?'':origin.value
 const s=parse(txt),source=handles.get(key)
 if(source){
 if(await readUtf8(await source.file.getFile())!==source.raw)throw Error('文件已在外部修改，请另存副本或重新扫描')
 const stream=await source.file.createWritable();await stream.write(txt);await stream.close();source.raw=txt
 }else if(!key&&folder&&!copy&&confirm('将新歌保存到已连接的曲库文件夹？取消则仅存到浏览器。')){
 const name=filename([s.artist,s.title].filter(Boolean).join(' - '))
 for await(const f of folder.values())if(f.name.toLowerCase()===name.toLowerCase())throw Error('文件已存在，请更改歌名或选择仅保存本地副本')
 if(songs.value.some(x=>x.disk?.dir===dir&&x.disk.name===name))throw Error('本机仍有此文件的副本，请换名或仅保存到浏览器')
 const file=await folder.getFileHandle(name,{create:true})
 const stream=await file.createWritable();await stream.write(txt);await stream.close()
 key='disk:'+crypto.randomUUID();handles.set(key,{file,raw:txt})
 }
 key ||= crypto.randomUUID()
 const previous=songs.value.find(x=>x.id===origin.value)
 const meta=details(previous)
 if(!previous&&playlist.value)meta.lists.push(playlist.value)
 const link=handles.get(key)
 const disk=link?{dir,name:link.file.name}:copy?undefined:previous?.disk
 replace({id:key,txt,disk,fav:!copy&&!!previous?.fav,...meta})
 browse();id.value=key;await persist();panel.value='';reader.value?.scrollTo(0,0);say(handles.has(key)?'已写入 TXT 文件':'已保存到浏览器，未修改外部文件')
 }catch(e){alert('保存未完成，草稿保留。'+String(e))}finally{busy.value=false}
}
async function remove(disk=false){
 const s=current.value!,link=handles.get(s.id)
 if(!confirm(disk?'永久删除磁盘文件 '+link?.file.name+'？':'从本机曲库移除「'+s.title+'」？磁盘文件会保留。'))return
 try{if(disk&&link){
 if(await readUtf8(await link.file.getFile())!==link.raw)throw Error('文件内容已变化，请重新扫描')
 await folder.removeEntry(link.file.name)}
 handles.delete(s.id);songs.value=songs.value.filter(x=>x.id!==s.id);select(songs.value[0]?.id||'')
 }catch(e){alert(String(e))}
}
function drag(e:PointerEvent){
 if(e.pointerType!=='mouse'||e.button!==0||(e.target as HTMLElement).closest('.word,.zh,button'))return
 const el=reader.value!,y=e.clientY,top=el.scrollTop
 el.setPointerCapture(e.pointerId);el.classList.add('drag')
 el.onpointermove=ev=>el.scrollTop=top+y-ev.clientY
 el.onlostpointercapture=()=>{el.onpointermove=null;el.classList.remove('drag')}
}
</script>
<template>
<div class="app" :class="['t'+prefs.theme,{focus,drawer}]" :style="density">
<div v-if="drawer" class="shade" @click="drawer=false"></div>
<aside>
<div class="brand"><img src="/clef-192.png" width="36" height="36" alt="" style="border-radius:23%">歌笺 <small>歌词手帖</small><button class="mobile" @click="drawer=false"><X/></button></div>
<label class="search"><Search/><input type="search" v-model="q" aria-label="搜索歌名、歌手、歌词、假名、专辑或标签" placeholder="搜歌曲、歌词、标签…" @keydown.enter="!$event.isComposing&&visible.length&&select(visible[0].id,visible[0].index)"></label>
<div class="shelf">
<button class="nav" :class="{active:!liked&&!playlist}" @click="browse()"><BookOpen/>我的曲库<i/>{{songs.length}}</button>
<button class="nav" :class="{active:liked}" @click="browse('',true)"><Heart/>我的收藏<i/>{{songs.filter(x=>x.fav).length}}</button>
<div class="caption">我的歌单<i/><button title="新建歌单" aria-label="新建歌单" @click="manage()"><Plus/></button></div>
<div class="groupRow" v-for="n in groups" :key="n" :class="{active:playlist===n}">
<button :title="n" @click="browse(n)"><ListMusic/><span>{{n}}</span><i/>{{songs.filter(s=>s.lists?.includes(n)).length}}</button>
<button :aria-label="'管理'+n" title="改名或选择歌曲" @click="manage(n)"><Ellipsis/></button></div>
<div v-if="allTags.length||albums.length" class="filters">
<select v-if="allTags.length" v-model="tag" aria-label="标签筛选"><option value="">全部标签</option><option v-for="t in allTags" :value="t">#{{t}}</option></select>
<select v-if="albums.length" v-model="album" aria-label="专辑筛选"><option value="">全部专辑</option><option v-for="a in albums" :value="a">{{a}}</option></select>
</div>
<div class="caption sectionTitle"><span>{{playlist||(liked?'我的收藏':'本地歌曲')}}</span> · {{visible.length}}<i/><button v-if="playlist" aria-label="选择歌曲" @click="manage(playlist)"><Plus/></button></div>
<div class="list">
<button v-for="(s,i) in visible" :key="s.id" :class="['song',{chosen:s.id===id}]" @click="select(s.id,s.index)"><span class="num">{{String(i+1).padStart(2,'0')}}</span><span class="songname">{{s.title}}<small>{{s.artist||'未填歌手'}}</small><small v-if="s.tags?.length" class="tagText">{{s.tags.map(t=>'#'+t).join('　')}}</small><small class="snippet" v-if="s.snippet">{{s.snippet}}</small></span><i/><Heart v-if="s.fav" class="heart" :size="14"/></button>
<div v-if="!visible.length" class="none"><p>{{q||tag||album?'没有匹配的歌曲':playlist?'这个歌单还是空的':liked?'点击爱心收藏歌曲':'导入第一首歌词'}}</p>
<button v-if="q||tag||album" @click="q=tag=album=''">清除筛选</button><button v-else-if="playlist" @click="manage(playlist)">选择歌曲</button></div></div>
</div>
<button class="primary add" @click="start()"><Plus/>导入歌词</button>
<button class="nav storage" @click="panel='store';drawer=false"><FolderOpen/>曲库管理<i/><Ellipsis/></button>
</aside>
<main>
<div class="toolbar">
<button class="mobile" v-if="!focus" @click="drawer=true"><Menu/>曲库</button>
<span class="desktop crumb"><BookOpen/> {{focus?'专注阅读':playlist||(liked?'我的收藏':'我的曲库')}}</span><i/>
<template v-if="current">
<button :title="current.fav?'取消收藏':'收藏'" @click="star(id)"><Heart :class="{heart:current.fav}"/></button>
<button title="歌单、标签和专辑" @click="panel='organize'"><Tag/>整理</button>
<button @click="start(true)"><Pencil/>编辑</button>
<button title="歌曲操作" @click="toggle('more')"><Ellipsis/></button></template>
<button v-if="focus" @click="focus=false"><Minimize2/>退出</button></div>
<div class="popover more" v-if="panel==='more'&&current"><button @click="exportSong"><Download/>导出 TXT</button><button @click="remove()"><Trash2/>从曲库移除</button><button v-if="handles.has(id)" @click="remove(true)">删除磁盘原文件</button></div>
<template v-if="current">
<div class="songhead" v-if="!focus">
<h1>{{current.title}}</h1><div class="artist">{{current.artist||'未填歌手'}}<span v-if="current.album">　·　《{{current.album}}》</span></div>
<div class="switches"><button v-for="(s,i) in labels" :aria-pressed="prefs.on[i]" :class="{active:prefs.on[i]}" @click="prefs.on[i]=!prefs.on[i]"><Check v-if="prefs.on[i]"/>{{s}}</button></div>
</div>
<div class="paper" ref="reader" @pointerdown="drag" @click="panel==='more'&&(panel='')" tabindex="0">
<div v-if="!prefs.on.some(Boolean)" class="empty">请选择要显示的内容<button @click="prefs.on[0]=true">显示原文</button></div>
<div v-else-if="!prefs.on[0]&&!prefs.on[1]&&!(prefs.on[2]&&current.lines.some(l=>l.words.some(w=>w.rom)))&&!(prefs.on[3]&&current.lines.some(l=>l.zh))" class="empty">该内容尚未填写<button @click="start(true)">编辑歌词</button></div>
<template v-else><div class="line" :class="{hit:i===matchLine}" v-for="(line,i) in current.lines" :key="i"><Verse :line="line" :on="prefs.on" :space="prefs.space"/></div></template>
</div>
</template>
<div v-else class="empty"><Music2/>{{ready&&!checking?'曲库里还没有歌曲':'打开曲库中…'}}<button class="primary" @click="start()">导入歌词</button></div>
<div class="bar"><button @click="toggle('settings')"><Settings2/>阅读设置</button><i/><button @click="toggle('settings')"><span class="dot"/>{{themes[prefs.theme]}}<ChevronDown/></button><i/><button @click="focus=!focus"><Minimize2 v-if="focus"/><Maximize2 v-else/>{{focus?'退出专注':'专注阅读'}}</button></div>
</main>
<div class="veil" v-if="['settings','store'].includes(panel)" @click.self="panel=''"><section class="dialog">
<header><h2>{{panel==='settings'?'阅读设置':'曲库管理'}}</h2><button aria-label="关闭" @click="panel=''"><X/></button></header>
<div class="body" v-if="panel==='settings'">
<div class="themes"><button v-for="(t,i) in themes" :class="['t'+i,{chosen:prefs.theme===i}]" @click="prefs.theme=i">{{t}}</button></div>
<label>字号偏移　{{prefs.size}} px<input type="range" min="-3" max="10" v-model.number="prefs.size"></label>
<label>句间距调整　{{prefs.gap}} px<input type="range" min="-4" max="22" v-model.number="prefs.gap"></label>
<label><input type="checkbox" v-model="prefs.space"> 纯假名按词留白</label>
<p>关闭原文时，未注音的汉字用虚线标出。开启罗马音时优先保持逐词对齐。</p>
<button @click="prefs=defaults()">恢复默认设置</button>
</div>
<div class="body" v-else>
<h3>内置曲库</h3><p>打开时自动检查更新。只获取新增和修订的歌曲，保留个人修改和分类。</p>
<button :disabled="checking||busy||!ready" @click="checkUpdates(true)"><RefreshCw/>{{checking?'正在检查…':'检查曲库更新'}}</button>
<template v-if="canFolder&&ready"><h3>本地文件夹</h3><p>连接后可读写 UTF-8 TXT。文件移走后保留本机副本。重新打开页面后需重新连接，未连接时编辑仅保存到浏览器。</p>
<div class="flex"><button :disabled="busy" @click="scan(true)"><FolderOpen/>{{folderName||'选择文件夹'}}</button><button v-if="folderName" @click="scan()"><RefreshCw/>刷新曲库</button></div></template>
<h3>曲库备份</h3><p>包含本机歌曲、歌单、标签、专辑、收藏和阅读设置。分类信息仅保存在本机和 JSON 备份中，单曲 TXT 保持原格式。</p>
<div class="flex"><button @click="backup"><Archive/>备份 JSON</button><button @click="restoreInput?.click()"><Upload/>恢复备份</button></div>
<input type="file" hidden accept=".json" ref="restoreInput" @change="restore">
</div></section></div>
<Organizer v-if="panel==='organize'||panel==='group'" :song="panel==='organize'?current:undefined" :items="items" :groups="groups" :tags="allTags" :editing="panel==='group'?editingList:''" @close="panel=''" @edit="organize" @group="changeGroup"/>
<Editor v-if="panel==='editor'" :txt="editSong" :busy="busy||!ready" @close="panel=''" @save="commit"/>
<div class="toast" role="status" v-if="failure||notice">{{failure||notice}}</div>
</div>
</template>


