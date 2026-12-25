import { describe, it, expect } from 'vitest'
import { createSongCache } from '../src/songCache'
import { createDirectoryLinks } from '../src/directory'
import { classifyStorageError, StorageError } from '../src/storage'
import type { Song } from '../src/lyrics'

function makeSongs(count: number, linesPerSong = 30): Song[] {
  const line = '{今日|きょう}[kyou]/も[mo]/{空|そら}[sora]/が[ga]/{青|あお}い[aoi]\n> 今天的天空依然湛蓝'
  const body = Array.from({ length: linesPerSong }, () => line).join('\n')
  return Array.from({ length: count }, (_, i) => ({
    id: `song-${i}`,
    txt: `[歌名] 曲目${i}\n[歌手] 歌手${i % 10}\n\n${body}`,
    fav: false,
    tags: [`t${i % 5}`],
    album: `A${i % 3}`,
  }))
}

describe('song cache performance and isolation', () => {
  it.each([100, 500, 1000])('parses and indexes %i songs once and skips reparsing on metadata updates', (count) => {
    const cache = createSongCache()
    const songs = makeSongs(count)

    const t0 = performance.now()
    for (const s of songs) {
      cache.get(s)
      cache.getMeta(s)
    }
    const initialMs = performance.now() - t0
    expect(cache.stats.parseCount).toBe(count)
    expect(cache.stats.indexCount).toBe(count)
    expect(cache.size).toBe(count)

    // Simulate starring a song and changing tags/album across the library.
    cache.resetStats()
    const t1 = performance.now()
    for (const s of songs) {
      const updated = { ...s, fav: !s.fav, tags: [...(s.tags ?? []), '收藏'] }
      cache.get(updated)
      cache.getMeta(updated)
    }
    const metadataMs = performance.now() - t1
    expect(cache.stats.parseCount).toBe(0)
    expect(cache.stats.indexCount).toBe(0)
    expect(metadataMs).toBeLessThan(Math.max(initialMs, 200))

    // Changing only one song's txt reparses strictly that single song.
    cache.resetStats()
    const modified = { ...songs[0], txt: songs[0].txt + '\n> 修改' }
    cache.get(modified)
    expect(cache.stats.parseCount).toBe(1)
    expect(cache.stats.indexCount).toBe(1)
  })

  it('isolates broken songs without crashing the rest of the library', () => {
    const cache = createSongCache()
    const good = makeSongs(1, 2)[0]
    const bad: Song = { id: 'broken', txt: '[歌名] 坏歌词\n\n{未闭合', fav: false }

    const badResult = cache.get(bad)
    expect(badResult.parseError).toMatch(/缺少/)
    expect(badResult.doc.title).toBe('坏歌词')
    expect(badResult.doc.lines.length).toBeGreaterThan(0)

    const goodResult = cache.get(good)
    expect(goodResult.parseError).toBe('')
    expect(goodResult.doc.title).toBe('曲目0')
  })

  it('prunes removed songs to prevent memory leaks', () => {
    const cache = createSongCache()
    const songs = makeSongs(5, 2)
    songs.forEach((s) => cache.get(s))
    expect(cache.size).toBe(5)

    cache.prune(new Set(['song-1', 'song-3']))
    expect(cache.size).toBe(2)
  })
})

describe('directory safety and error classification', () => {
  it('deletes from the pinned directory handle even after switching active folder', async () => {
    const links = createDirectoryLinks()
    const removedA: string[] = []
    const removedB: string[] = []

    const folderA = {
      name: 'A',
      removeEntry: async (name: string) => {
        removedA.push(name)
      },
    } as unknown as FileSystemDirectoryHandle

    const folderB = {
      name: 'B',
      removeEntry: async (name: string) => {
        removedB.push(name)
      },
    } as unknown as FileSystemDirectoryHandle

    const fileA = {
      name: 'same.txt',
      getFile: async () => new Blob(['hello']),
    } as unknown as FileSystemFileHandle

    links.setFolder('dir-a', folderA)
    links.set('s1', { dir: 'dir-a', folder: folderA, file: fileA, raw: 'hello' })
    // Switch active folder before deleting s1 (simulate concurrent switch).
    links.setFolder('dir-b', folderB)
    // Re-attach s1 entry captured before switch (as if awaited during deletion).
    links.set('s1', { dir: 'dir-a', folder: folderA, file: fileA, raw: 'hello' })

    await links.deleteLinked('s1')
    expect(removedA).toEqual(['same.txt'])
    expect(removedB).toEqual([])
    expect(links.has('s1')).toBe(false)
  })

  it('classifies quota, conflict and permission storage errors clearly', () => {
    expect(classifyStorageError({ name: 'QuotaExceededError' }).code).toBe('quota')
    expect(classifyStorageError({ name: 'SecurityError' }).code).toBe('permission')
    expect(classifyStorageError(new Error('另一窗口修改了曲库')).code).toBe('conflict')
    expect(classifyStorageError(new StorageError('conflict', 'msg')).code).toBe('conflict')
  })
})
