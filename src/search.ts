import type { Doc } from './lyrics'

// Preserve long vowel mark, small kana and voicing. Fold half-width kana first.
// Strip whitespace, punctuation, and common decorative lyric symbols while keeping meaningful marks.
const decorativeSymbols = /[~\u301c\uff5e\u266a\u266b\u266c\u2669\u2661\u2665\u2605\u2606\u30fb\u203b\u2020\u2021\u25cb\u25cf\u25ce\u25c7\u25c6\u25b3\u25b2\u25bd\u25bc]+/g

export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6\u30fd\u30fe]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/[\s\p{P}]+/gu, '')
    .replace(decorativeSymbols, '')
}

export type SearchRow = {
  index: number
  original: string
  kana: string
  roman: string
  zh: string
  fields: string[]
}

export type SearchIndex = {
  meta: string
  rows: SearchRow[]
}

export function indexSong(doc: Doc): SearchIndex {
  const rows = doc.lines.flatMap((line, index) => {
    if (!line.words.length) return []
    const parts = line.words.flatMap((w) => w.parts)
    const original = parts.map((p) => p.text).join('')
    const kana = parts.map((p) => p.kana || p.text).join('')
    const roman = line.words.map((w) => w.rom).join(' ')
    return [
      {
        index,
        original,
        kana,
        roman,
        zh: line.zh,
        fields: [original, kana, line.zh, roman].map(normalize),
      },
    ]
  })
  return { meta: normalize(doc.title + ' ' + doc.artist), rows }
}

export function findSong(song: SearchIndex, term: string) {
  if (!term || song.meta.includes(term)) return { index: -1, snippet: '' }
  for (const row of song.rows) {
    const match = row.fields.findIndex((f) => f.includes(term))
    if (match >= 0) {
      return {
        index: row.index,
        snippet: match === 2 ? row.zh : match === 3 ? row.roman : row.original,
      }
    }
  }
  return null
}
