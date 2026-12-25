<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { X, Check, Plus, Trash2, ListMusic, Tag } from 'lucide-vue-next'
import { details, splitTags } from './groups'
import { normalize } from './search'
import type { Song, Doc } from './lyrics'

const props = defineProps<{
  song?: Song & Doc
  items: (Song & Doc)[]
  groups: string[]
  editing: string
  tags: string[]
}>()

const emit = defineEmits<{
  close: []
  edit: [data: ReturnType<typeof details>, created: string[]]
  group: [name: string, selected: string[]]
}>()

const data = ref(details(props.song))
const input = ref('')
const name = ref(props.editing)
const error = ref('')
const created = ref<string[]>([])
const query = ref('')
const selected = ref(props.items.filter((s) => s.lists?.includes(props.editing)).map((s) => s.id))

const choices = computed(() => {
  const term = normalize(query.value)
  if (!term) return props.items
  return props.items.filter((s) =>
    normalize([s.title, s.artist, s.album ?? '', ...(s.tags ?? [])].join(' ')).includes(term)
  )
})

const options = computed(() => props.tags.filter((t) => !data.value.tags.includes(t)))

function toggle(a: string[], s: string) {
  const i = a.indexOf(s)
  if (i < 0) a.push(s)
  else a.splice(i, 1)
}

function addTags() {
  for (const t of splitTags(input.value)) {
    if (!data.value.tags.includes(t)) data.value.tags.push(t)
  }
  input.value = ''
}

function valid() {
  const n = name.value.trim()
  error.value = !n
    ? '请填写歌单名称'
    : [...props.groups, ...created.value].some(
          (s) => s !== props.editing && s.toLowerCase() === n.toLowerCase()
        )
      ? '已有同名歌单'
      : ''
  return !error.value
}

function newList() {
  if (!valid()) return
  const next = name.value.trim()
  created.value.push(next)
  data.value.lists.push(next)
  name.value = ''
}

function done() {
  if (props.song) {
    if (name.value.trim()) {
      newList()
      if (error.value) return
    }
    addTags()
    data.value.album = data.value.album.trim()
    emit('edit', data.value, created.value)
  } else if (valid()) {
    emit('group', name.value.trim(), selected.value)
  }
}

function remove() {
  if (confirm('删除歌单「' + props.editing + '」？所有歌曲仍保留在曲库。')) {
    emit('group', '', [])
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="veil">
    <section class="dialog organizer" role="dialog" aria-modal="true" aria-label="曲库整理">
      <header>
        <h2>{{ song ? '整理歌曲' : editing ? '管理歌单' : '新建歌单' }}</h2>
        <button aria-label="关闭" @click="emit('close')"><X /></button>
      </header>
      <div class="body">
        <template v-if="song">
          <div class="org-title">{{ song.title }}</div>
          <small>{{ song.artist }}</small>
          <h3><ListMusic />加入歌单</h3>
          <div class="pills">
            <button
              v-for="n in [...groups, ...created]"
              :key="n"
              :aria-pressed="data.lists.includes(n)"
              :class="{ active: data.lists.includes(n) }"
              @click="toggle(data.lists, n)"
            >
              <Check v-if="data.lists.includes(n)" />{{ n }}
            </button>
          </div>
          <div class="entry">
            <input
              placeholder="新建歌单"
              v-model="name"
              maxlength="48"
              @input="error = ''"
              @keydown.enter.prevent="!$event.isComposing && newList()"
            />
            <button aria-label="添加歌单" @click="newList"><Plus /></button>
          </div>
          <h3><Tag />标签</h3>
          <div class="pills" v-if="data.tags.length">
            <button
              class="active"
              v-for="t in data.tags"
              :key="t"
              :aria-label="'移除标签 ' + t"
              @click="toggle(data.tags, t)"
            >
              #{{ t }}<X />
            </button>
          </div>
          <div class="entry">
            <input
              placeholder="自定义标签，逗号分隔"
              v-model="input"
              @keydown.enter.prevent="!$event.isComposing && addTags()"
            />
            <button aria-label="添加标签" @click="addTags"><Plus /></button>
          </div>
          <div class="pills ideas">
            <button v-for="t in options" :key="t" @click="toggle(data.tags, t)">#{{ t }}</button>
          </div>
          <label>
            所属专辑（选填）
            <input v-model="data.album" placeholder="输入专辑名称" list="albums" />
          </label>
          <datalist id="albums">
            <option v-for="a in new Set(items.map((s) => s.album).filter(Boolean))" :key="a" :value="a" />
          </datalist>
        </template>
        <template v-else>
          <label>
            歌单名称
            <input v-model="name" maxlength="48" placeholder="例如：深夜电台" @input="error = ''" />
          </label>
          <h3>选择歌曲 · 已选 {{ selected.length }} 首</h3>
          <input v-model="query" placeholder="查找要加入的歌曲" type="search" />
          <label class="member" v-for="s in choices" :key="s.id">
            <input type="checkbox" v-model="selected" :value="s.id" />
            <span>{{ s.title }}<small>{{ s.artist }}</small></span>
          </label>
          <p v-if="!choices.length">暂无可选歌曲</p>
        </template>
      </div>
      <div class="error" v-if="error" role="alert">{{ error }}</div>
      <footer>
        <button v-if="!song && editing" @click="remove"><Trash2 />删除歌单</button>
        <span class="spacer"></span>
        <button @click="emit('close')">取消</button>
        <button class="primary" @click="done"><Check />保存</button>
      </footer>
    </section>
  </div>
</template>
