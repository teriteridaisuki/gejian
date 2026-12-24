<script setup lang="ts">
import {computed,ref,watch,nextTick,onMounted} from 'vue'
import {BookOpen,Heart,Search,Plus,FolderOpen,Settings2,Maximize2,Minimize2,ChevronLeft,Check,X,Pencil,Download,Trash2,Archive,Upload,RefreshCw,Music2,Ellipsis,ChevronDown,Menu} from 'lucide-vue-next'
import {parse,encode,checkBackup,type Song} from './lyrics'
import {upgradeLibrary} from './samples'
import {save,load,download} from './storage'
import Verse from './Verse.vue'
import {indexSong,findSong,normalize} from './search'
import Editor from './Editor.vue'
const defaults=()=>({theme:0,on:[true,true,true,true],size:0,gap:0,space:true})
const prefs=ref(defaults()),songs=ref<Song[]>([]),id=ref(''),q=ref(''),liked=ref(false),panel=ref(''),drawer=ref(false),focus=ref(false),busy=ref(false),ready=ref(false),notice=ref(''),failure=ref('')
const reader=ref<HTMLElement>(),restoreInput=ref<HTMLInputElement>(),tip=ref(''),editSong=ref(''),origin=ref('')
const themes=['暖白横线纸','薄荷点阵纸','深蓝方格纸']
const labels=['原文','假名','罗马音','中文']
const items=computed(()=>songs.value.map(s=>({...s,...parse(s.txt)})))
const current=computed(()=>items.value.find(s=>s.id===id.value))
const indexed=computed(()=>items.value.map(song=>({song,search:indexSong(song)})))
const term=computed(()=>normalize(q.value))
const visible=computed(()=>indexed.value.flatMap(({song,search})=>{
 if(liked.value&&!song.fav)return []
 const hit=findSong(search,term.value)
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
const snapshot=()=>JSON.stringify({version:1,catalogVersion:1,songs:songs.value,settings:prefs.value,current:id.value})
let queue=Promise.resolve()
function persist(){
 if(!ready.value)return
 const data=snapshot()
 queue=queue.catch(()=>{}).then(()=>save(data))
 queue.then(()=>failure.value='',()=>failure.value='本机存储失败，请先导出备份并刷新，避免丢失修改')
 return queue
}
onMounted(async()=>{
 try{
 const raw=await load()
 const stored=raw?JSON.parse(raw):null
 const upgrade=!stored?.catalogVersion
 const b=raw?checkBackup(raw):null
 const existing=b?.songs??[]
 songs.value=upgrade?await upgradeLibrary(existing):existing
 if(b){prefs.value=readPrefs(b.settings);id.value=stored.current}
 if(!current.value)id.value=songs.value[0]?.id||''
 ready.value=true
 if(upgrade)await persist()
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
function toggle(key:string){panel.value=panel.value===key?'':key}
function start(edit=false){origin.value=edit?id.value:'';editSong.value=edit?current.value!.txt:'';panel.value='editor';drawer.value=false}
function filename(s:string){return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,120)+'.txt'}
function exportSong(){const s=current.value!;download(filename([s.artist,s.title].filter(Boolean).join(' - ')),s.txt);panel.value=''}
function backup(){download('歌笺-'+new Date().toISOString().slice(0,10)+'.json',snapshot());say('已生成本机曲库备份')}
function replace(s:Song){const i=songs.value.findIndex(v=>v.id===s.id);if(i<0)songs.value.unshift(s);else songs.value[i]=s}
async function restore(e:Event){
 const el=e.target as HTMLInputElement,f=el.files?.[0];el.value='';if(!f)return
 try{
 const b=checkBackup(await f.text()),p=readPrefs(b.settings)
 const matches=b.songs.map(s=>{const d=parse(s.txt);return items.value.find(x=>x.id===s.id)||items.value.find(x=>x.title===d.title&&x.artist===d.artist)})
 const count=matches.filter(Boolean).length
 if(!confirm('新增 '+(matches.length-count)+' 首，重复 '+count+' 首。将恢复阅读设置并先下载现有备份。继续？'))return
 const overwrite=count&&confirm('确定：用备份覆盖重复曲目的本地副本。取消：跳过重复曲目。不会改写磁盘原件。')
 backup()
 b.songs.forEach((s,i)=>{const m=matches[i];if(m&&!overwrite)return
 if(m)handles.delete(m.id)
 replace({...s,id:m?.id||s.id})})
 prefs.value=p;q.value='';liked.value=false;select(current.value?.id||songs.value[0]?.id||'');await persist();say('已恢复到本机曲库')
 }catch(e){alert(String(e))}
}
const handles=new Map<string,{file:any,raw:string}>()
let folder:any
const folderName=ref(''),canFolder='showDirectoryPicker' in window
async function scan(pick=false){
 if(busy.value)return
 busy.value=true
 try{
 if(pick||!folder){
 const next=await (window as any).showDirectoryPicker({mode:'readwrite'})
 if(folder&&!await next.isSameEntry(folder))handles.clear()
 folder=next;folderName.value=folder.name}
 const errors:string[]=[],seen=new Set<string>();let count=0
 for await(const f of folder.values()){
 if(f.kind!=='file'||!f.name.toLowerCase().endsWith('.txt'))continue
 try{
 const raw=await (await f.getFile()).text(),d=parse(raw);d.title ||= f.name.slice(0,-4)
 const key='disk:'+encodeURIComponent(folder.name)+'/'+encodeURIComponent(f.name)
 const old=songs.value.find(x=>x.id===key)
 const same=!old?songs.value.find(x=>!x.id.startsWith('disk:')&&x.txt.trim()===encode(d)):undefined
 if(old&&!handles.has(key)&&old.txt!==encode(d)&&!confirm(f.name+' 与本机副本不同。要用磁盘版本替换副本吗？'))continue
 if(same){
  if(id.value===same.id)id.value=key
  songs.value=songs.value.filter(x=>x.id!==same.id)
 }
 replace({id:key,txt:encode(d),fav:old?.fav??same?.fav??false})
 handles.set(key,{file:f,raw});seen.add(key);count++
 }catch(e){errors.push(f.name+' '+String(e))}
 }
 for(const k of handles.keys())if(!seen.has(k)){handles.delete(k);if(!errors.length)songs.value=songs.value.filter(s=>s.id!==k)}
 if(!current.value)id.value=songs.value[0]?.id||''
 if(count&&!seen.has(id.value))id.value=Array.from(seen)[0];q.value='';liked.value=false;panel.value='';await persist();say('已读取 '+count+' 个 TXT 文件')
 if(errors.length)alert('以下文件未导入，原件未改动：\n'+errors.join('\n'))
 }catch(e:any){if(e.name!=='AbortError')alert(String(e))}finally{busy.value=false}
}
async function commit(txt:string,copy:boolean){
 if(busy.value)return;busy.value=true
 try{
 let key=copy?'':origin.value
 const s=parse(txt),source=handles.get(key)
 if(source){
 if(await (await source.file.getFile()).text()!==source.raw)throw Error('文件已在外部修改，请另存副本或重新扫描')
 const stream=await source.file.createWritable();await stream.write(txt);await stream.close();source.raw=txt
 }else if(!key&&folder&&!copy&&confirm('将新歌保存到已连接的曲库文件夹？取消则仅存到浏览器。')){
 const name=filename([s.artist,s.title].filter(Boolean).join(' - '))
 for await(const f of folder.values())if(f.name.toLowerCase()===name.toLowerCase())throw Error('文件已存在，请更改歌名或选择仅保存本地副本')
 const file=await folder.getFileHandle(name,{create:true})
 const stream=await file.createWritable();await stream.write(txt);await stream.close()
 key='disk:'+encodeURIComponent(folder.name)+'/'+encodeURIComponent(name);handles.set(key,{file,raw:txt})
 }
 key ||= crypto.randomUUID()
 replace({id:key,txt,fav:songs.value.find(x=>x.id===key)?.fav||false})
 q.value='';liked.value=false;id.value=key;await persist();panel.value='';reader.value?.scrollTo(0,0);say(handles.has(key)?'已写入 TXT 文件':'已保存到浏览器，未修改外部文件')
 }catch(e){alert('保存未完成，草稿保留。'+String(e))}finally{busy.value=false}
}
async function remove(disk=false){
 const s=current.value!,link=handles.get(s.id)
 if(!confirm(disk?'永久删除磁盘文件 '+link?.file.name+'？':'从本机曲库移除「'+s.title+'」？磁盘文件会保留。'))return
 try{if(disk&&link){
 if(await (await link.file.getFile()).text()!==link.raw)throw Error('文件内容已变化，请重新扫描')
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
<label class="search"><Search/><input type="search" v-model="q" aria-label="搜索歌名、歌手或歌词" placeholder="歌名、歌手、歌词或假名" @keydown.enter="!$event.isComposing&&visible.length&&select(visible[0].id,visible[0].index)"></label>
<button class="nav" :class="{active:!liked}" @click="liked=false"><BookOpen/>我的曲库<i/>{{songs.length}}</button>
<button class="nav" :class="{active:liked}" @click="liked=true"><Heart/>我的收藏<i/>{{songs.filter(x=>x.fav).length}}</button>
<div class="caption">{{liked?'我的收藏':'本地歌曲'}}<i/><button title="导入歌词" aria-label="导入歌词" @click="start()"><Plus/></button></div>
<div class="list">
<button v-for="(s,i) in visible" :key="s.id" :class="['song',{chosen:s.id===id}]" @click="select(s.id,s.index)"><span class="num">{{String(i+1).padStart(2,'0')}}</span><span class="songname">{{s.title}}<small>{{s.artist||'未填歌手'}}</small><small class="snippet" v-if="s.snippet">{{s.snippet}}</small></span><i/><Heart v-if="s.fav" class="heart" :size="14"/></button>
<p v-if="!visible.length">{{q?'没有匹配的歌曲':liked?'点击爱心收藏歌曲':'导入第一首歌词'}}</p></div>
<button class="primary add" @click="start()"><Plus/>导入歌词</button>
<button class="nav storage" @click="panel='store';drawer=false"><FolderOpen/>曲库管理<i/><Ellipsis/></button>
</aside>
<main>
<div class="toolbar">
<button class="mobile" v-if="!focus" @click="drawer=true"><Menu/>曲库</button>
<span class="desktop crumb"><BookOpen/> {{focus?'专注阅读':liked?'我的收藏':'我的曲库'}}</span><i/>
<template v-if="current">
<button :title="current.fav?'取消收藏':'收藏'" @click="star(id)"><Heart :class="{heart:current.fav}"/></button>
<button @click="start(true)"><Pencil/>编辑</button>
<button title="歌曲操作" @click="toggle('more')"><Ellipsis/></button></template>
<button v-if="focus" @click="focus=false"><Minimize2/>退出</button></div>
<div class="popover more" v-if="panel==='more'&&current"><button @click="exportSong"><Download/>导出 TXT</button><button @click="remove()"><Trash2/>从曲库移除</button><button v-if="handles.has(id)" @click="remove(true)">删除磁盘原文件</button></div>
<template v-if="current">
<div class="songhead" v-if="!focus">
<h1>{{current.title}}</h1><div class="artist">{{current.artist||'未填歌手'}}</div>
<div class="switches"><button v-for="(s,i) in labels" :aria-pressed="prefs.on[i]" :class="{active:prefs.on[i]}" @click="prefs.on[i]=!prefs.on[i]"><Check v-if="prefs.on[i]"/>{{s}}</button></div>
</div>
<div class="paper" ref="reader" @pointerdown="drag" @click="panel==='more'&&(panel='')" tabindex="0">
<div v-if="!prefs.on.some(Boolean)" class="empty">请选择要显示的内容<button @click="prefs.on[0]=true">显示原文</button></div>
<div v-else-if="!prefs.on[0]&&!prefs.on[1]&&!(prefs.on[2]&&current.lines.some(l=>l.words.some(w=>w.rom)))&&!(prefs.on[3]&&current.lines.some(l=>l.zh))" class="empty">该内容尚未填写<button @click="start(true)">编辑歌词</button></div>
<template v-else><div class="line" :class="{hit:i===matchLine}" v-for="(line,i) in current.lines" :key="i"><Verse :line="line" :on="prefs.on" :space="prefs.space"/></div></template>
</div>
</template>
<div v-else class="empty"><Music2/>{{ready?'曲库里还没有歌曲':'打开曲库中…'}}<button class="primary" @click="start()">导入歌词</button></div>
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
<template v-if="canFolder"><h3>本地文件夹</h3><p>连接后可直接读写 TXT。重新打开页面后需重新连接，未连接时编辑仅保存到浏览器。</p>
<div class="flex"><button :disabled="busy" @click="scan(true)"><FolderOpen/>{{folderName||'选择文件夹'}}</button><button v-if="folderName" @click="scan()"><RefreshCw/>刷新曲库</button></div></template>
<h3>曲库备份</h3><p>包含本机歌曲、收藏和阅读设置。清除浏览器数据前请先备份。恢复到其他设备后，两端独立保存。</p>
<div class="flex"><button @click="backup"><Archive/>备份 JSON</button><button @click="restoreInput?.click()"><Upload/>恢复备份</button></div>
<input type="file" hidden accept=".json" ref="restoreInput" @change="restore">
</div></section></div>
<Editor v-if="panel==='editor'" :txt="editSong" :busy="busy||!ready" @close="panel=''" @save="commit"/>
<div class="toast" role="status" v-if="failure||notice">{{failure||notice}}</div>
</div>
</template>


