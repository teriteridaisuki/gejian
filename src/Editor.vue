<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { X, Upload, Copy, Download, Check, Plus, Trash2 } from 'lucide-vue-next'
import { parse, parsePlain, encode, example, guidance, type Doc, type Word } from './lyrics'
import Verse from './Verse.vue'
import { download } from './storage'
import { readUtf8 } from './library'

const props = defineProps<{ txt: string; busy: boolean }>()
const emit = defineEmits<{ close: []; save: [string, boolean] }>()

const mode = ref<'模板' | '原文'>('模板')
const allowCompat = ref(!props.txt)
const raw = ref(props.txt)
const name = ref('')
const person = ref('')
const editing = ref(!!props.txt)
const doc = ref<Doc>(props.txt ? parse(props.txt) : { title: '', artist: '', lines: [] })
const initialDocText = props.txt ? encode(doc.value) : ''

const li = ref(0)
const wi = ref(0)
const error = ref('')
const msg = ref('')
const guide = ref(false)

const line = computed(() => doc.value.lines[li.value])
const word = computed(() => line.value?.words[wi.value])
const field = ref<HTMLInputElement>()

// Preserve per-part text selection across mobile blur/touch events.
const savedSelections = new Map<number, { start: number; end: number; text: string }>()

function recordSelection(partIndex: number, el: HTMLInputElement | null) {
  if (!el) return
  savedSelections.set(partIndex, {
    start: el.selectionStart ?? 0,
    end: el.selectionEnd ?? 0,
    text: el.value,
  })
}

function selectWordFromPreview(index: number) {
  wi.value = index
  savedSelections.clear()
  msg.value = ''
}

function selectLine(index: number) {
  li.value = index
  wi.value = 0
  savedSelections.clear()
  msg.value = ''
}

function looksLikeTemplate(input: string): boolean {
  const trimmed = input.replace(/^\uFEFF/, '').trim()
  if (/^[\[［](歌名|歌手)[\]］]/.test(trimmed)) return true
  const lines = trimmed.split(/\r\n?|\n/)
  return lines.length >= 2 && /^```[^\n]*$/.test(lines[0].trim()) && /^```$/.test(lines[lines.length - 1].trim())
}

async function file(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  try {
    raw.value = await readUtf8(f)
    name.value = f.name.replace(/\.txt$/i, '')
    mode.value = looksLikeTemplate(raw.value) ? '模板' : '原文'
    allowCompat.value = mode.value === '模板'
    error.value = ''
  } catch (err) {
    error.value = String(err)
  } finally {
    input.value = ''
  }
}

function edit() {
  try {
    if (mode.value === '原文' && looksLikeTemplate(raw.value)) {
      if (confirm('检测到内容似乎包含标准模板格式，是否切换到「标准模板」模式解析？')) {
        mode.value = '模板'
        allowCompat.value = true
      }
    }
    const d = mode.value === '原文' ? parsePlain(raw.value) : parse(raw.value, { compat: allowCompat.value })
    d.title ||= name.value.trim()
    d.artist ||= person.value.trim()
    doc.value = d
    li.value = 0
    wi.value = 0
    savedSelections.clear()
    editing.value = true
    error.value = ''
    msg.value = ''
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function back() {
  raw.value = encode(doc.value)
  mode.value = '模板'
  allowCompat.value = false
  editing.value = false
  savedSelections.clear()
  error.value = ''
}

function finish(copy = false) {
  try {
    if (!doc.value.title.trim()) throw Error('请填写歌名')
    if (doc.value.lines.some((l) => l.words.some((w) => !w.parts.length || w.parts.some((p) => !p.text)))) {
      throw Error('请补齐空白词或移除它')
    }
    if (!doc.value.lines.some((l) => l.words.length > 0)) {
      throw Error('请填写至少一句原文')
    }
    const encoded = encode(doc.value)
    const checked = parse(encoded)
    if (!checked.title) throw Error('请填写歌名')
    error.value = ''
    emit('save', encode(checked), copy)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function split(i: number, e: MouseEvent) {
  const row = (e.currentTarget as HTMLElement).parentElement
  const el = row?.querySelector('input') ?? null
  const p = word.value.parts[i]
  const saved = savedSelections.get(i)

  let start = el?.selectionStart ?? 0
  let end = el?.selectionEnd ?? start

  if (el && document.activeElement !== el && saved && saved.text === p.text) {
    start = saved.start
    end = saved.end
  } else if (start === 0 && end === 0 && saved && saved.text === p.text) {
    start = saved.start
    end = saved.end
  }

  const isFullSelected = start === 0 && end === p.text.length
  const isAtEdge = start === end && (start === 0 || start === p.text.length)
  if (isFullSelected || isAtEdge) {
    msg.value = '先在原文框内定位光标或选中部分汉字（不能全选整个字片）'
    return
  }

  const pieces = [p.text.slice(0, start), p.text.slice(start, end), p.text.slice(end)]
    .filter(Boolean)
    .map((text) => ({ text, kana: '' }))
  if (pieces.length <= 1) {
    msg.value = '未检测到可拆分的字片范围'
    return
  }
  word.value.parts.splice(i, 1, ...pieces)
  savedSelections.clear()
  msg.value = '已分开字片，请给对应汉字填写假名'
}

function divide(i: number) {
  const parts = word.value.parts.splice(i)
  word.value.rom = ''
  line.value.words.splice(wi.value + 1, 0, { parts, rom: '' })
  savedSelections.clear()
  msg.value = '拆分后请补全两个词的罗马音'
}

function join() {
  const after = line.value.words.splice(wi.value + 1, 1)[0]
  word.value.parts.push(...after.parts)
  const left = word.value.rom.trim()
  const right = after.rom.trim()
  word.value.rom = left && right ? left + ' ' + right : left + right
  savedSelections.clear()
  msg.value = left && right ? '已合并并保留罗马音空格，请核对读音' : '已合并，请核对读音'
}

function change(w: Word, k: number, e: Event) {
  w.parts[k].kana = ''
  w.rom = ''
  recordSelection(k, e.target as HTMLInputElement)
  msg.value = '原文已改，请重新核对假名和罗马音'
}

function insertLine(offset: 0 | 1, stanza = false) {
  const target = li.value + offset
  const newLine = stanza
    ? { words: [], zh: '' }
    : { words: [{ parts: [{ text: '新句', kana: '' }], rom: '' }], zh: '' }
  doc.value.lines.splice(target, 0, newLine)
  li.value = target
  wi.value = 0
  savedSelections.clear()
  msg.value = stanza ? '已插入分段空行' : '已插入新句，请修改原文'
}

function removeLine() {
  const target = doc.value.lines[li.value]
  if (!target) return
  if (target.words.length > 0 && doc.value.lines.filter((l) => l.words.length > 0).length <= 1) {
    msg.value = '至少需要保留一句歌词'
    return
  }
  doc.value.lines.splice(li.value, 1)
  if (li.value >= doc.value.lines.length) li.value = doc.value.lines.length - 1
  wi.value = 0
  savedSelections.clear()
  msg.value = '已删除当前行'
}

function isDirty(): boolean {
  if (editing.value) {
    try {
      return encode(doc.value) !== initialDocText
    } catch {
      return true
    }
  }
  if (props.txt) return raw.value !== props.txt
  return Boolean(raw.value || name.value.trim() || person.value.trim())
}

function close() {
  if (props.busy) return
  if (isDirty() && !confirm('放弃未保存的修改？')) return
  emit('close')
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    close()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

async function copy() {
  try {
    await navigator.clipboard.writeText(guidance)
    msg.value = '已复制 AI 整理提示词'
  } catch {
    guide.value = true
  }
}
</script>

<template>
  <div class="veil">
    <section class="dialog editor" role="dialog" aria-modal="true" aria-label="歌词编辑器">
      <header>
        <h2>{{ props.txt ? '编辑歌词' : '导入歌词' }}</h2>
        <button :disabled="busy" aria-label="关闭" @click="close"><X /></button>
      </header>
      <div class="body">
        <template v-if="!editing">
          <div class="flex">
            <button v-for="m in (['模板', '原文'] as const)" :key="m" :class="{ active: mode === m }" @click="mode = m">
              {{ m === '模板' ? '标准模板' : '普通日文' }}
            </button>
            <input ref="field" type="file" hidden accept=".txt,text/plain" @change="file" />
            <button @click="field?.click()"><Upload />选择 TXT</button>
          </div>
          <p>
            {{
              mode === '模板'
                ? '用 / 分词，{汉字|假名} 标音，词尾 [罗马音]。译文另起一行，以 > 开头。'
                : '一行一句，空行分段。下一步可以手动拆词、添加假名和译文。'
            }}
          </p>
          <div class="flex" v-if="mode === '原文'">
            <input v-model="name" placeholder="歌名" />
            <input v-model="person" placeholder="歌手" />
          </div>
          <textarea
            rows="11"
            v-model="raw"
            :placeholder="mode === '模板' ? example : '粘贴日文原文'"
            aria-label="导入文本"
          ></textarea>
          <div class="flex">
            <button @click="download('歌词模板.txt', example)"><Download />示例模板</button>
            <button class="desktop" @click="copy"><Copy />复制 AI 整理提示词</button>
          </div>
          <textarea
            v-if="guide"
            readonly
            :value="guidance"
            @focus="($event.target as HTMLTextAreaElement).select()"
          ></textarea>
        </template>
        <template v-else>
          <div class="flex">
            <label>歌名<input v-model="doc.title" placeholder="歌名" /></label>
            <label>歌手<input v-model="doc.artist" placeholder="歌手" /></label>
          </div>
          <div class="lines">
            <button
              v-for="(l, i) in doc.lines"
              :key="i"
              :class="{ active: i === li }"
              @click="selectLine(i)"
            >
              {{ i + 1 }}　{{ l.words.flatMap((w) => w.parts.map((p) => p.text)).join('') || '— 分段 —' }}
            </button>
          </div>
          <div class="flex lineActions">
            <button @click="insertLine(0)"><Plus />上方插句</button>
            <button @click="insertLine(1)"><Plus />下方插句</button>
            <button @click="insertLine(1, true)"><Plus />插入分段</button>
            <button @click="removeLine"><Trash2 />删除本行</button>
          </div>
          <template v-if="line?.words.length">
            <Verse
              :line="line"
              :on="[true, true, true, true]"
              space
              interactive
              :active-word="wi"
              class="preview"
              @select-word="selectWordFromPreview"
            />
            <div class="flex">
              <button
                v-for="(w, i) in line.words"
                :key="i"
                :class="{ active: i === wi }"
                @click="selectWordFromPreview(i)"
              >
                {{ w.parts.map((p) => p.text).join('') }}
              </button>
            </div>
            <template v-if="word">
              <p>点击预览区词语可快速切换；选中原文中的部分汉字再点「分字」，可只给所选部分注音。</p>
              <div class="flex" v-for="(part, k) in word.parts" :key="k">
                <label>
                  原文字片
                  <input
                    v-model="part.text"
                    @input="change(word, k, $event)"
                    @select="recordSelection(k, $event.target as HTMLInputElement)"
                    @keyup="recordSelection(k, $event.target as HTMLInputElement)"
                    @mouseup="recordSelection(k, $event.target as HTMLInputElement)"
                    @touchend="recordSelection(k, $event.target as HTMLInputElement)"
                  />
                </label>
                <label>
                  上方假名
                  <input v-model="part.kana" placeholder="可留空" />
                </label>
                <button @mousedown.prevent @click="split(k, $event)">分字</button>
                <button v-if="k" @click="divide(k)">从此拆词</button>
                <button v-if="word.parts.length > 1" @click="word.parts.splice(k, 1); word.rom = ''; savedSelections.clear()">
                  移除字片
                </button>
              </div>
              <div class="flex">
                <label>整词罗马音<input v-model="word.rom" /></label>
                <button v-if="wi + 1 < line.words.length" @click="join">合并下一个词</button>
              </div>
              <label>本句中文翻译<input v-model="line.zh" /></label>
            </template>
          </template>
          <p v-else class="stanzaNote">当前是分段空行，可在上方插入新句或删除该分段。</p>
        </template>
        <p v-if="msg">{{ msg }}</p>
      </div>
      <div class="error" v-if="error" role="alert">{{ error }}</div>
      <footer>
        <button v-if="editing" @click="back">编辑全文</button>
        <button v-if="editing" @click="download('草稿.txt', encode(doc))">导出草稿</button>
        <span class="spacer"></span>
        <button v-if="editing && props.txt" :disabled="busy" @click="finish(true)">另存副本</button>
        <button class="primary" :disabled="busy" @click="editing ? finish() : edit()">
          <Check />{{ editing ? '保存歌曲' : '校验并编辑' }}
        </button>
      </footer>
    </section>
  </div>
</template>
