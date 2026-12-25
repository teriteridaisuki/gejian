import { parse, type Doc, type Song } from './lyrics'
import { indexSong, normalize, type SearchIndex } from './search'

export type CachedSong = {
  txt: string
  doc: Doc
  parseError: string
  search: SearchIndex
}

type MetaCacheEntry = {
  key: string
  fields: string[]
}

function fallbackDoc(txt: string, err: unknown): CachedSong {
  const rawLines = txt.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const titleMatch = rawLines[0]?.match(/^[\[［]歌名[\]］]\s*(.*)/)
  const doc: Doc = {
    title: titleMatch?.[1]?.trim() || '无法解析的歌曲',
    artist: '',
    lines: rawLines
      .filter((line) => line.trim())
      .map((line) => ({ words: [{ parts: [{ text: line, kana: '' }], rom: '' }], zh: '' })),
  }
  return {
    txt,
    doc,
    parseError: err instanceof Error ? err.message : String(err),
    search: indexSong(doc),
  }
}

export function createSongCache() {
  const entries = new Map<string, CachedSong>()
  const metaEntries = new Map<string, MetaCacheEntry>()
  let parseCount = 0
  let indexCount = 0

  function get(song: Pick<Song, 'id' | 'txt'>): CachedSong {
    const cached = entries.get(song.id)
    if (cached && cached.txt === song.txt) return cached

    let next: CachedSong
    try {
      parseCount++
      const doc = parse(song.txt)
      indexCount++
      next = {
        txt: song.txt,
        doc,
        parseError: '',
        search: indexSong(doc),
      }
    } catch (err) {
      indexCount++
      next = fallbackDoc(song.txt, err)
    }
    entries.set(song.id, next)
    return next
  }

  function getMeta(song: Pick<Song, 'id' | 'album' | 'tags'>): string[] {
    const album = song.album ?? ''
    const tags = song.tags ?? []
    const key = album + '\u0000' + tags.join('\u0001')
    const cached = metaEntries.get(song.id)
    if (cached && cached.key === key) return cached.fields
    const fields = [album, ...tags].map(normalize)
    metaEntries.set(song.id, { key, fields })
    return fields
  }

  function prune(activeIds: Iterable<string>) {
    const keep = activeIds instanceof Set ? activeIds : new Set(activeIds)
    for (const id of entries.keys()) {
      if (!keep.has(id)) entries.delete(id)
    }
    for (const id of metaEntries.keys()) {
      if (!keep.has(id)) metaEntries.delete(id)
    }
  }

  function clear() {
    entries.clear()
    metaEntries.clear()
  }

  return {
    get,
    getMeta,
    prune,
    clear,
    get size() {
      return entries.size
    },
    get stats() {
      return { parseCount, indexCount }
    },
    resetStats() {
      parseCount = 0
      indexCount = 0
    },
  }
}
