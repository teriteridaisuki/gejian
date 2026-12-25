import { test, expect } from 'vitest'
import { parse } from '../src/lyrics'
import { findSong, indexSong, normalize } from '../src/search'

const doc = parse(
  '[歌名] 朝のノート\n[歌手] Nao\n\n{朝|あさ}の[asa no]/{光|ひかり}[hikari]\n> 清晨的光\n\n「{追|お}い{風|かぜ}」[oikaze]/と[to]/メモ[memo]\n> 顺风与便签\n空\n星～♪☆・物語'
)
const idx = indexSong(doc)
const hit = (s: string) => findSong(idx, normalize(s))?.index

test('title, artist, full-width and case', () => {
  expect(hit('朝ののーと')).toBe(-1)
  expect(hit('ＮＡＯ')).toBe(-1)
})

test('literal, reading, partial, whitespace, voicing and katakana', () => {
  for (const q of ['追い風とメモ', 'おいかぜとめも', 'オイカゼ と ﾒﾓ', 'かぜとめ', 'おいかせ\u3099']) {
    expect(hit(q)).toBe(2)
  }
  expect(hit('あさのひかり')).toBe(0)
})

test('translation and romaji retain line numbers', () => {
  expect(hit('顺风')).toBe(2)
  expect(hit('asa no hikari')).toBe(0)
})

test('unannotated text and empty queries', () => {
  expect(hit('空')).toBe(3)
  expect(hit('そら')).toBeUndefined()
  expect(hit('　')).toBe(-1)
  expect(hit('ひかりおいかぜ')).toBeUndefined()
})

test('ignores decorative lyric symbols', () => {
  expect(hit('星物語')).toBe(4)
  expect(hit('星♪物語')).toBe(4)
  expect(hit('星～☆物語')).toBe(4)
})
