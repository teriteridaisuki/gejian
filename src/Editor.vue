<script setup lang="ts">
import {ref,computed} from 'vue'
import {X,Upload,Copy,Download,Plus,Check} from 'lucide-vue-next'
import {parse,plain,encode,encodeLine,example,guidance,type Doc,type Word} from './lyrics'
import Verse from './Verse.vue'
import {download} from './storage'
import {readUtf8} from './library'
const props=defineProps<{txt:string,busy:boolean}>()
const emit=defineEmits<{close:[],save:[string,boolean]}>()
const mode=ref('模板'),raw=ref(props.txt),name=ref(''),person=ref(''),editing=ref(!!props.txt)
const doc=ref<Doc>(props.txt?parse(props.txt):{title:'',artist:'',lines:[]})
const li=ref(0),wi=ref(0),error=ref(''),msg=ref(''),guide=ref(false)
const line=computed(()=>doc.value.lines[li.value]),word=computed(()=>line.value?.words[wi.value])
const field=ref<HTMLInputElement>(),selection=ref<HTMLInputElement>()
async function file(e:Event){
 const f=(e.target as HTMLInputElement).files?.[0];if(!f)return
 try{
  raw.value=await readUtf8(f);name.value=f.name.replace(/\.txt$/i,'');mode.value=/^\s*\[歌名\]/.test(raw.value)?'模板':'原文';error.value=''
 }catch(err){error.value=String(err)}
 finally{(e.target as HTMLInputElement).value=''}
}
function edit(){
 try{let d=parse(mode.value==='原文'?plain(raw.value):raw.value)
 d.title ||= name.value;d.artist ||= person.value;doc.value=d
 li.value=wi.value=0;editing.value=true;error.value=''
 }catch(e){error.value=String(e)}
}
function back(){raw.value=encode(doc.value);mode.value='模板';editing.value=false;error.value=''}
function finish(copy=false){
 try{const t=encode(doc.value);if(!doc.value.title.trim())throw Error('请填写歌名')
 if(doc.value.lines.some(l=>l.words.some(w=>!w.parts.length||w.parts.some(p=>!p.text))))throw Error('请补齐空白词或移除它')
 const checked=parse(t);if(!checked.title)throw Error('请填写歌名');error.value='';emit('save',encode(checked),copy)
 }catch(e){error.value=String(e)}
}
function split(i:number,e:MouseEvent){
 const el=(e.currentTarget as HTMLElement).parentElement!.querySelector('input')!
 const p=word.value.parts[i],a=el.selectionStart??0,b=el.selectionEnd??a
 if(!a&&a===b||a===p.text.length){msg.value='先在原文框内定位光标或选中汉字';return}
 const pieces=[p.text.slice(0,a),p.text.slice(a,b),p.text.slice(b)].filter(Boolean).map(text=>({text,kana:''}))
 word.value.parts.splice(i,1,...pieces);msg.value='已分开字片，请给对应汉字填写假名'
}
function divide(i:number){
 const parts=word.value.parts.splice(i);word.value.rom=''
 line.value.words.splice(wi.value+1,0,{parts,rom:''});msg.value='拆分后请补全两个词的罗马音'
}
function join(){
 const after=line.value.words.splice(wi.value+1,1)[0]
 word.value.parts.push(...after.parts);word.value.rom+=after.rom;msg.value='已合并，请核对读音'
}
function change(w:Word,k:number){w.parts[k].kana='';w.rom='';msg.value='原文已改，请重新核对假名和罗马音'}
function close(){if((editing.value?encode(doc.value):raw.value)!==props.txt&&!confirm('放弃未保存的修改？'))return;emit('close')}
async function copy(){try{await navigator.clipboard.writeText(guidance);msg.value='已复制 AI 整理提示词'}catch{guide.value=true}}
</script>
<template>
<div class="veil"><section class="dialog editor" role="dialog" aria-label="歌词编辑器">
<header><h2>{{props.txt?'编辑歌词':'导入歌词'}}</h2><button :disabled="busy" aria-label="关闭" @click="close"><X/></button></header>
<div class="body">
<template v-if="!editing">
<div class="flex"><button v-for="m in ['模板','原文']" :class="{active:mode===m}" @click="mode=m">{{m==='模板'?'标准模板':'普通日文'}}</button>
<input ref="field" type="file" hidden accept=".txt,text/plain" @change="file"><button @click="field?.click()"><Upload/>选择 TXT</button></div>
<p>{{mode==='模板'?'用 / 分词，{汉字|假名} 标音，词尾 [罗马音]。译文另起一行，以 > 开头。':'一行一句，空行分段。下一步可以手动拆词、添加假名和译文。'}}</p>
<div class="flex" v-if="mode==='原文'"><input v-model="name" placeholder="歌名"><input v-model="person" placeholder="歌手"></div>
<textarea rows="11" v-model="raw" :placeholder="mode==='模板'?example:'粘贴日文原文'" aria-label="导入文本"></textarea>
<div class="flex"><button @click="download('歌词模板.txt',example)"><Download/>示例模板</button><button class="desktop" @click="copy"><Copy/>复制 AI 整理提示词</button></div>
<textarea v-if="guide" readonly :value="guidance" @focus="($event.target as HTMLTextAreaElement).select()"></textarea>
</template>
<template v-else>
<div class="flex"><label>歌名<input v-model="doc.title" placeholder="歌名"></label><label>歌手<input v-model="doc.artist" placeholder="歌手"></label></div>
<div class="lines"><button v-for="(l,i) in doc.lines" :key="i" :class="{active:i===li}" @click="li=i;wi=0;msg=''">{{i+1}}　{{l.words.flatMap(w=>w.parts.map(p=>p.text)).join('')||'— 分段 —'}}</button></div>
<template v-if="line?.words.length">
<Verse :line="line" :on="[true,true,true,true]" space class="preview"/>
<div class="flex"><button v-for="(w,i) in line.words" :class="{active:i===wi}" @click="wi=i;msg=''">{{w.parts.map(p=>p.text).join('')}}</button></div>
<template v-if="word">
<p>选中原文中的汉字再点「分字」，可只给所选部分注音。</p>
<div class="flex" v-for="(part,k) in word.parts"><label>原文字片<input v-model="part.text" @input="change(word,k)"></label><label>上方假名<input v-model="part.kana" placeholder="可留空"></label>
<button @mousedown.prevent @click="split(k,$event)">分字</button><button v-if="k" @click="divide(k)">从此拆词</button>
<button v-if="word.parts.length>1" @click="word.parts.splice(k,1);word.rom=''">移除字片</button></div>
<div class="flex"><label>整词罗马音<input v-model="word.rom"></label><button v-if="wi+1<line.words.length" @click="join">合并下一个词</button></div>
<label>本句中文翻译<input v-model="line.zh"></label>
</template></template>
</template>
<p v-if="msg">{{msg}}</p>
</div>
<div class="error" v-if="error">{{error}}</div>
<footer><button v-if="editing" @click="back">编辑全文</button><button v-if="editing" @click="download('草稿.txt',encode(doc))">导出草稿</button><span style="flex:1"></span>
<button v-if="editing&&props.txt" :disabled="busy" @click="finish(true)">另存副本</button>
<button class="primary" :disabled="busy" @click="editing?finish():edit()"><Check/>{{editing?'保存歌曲':'校验并编辑'}}</button></footer>
</section></div>
</template>

