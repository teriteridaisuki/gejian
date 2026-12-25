import { checkBackup, type Song } from './lyrics'
import { names } from './groups'
import type { Versions } from './catalog'

export type Prefs = {
  theme: number
  on: boolean[]
  size: number
  gap: number
  space: boolean
}

export type LibraryMeta = {
  schemaVersion?: number
  rev: number
  catalogVersion: number
  versions: Versions
  groups: string[]
  current: string
  songIds: string[]
}

export type StoredLibrary =
  | { kind: 'empty' }
  | { kind: 'legacy'; raw: string }
  | { kind: 'corrupt'; source: 'legacy' | 'meta'; raw: string }
  | { kind: 'v2'; meta: LibraryMeta; prefs?: unknown; songs: Song[]; corruptSongCount: number }

export type LibraryPatch = {
  meta: Omit<LibraryMeta, 'rev' | 'songIds' | 'schemaVersion'>
  songIds: string[]
  upsert?: Song[]
  remove?: string[]
  replaceAll?: Song[]
  prefs?: Prefs
  migrateFromLegacy?: string
  forceReset?: boolean
}

export type StorageErrorCode = 'conflict' | 'quota' | 'permission' | 'unknown'

export class StorageError extends Error {
  code: StorageErrorCode
  constructor(code: StorageErrorCode, message: string) {
    super(message)
    this.name = 'StorageError'
    this.code = code
  }
}

export function classifyStorageError(err: unknown): StorageError {
  if (err instanceof StorageError) return err
  const name = (err as { name?: string } | null)?.name || ''
  if (name === 'QuotaExceededError') {
    return new StorageError('quota', '本机存储空间不足，请先导出 JSON 备份并清理浏览器空间')
  }
  if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'NotAllowedError') {
    return new StorageError('permission', '浏览器存储权限异常，请检查隐私模式或站点权限')
  }
  const msg = err instanceof Error ? err.message : String(err || '')
  if (/另一窗口/.test(msg)) {
    return new StorageError('conflict', '另一窗口修改了曲库，请导出草稿并刷新')
  }
  return new StorageError('unknown', msg ? '本机存储失败：' + msg : '本机存储失败，请先导出备份并刷新，避免丢失修改')
}

const SONG_PREFIX = 'song:'

let dbPromise: Promise<IDBDatabase> | null = null
function getDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('gejian-library', 1)
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('library')) {
          req.result.createObjectStore('library')
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => {
        dbPromise = null
        reject(classifyStorageError(req.error))
      }
    })
  }
  return dbPromise
}

let revision = 0

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(classifyStorageError(req.error))
  })
}

function cloneSong(song: Song): Song {
  const out: Song = { id: song.id, txt: song.txt, fav: song.fav }
  if (song.album !== undefined) out.album = song.album
  if (song.tags !== undefined) out.tags = [...song.tags]
  if (song.lists !== undefined) out.lists = [...song.lists]
  if (song.disk !== undefined) out.disk = { dir: song.disk.dir, name: song.disk.name }
  return out
}

function clonePrefs(prefs: Prefs): Prefs {
  return {
    theme: prefs.theme,
    on: [...prefs.on],
    size: prefs.size,
    gap: prefs.gap,
    space: prefs.space,
  }
}

function cloneMeta(meta: LibraryMeta): LibraryMeta {
  return {
    schemaVersion: 2,
    rev: meta.rev,
    catalogVersion: meta.catalogVersion,
    versions: { ...meta.versions },
    groups: [...meta.groups],
    current: meta.current,
    songIds: [...meta.songIds],
  }
}

function validNames(value: unknown) {
  try {
    names(value)
    return true
  } catch {
    return false
  }
}

// Loading and the recovery transaction must agree on whether a record is usable.
function isValidMeta(value: unknown): value is LibraryMeta {
  if (!value || typeof value !== 'object') return false
  const m = value as Partial<LibraryMeta>
  return Number.isInteger(m.rev) && Array.isArray(m.songIds) &&
    m.songIds.every(id => typeof id === 'string' && id.length > 0) &&
    new Set(m.songIds).size === m.songIds.length && validNames(m.groups)
}

function isValidStoredSong(value: unknown): value is Song {
  if (!value || typeof value !== 'object') return false
  const s = value as Partial<Song>
  return typeof s.id === 'string' && s.id.length > 0 && typeof s.txt === 'string' && typeof s.fav === 'boolean' &&
    validNames(s.tags) && validNames(s.lists) && (s.album === undefined || typeof s.album === 'string')
}

function parseLegacyEntry(legacyEntry: unknown): { ok: true; raw: string } | { ok: false; raw: string } {
  const raw = (legacyEntry as { data?: unknown } | null)?.data
  if (typeof raw !== 'string') return { ok: false, raw: String(raw ?? '') }
  try {
    checkBackup(raw)
    return { ok: true, raw }
  } catch {
    return { ok: false, raw }
  }
}

// Handles stay in this browser and are never included in exported backups.
export async function directoryId(dir: FileSystemDirectoryHandle): Promise<string> {
  const database = await getDb()
  const records: { id: string; handle: FileSystemDirectoryHandle }[] =
    (await reqPromise(database.transaction('library').objectStore('library').get('directories'))) ?? []

  const healthy: { id: string; handle: FileSystemDirectoryHandle }[] = []
  let matchedId = ''
  let droppedInvalid = false

  for (const record of records) {
    if (!record || typeof record.id !== 'string' || !record.handle) {
      droppedInvalid = true
      continue
    }
    try {
      if (await dir.isSameEntry(record.handle)) {
        matchedId = record.id
      }
      healthy.push(record)
    } catch {
      droppedInvalid = true
    }
  }

  if (matchedId) {
    if (droppedInvalid) {
      const tx = database.transaction('library', 'readwrite')
      tx.objectStore('library').put(healthy, 'directories')
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(classifyStorageError(tx.error))
      })
    }
    return matchedId
  }

  const id = crypto.randomUUID()
  const tx = database.transaction('library', 'readwrite')
  tx.objectStore('library').put([...healthy, { id, handle: dir }], 'directories')
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(classifyStorageError(tx.error))
  })
  return id
}

export async function loadLibrary(): Promise<StoredLibrary> {
  const database = await getDb()
  const tx = database.transaction('library', 'readonly')
  const store = tx.objectStore('library')

  const [legacyEntry, metaEntry, prefsEntry] = await Promise.all([
    reqPromise(store.get('state')),
    reqPromise(store.get('meta')),
    reqPromise(store.get('prefs')),
  ])

  // Always check v2 'meta' first: a healthy v2 library must ignore any legacy or corrupt 'state' record.
  if (metaEntry !== undefined) {
    if (!isValidMeta(metaEntry)) {
      const songKeys = await reqPromise(store.getAllKeys(IDBKeyRange.bound(SONG_PREFIX, SONG_PREFIX + '\uffff')))
      const songEntries = await Promise.all(
        songKeys.map(async (key) => ({ key: String(key), value: await reqPromise(store.get(key)) }))
      )
      return {
        kind: 'corrupt',
        source: 'meta',
        raw: JSON.stringify({ meta: metaEntry, prefs: prefsEntry, songs: songEntries }),
      }
    }

    const meta = metaEntry
    revision = meta.rev || 0
    const songs: Song[] = []
    let corruptSongCount = 0

    if (meta.songIds.length > 0) {
      const loaded = await Promise.all(meta.songIds.map((id) => reqPromise(store.get(SONG_PREFIX + id))))
      for (const [index, item] of loaded.entries()) {
        if (isValidStoredSong(item) && item.id === meta.songIds[index]) songs.push(item)
        else corruptSongCount++
      }
    }

    return {
      kind: 'v2',
      meta,
      prefs: prefsEntry,
      songs,
      corruptSongCount,
    }
  }

  // Only inspect legacy 'state' when no v2 'meta' exists.
  if (legacyEntry !== undefined) {
    const legacy = parseLegacyEntry(legacyEntry)
    if (!legacy.ok) {
      revision = (legacyEntry as { rev?: number } | null)?.rev || 0
      return { kind: 'corrupt', source: 'legacy', raw: legacy.raw }
    }
    revision = (legacyEntry as { rev?: number } | null)?.rev || 0
    return { kind: 'legacy', raw: legacy.raw }
  }

  revision = 0
  return { kind: 'empty' }
}

export async function savePrefs(prefs: Prefs): Promise<void> {
  const database = await getDb()
  const tx = database.transaction('library', 'readwrite')
  const store = tx.objectStore('library')
  const plainPrefs = clonePrefs(prefs)
  return new Promise<void>((resolve, reject) => {
    let failure: StorageError | undefined
    const req = store.put(plainPrefs, 'prefs')
    req.onerror = () => {
      failure = classifyStorageError(req.error)
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(failure || classifyStorageError(tx.error))
    tx.onerror = () => reject(failure || classifyStorageError(tx.error))
  })
}

export async function commitLibrary(patch: LibraryPatch): Promise<void> {
  const database = await getDb()
  const tx = database.transaction('library', 'readwrite')
  const store = tx.objectStore('library')
  const nextRev = patch.forceReset ? 1 : revision + 1
  const nextMeta = cloneMeta({
    ...patch.meta,
    schemaVersion: 2,
    songIds: patch.songIds,
    rev: nextRev,
  })
  const plainPrefs = patch.prefs ? clonePrefs(patch.prefs) : undefined
  const upsertList = patch.upsert?.map(cloneSong)
  const replaceList = patch.replaceAll?.map(cloneSong)
  const removeList = patch.remove ? [...patch.remove] : undefined

  return new Promise<void>((resolve, reject) => {
    let failure: StorageError | undefined

    const writeReplacement = () => {
      const keysReq = store.getAllKeys(IDBKeyRange.bound(SONG_PREFIX, SONG_PREFIX + '\uffff'))
      keysReq.onerror = () => {
        failure = classifyStorageError(keysReq.error)
        tx.abort()
      }
      keysReq.onsuccess = () => {
        for (const key of keysReq.result) {
          store.delete(key)
        }
        for (const song of replaceList!) {
          store.put(song, SONG_PREFIX + song.id)
        }
        store.put(nextMeta, 'meta')
        if (plainPrefs) store.put(plainPrefs, 'prefs')
      }
    }

    const writeAll = () => {
      if (patch.forceReset) {
        store.delete('state')
      }

      if (replaceList !== undefined) {
        writeReplacement()
        return
      }

      if (removeList) {
        for (const id of removeList) {
          store.delete(SONG_PREFIX + id)
        }
      }
      if (upsertList) {
        for (const song of upsertList) {
          store.put(song, SONG_PREFIX + song.id)
        }
      }
      store.put(nextMeta, 'meta')
      if (plainPrefs) store.put(plainPrefs, 'prefs')
    }

    if (patch.forceReset) {
      // Re-verify inside the same readwrite transaction that storage is still corrupted,
      // preventing a stale recovery tab from overwriting data already restored by another tab.
      const metaReq = store.get('meta')
      const stateReq = store.get('state')
      let metaDone = false
      let stateDone = false
      let metaVal: unknown
      let stateVal: unknown

      const verifyAndReset = () => {
        if (!metaDone || !stateDone) return
        if (metaVal !== undefined && isValidMeta(metaVal)) {
          failure = new StorageError('conflict', '另一窗口已完成恢复或修改了曲库，请刷新页面查看最新数据')
          tx.abort()
          return
        }
        if (metaVal === undefined && stateVal !== undefined && parseLegacyEntry(stateVal).ok) {
          failure = new StorageError('conflict', '另一窗口已完成恢复或修改了曲库，请刷新页面查看最新数据')
          tx.abort()
          return
        }
        writeAll()
      }

      metaReq.onerror = () => {
        failure = classifyStorageError(metaReq.error)
        tx.abort()
      }
      stateReq.onerror = () => {
        failure = classifyStorageError(stateReq.error)
        tx.abort()
      }
      metaReq.onsuccess = () => {
        metaVal = metaReq.result
        metaDone = true
        verifyAndReset()
      }
      stateReq.onsuccess = () => {
        stateVal = stateReq.result
        stateDone = true
        verifyAndReset()
      }
    } else {
      const checkReq = store.get(patch.migrateFromLegacy !== undefined ? 'state' : 'meta')
      checkReq.onerror = () => {
        failure = classifyStorageError(checkReq.error)
        tx.abort()
      }
      checkReq.onsuccess = () => {
        const currentRev = checkReq.result?.rev || 0
        if (currentRev !== revision) {
          failure = new StorageError('conflict', '另一窗口修改了曲库，请导出草稿并刷新')
          tx.abort()
          return
        }

        if (patch.migrateFromLegacy !== undefined) {
          // Preserve the initial migration backup permanently (write once only) and keep legacy 'state' intact
          // so accidental fallback to v1.0.0 still sees pre-migration songs while v1.1.0 always prefers 'meta'.
          const backupReq = store.get('migration-backup-v1')
          const prevReq = store.get('previous')
          backupReq.onerror = () => {
            failure = classifyStorageError(backupReq.error)
            tx.abort()
          }
          prevReq.onerror = () => {
            failure = classifyStorageError(prevReq.error)
            tx.abort()
          }
          backupReq.onsuccess = () => {
            if (backupReq.result === undefined) {
              store.put(
                { data: patch.migrateFromLegacy, rev: currentRev, migratedAt: new Date().toISOString() },
                'migration-backup-v1'
              )
            }
          }
          prevReq.onsuccess = () => {
            if (prevReq.result === undefined) {
              store.put({ data: patch.migrateFromLegacy, rev: currentRev }, 'previous')
            }
            writeAll()
          }
          return
        }

        writeAll()
      }
    }

    tx.oncomplete = () => {
      revision = nextRev
      resolve()
    }
    tx.onabort = () => reject(failure || classifyStorageError(tx.error))
    tx.onerror = () => reject(failure || classifyStorageError(tx.error))
  })
}

export function getRevision(): number {
  return revision
}

export function download(name: string, data: string, mime?: string) {
  const resolvedMime =
    mime || (name.toLowerCase().endsWith('.json') ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8')
  const url = URL.createObjectURL(new Blob([data], { type: resolvedMime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
