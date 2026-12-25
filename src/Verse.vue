<script setup lang="ts">
import type { Line } from './lyrics'

const props = defineProps<{
  line: Line
  on: boolean[]
  space: boolean
  interactive?: boolean
  activeWord?: number
}>()

const emit = defineEmits<{
  selectWord: [index: number]
}>()

function onWordClick(index: number) {
  if (props.interactive) emit('selectWord', index)
}
</script>

<template>
  <div
    class="verse"
    v-if="line.words.length && on.some(Boolean)"
    :class="{ only: !on[0] && on[1] && !space, spaced: space && !on[0] }"
  >
    <div lang="ja" class="words" v-if="on[0] || on[1] || on[2]">
      <span
        v-for="(w, j) in line.words"
        :key="j"
        class="word"
        :class="{ clickable: interactive, picked: interactive && activeWord === j }"
        :role="interactive ? 'button' : undefined"
        :tabindex="interactive ? 0 : undefined"
        @click="onWordClick(j)"
        @keydown.enter.prevent="onWordClick(j)"
        @keydown.space.prevent="onWordClick(j)"
      >
        <span v-if="on[0] || on[1]" class="jp">
          <template v-for="(p, k) in w.parts" :key="k">
            <ruby v-if="on[0] && on[1] && p.kana">{{ p.text }}<rt>{{ p.kana }}</rt></ruby>
            <template v-else-if="!on[0] && p.kana">{{ p.kana }}</template>
            <span v-else :class="{ missing: !on[0] && /\p{Script=Han}/u.test(p.text) }">{{ p.text }}</span>
          </template>
        </span>
        <span class="roman" v-if="on[2] && (w.rom || line.words.some((x) => x.rom))">{{ w.rom || '\u00a0' }}</span>
      </span>
    </div>
    <div class="zh" v-if="on[3] && line.zh">{{ line.zh }}</div>
  </div>
  <div v-else-if="!line.words.length" class="stanza"></div>
</template>
