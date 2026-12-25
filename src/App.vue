<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import {
  BookOpen,
  Heart,
  Search,
  Plus,
  FolderOpen,
  Settings2,
  Maximize2,
  Minimize2,
  Check,
  X,
  Pencil,
  Download,
  Trash2,
  Archive,
  Upload,
  RefreshCw,
  Music2,
  Ellipsis,
  ChevronDown,
  Menu,
  ListMusic,
  Tag,
} from 'lucide-vue-next'
import { parse, checkBackup, type Song } from './lyrics'
import { upgradeLibrary } from './samples'
import {
  loadLibrary,
  commitLibrary,
  savePrefs,
  classifyStorageError,
  download,
  directoryId,
  type Prefs,
  type LibraryPatch,
} from './storage'
import { createDirectoryLinks } from './directory'
import { diskMatches, diskText, readUtf8, restoreSongs, type DiskEntry } from './library'
import Verse from './Verse.vue'
import { findSong, normalize } from './search'
import { createSongCache } from './songCache'
import Editor from './Editor.vue'
import Organizer from './Organizer.vue'
import { fetchChanges, firstRelease, mergeCatalog, type Versions } from './catalog'
import { defaultLists, details, mergeGroups, updateList } from './groups'

const defaults = (): Prefs => ({ theme: 0, on: [true, true, true, true], size: 0, gap: 0, space: true })
const themes = ['暖白横线纸', '薄荷点阵纸', '深蓝方格纸']
const labels = ['原文', '假名', '罗马音', '中文']

const prefs = ref<Prefs>(defaults())
const songs = ref<Song[]>([])
const id = ref('')
const q = ref('')
const liked = ref(false)
const panel = ref('')
const drawer = ref(false)
const focus = ref(false)
const busy = ref(false)
const ready = ref(false)
const storageReachable = ref(false)
const notice = ref('')
const failure = ref('')

const reader = ref<HTMLElement>()
const restoreInput = ref<HTMLInputElement>()
const moreMenu = ref<HTMLElement>()
const moreBtn = ref<HTMLElement>()
const editSong = ref('')
const origin = ref('')

const groups = ref([...defaultLists])
const playlist = ref('')
const tag = ref('')
const album = ref('')
const editingList = ref('')
const matchLine = ref(-1)

const cache = createSongCache()
const dirLinks = createDirectoryLinks()

const entries = computed(() =>
  songs.value.map((song) => {
    const cached = cache.get(song)
    return {
      song: { ...song, ...cached.doc, parseError: cached.parseError },
      search: cached.search,
      metadata: cache.getMeta(song),
    }
  })
)

const items = computed(() => entries.value.map((e) => e.song))
const current = computed(() => items.value.find((s) => s.id === id.value))
const allTags = computed(() => [...new Set(songs.value.flatMap((s) => s.tags ?? []))])
const albums = computed(() => [...new Set(songs.value.flatMap((s) => (s.album ? [s.album] : [])))])
const term = computed(() => normalize(q.value))

const visible = computed(() =>
  entries.value.flatMap(({ song, search, metadata }) => {
    if (liked.value && !song.fav) return []
    if (playlist.value && !song.lists?.includes(playlist.value)) return []
    if (tag.value && !song.tags?.includes(tag.value)) return []
    if (album.value && song.album !== album.value) return []
    const hit =
      !term.value || metadata.some((x) => x.includes(term.value))
        ? { index: -1, snippet: '' }
        : findSong(search, term.value)
    return hit ? [{ ...song, ...hit }] : []
  })
)

watch(q, () => (matchLine.value = -1))
watch(
  () => songs.value.map((s) => s.id),
  (ids) => cache.prune(ids)
)

const density = computed(() => {
  const p = prefs.value
  return {
    '--offset': p.size + Math.max(0, 4 - p.on.filter(Boolean).length) + 'px',
    '--gap': p.gap + 6 + 'px',
  }
})

let noticeTimer = 0
function say(s: string) {
  notice.value = s
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => (notice.value = ''), 4200)
}

function readPrefs(p: any): Prefs {
  if (
    !p ||
    !Number.isInteger(p.theme) ||
    !themes[p.theme] ||
    !Array.isArray(p.on) ||
    p.on.length !== 4 ||
    p.on.some((v: any) => typeof v !== 'boolean') ||
    typeof p.space !== 'boolean' ||
    !Number.isInteger(p.size) ||
    p.size < -3 ||
    p.size > 10 ||
    !Number.isInteger(p.gap) ||
    p.gap < -4 ||
    p.gap > 22
  ) {
    throw Error('阅读设置格式错误')
  }
  return { theme: p.theme, on: [...p.on], space: p.space, size: p.size, gap: p.gap }
}

let versions: Versions = {}
const checking = ref(false)
const updateAvailable = ref(false)
let waitingWorker: ServiceWorker | null = null
let refreshingForUpdate = false

const snapshot = () =>
  JSON.stringify({
    version: 1,
    catalogVersion: 2,
    versions,
    songs: songs.value,
    groups: groups.value,
    settings: prefs.value,
    current: id.value,
  })

let queue = Promise.resolve()
function persistPatch(patch: Omit<LibraryPatch, 'meta' | 'songIds'> = {}) {
  if (!ready.value) return Promise.resolve()
  const fullPatch: LibraryPatch = {
    meta: {
      catalogVersion: 2,
      versions: { ...versions },
      groups: [...groups.value],
      current: id.value,
    },
    songIds: songs.value.map((s) => s.id),
    ...patch,
  }
  const op = queue.catch(() => {}).then(() => commitLibrary(fullPatch))
  queue = op
  op.then(
    () => {
      failure.value = ''
    },
    (err) => {
      failure.value = classifyStorageError(err).message
    }
  )
  return op
}

let prefsTimer = 0
function flushPrefs(immediate = false) {
  if (!ready.value) return
  clearTimeout(prefsTimer)
  const write = () => {
    savePrefs(prefs.value).then(
      () => {
        if (failure.value && !/另一窗口/.test(failure.value)) failure.value = ''
      },
      (err) => {
        failure.value = classifyStorageError(err).message
      }
    )
  }
  if (immediate) write()
  else prefsTimer = window.setTimeout(write, 180)
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshingForUpdate) window.location.reload()
  })
  navigator.serviceWorker
    .register('/sw.js')
    .then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) {
        waitingWorker = reg.waiting
        updateAvailable.value = true
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing
        if (!installing) return
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            waitingWorker = installing
            updateAvailable.value = true
          }
        })
      })
    })
    .catch(() => {})
}

function applyAppUpdate() {
  if (!waitingWorker || panel.value === 'editor') return
  refreshingForUpdate = true
  waitingWorker.postMessage({ type: 'SKIP_WAITING' })
}

async function checkUpdates(manual = false) {
  if (checking.value || busy.value || !ready.value) return
  checking.value = true
  try {
    const { changes, failed } = await fetchChanges(versions)
    const warning = failed ? '有 ' + failed + ' 首更新失败，可稍后重试' : ''
    if (!changes.length) {
      if (manual || failed) say(warning || '已是最新曲库')
      return
    }
    const beforeIds = new Set(songs.value.map((s) => s.id))
    const beforeSnapshot = snapshot()
    const result = await mergeCatalog(songs.value, versions, changes)
    if (busy.value || snapshot() !== beforeSnapshot || panel.value === 'editor') {
      if (manual) say('编辑完成后请再检查更新')
      return
    }
    const changed = result.songs.filter((s) => {
      if (!beforeIds.has(s.id)) return true
      const old = songs.value.find((x) => x.id === s.id)
      return old && old.txt !== s.txt
    })
    versions = result.versions
    songs.value = result.songs
    if (!current.value) id.value = songs.value[0]?.id || ''
    await persistPatch({ upsert: changed })
    if (manual || result.protectedCount || failed) {
      say(
        '新增 ' +
          result.added +
          ' 首，更新 ' +
          result.updated +
          ' 首，保留个人修改 ' +
          result.protectedCount +
          ' 首' +
          (warning ? '。' + warning : '')
      )
    }
  } catch {
    if (manual || !songs.value.length) say('未能更新，请联网后在曲库管理中重试')
  } finally {
    checking.value = false
  }
}

let damaged: string | undefined

function onGlobalPointerDown(e: PointerEvent) {
  if (panel.value !== 'more') return
  const target = e.target as Node | null
  if (target && (moreMenu.value?.contains(target) || moreBtn.value?.contains(target))) return
  panel.value = ''
}

function onGlobalKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && (panel.value === 'more' || panel.value === 'settings' || panel.value === 'store')) {
    panel.value = ''
  }
}

function onBeforeUnload() {
  if (prefsTimer) flushPrefs(true)
}

onMounted(async () => {
  window.addEventListener('pointerdown', onGlobalPointerDown)
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)
  registerServiceWorker()

  try {
    const loaded = await loadLibrary()
    storageReachable.value = true

    if (loaded.kind === 'corrupt') {
      damaged = loaded.raw
      ready.value = false
      failure.value = '本机曲库无法读取，请在曲库管理中恢复 JSON 备份'
      return
    }

    if (loaded.kind === 'legacy') {
      damaged = loaded.raw
      const stored = JSON.parse(loaded.raw)
      const upgrade = !stored?.catalogVersion
      versions = stored?.versions ?? (stored?.catalogVersion === 1 ? { ...firstRelease } : {})
      const b = checkBackup(loaded.raw)
      const existing = b.songs
      songs.value = upgrade ? await upgradeLibrary(existing) : existing
      groups.value = mergeGroups([], b.groups ?? defaultLists, songs.value)
      let prefsRecovered = false
      try {
        prefs.value = readPrefs(b.settings)
      } catch {
        prefs.value = defaults()
        prefsRecovered = true
      }
      id.value = stored.current || ''
      if (!current.value) id.value = songs.value[0]?.id || ''
      const legacyRaw = loaded.raw
      ready.value = true
      damaged = undefined
      await persistPatch({
        replaceAll: songs.value,
        prefs: prefs.value,
        migrateFromLegacy: legacyRaw,
      })
      if (prefsRecovered) say('阅读设置异常，已自动恢复默认设置，曲库数据未受影响')
    } else if (loaded.kind === 'v2') {
      versions = loaded.meta.versions ?? {}
      songs.value = loaded.songs
      groups.value = mergeGroups([], loaded.meta.groups ?? defaultLists, songs.value)
      let prefsRecovered = false
      if (loaded.prefs !== undefined) {
        try {
          prefs.value = readPrefs(loaded.prefs)
        } catch {
          prefs.value = defaults()
          prefsRecovered = true
        }
      }
      id.value = loaded.meta.current || ''
      if (!current.value) id.value = songs.value[0]?.id || ''
      ready.value = true
      if (prefsRecovered) {
        flushPrefs(true)
        say('阅读设置异常，已自动恢复默认设置，曲库数据未受影响')
      } else if (loaded.corruptSongCount > 0) {
        say('检测到 ' + loaded.corruptSongCount + ' 条损坏歌曲记录已跳过，其余歌曲不受影响')
      }
    } else {
      songs.value = []
      groups.value = [...defaultLists]
      id.value = ''
      ready.value = true
    }
    await checkUpdates()
  } catch {
    ready.value = false
    failure.value = storageReachable.value
      ? '本机曲库无法读取，请在曲库管理中恢复 JSON 备份'
      : '本机曲库无法读取，请检查浏览器存储权限后刷新'
  }
})

onUnmounted(() => {
  window.removeEventListener('pointerdown', onGlobalPointerDown)
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
  clearTimeout(prefsTimer)
  clearTimeout(noticeTimer)
})

watch(
  prefs,
  () => {
    if (!ready.value) return
    const el = reader.value
    const first =
      el && [...el.querySelectorAll<HTMLElement>('.line')].find((x) => x.offsetTop + x.offsetHeight > el.scrollTop)
    const dy = first && el ? first.offsetTop - el.scrollTop : 0
    nextTick(() => {
      if (el && first) el.scrollTop = first.offsetTop - dy
    })
    flushPrefs()
  },
  { deep: true }
)

function select(key: string, index = -1) {
  id.value = key
  drawer.value = false
  panel.value = ''
  matchLine.value = index
  nextTick(() => {
    const el = reader.value
    const row = el?.querySelector<HTMLElement>('.line.hit')
    if (el) el.scrollTop = row ? row.offsetTop - (el.clientHeight - row.offsetHeight) / 2 : 0
  })
  persistPatch()
}

function star(key: string) {
  const s = songs.value.find((x) => x.id === key)
  if (!s) return
  s.fav = !s.fav
  persistPatch({ upsert: [s] })
}

function browse(list = '', favorites = false) {
  playlist.value = list
  liked.value = favorites
  tag.value = ''
  album.value = ''
  q.value = ''
}

function manage(list = '') {
  editingList.value = list
  panel.value = 'group'
}

async function changeGroup(next: string, selected: string[]) {
  if (busy.value) return
  busy.value = true
  try {
    const old = editingList.value
    const before = new Map(songs.value.map((s) => [s.id, JSON.stringify(s.lists ?? [])]))
    songs.value = updateList(songs.value, old, next, selected)
    const changed = songs.value.filter((s) => JSON.stringify(s.lists ?? []) !== before.get(s.id))
    if (old) groups.value.splice(groups.value.indexOf(old), 1, ...(next ? [next] : []))
    else groups.value.push(next)
    browse(next)
    await persistPatch({ upsert: changed })
    panel.value = ''
    say(next ? '歌单已保存' : '已删除歌单，歌曲已保留')
  } catch {
    return
  } finally {
    busy.value = false
  }
}

async function organize(data: ReturnType<typeof details>, created: string[]) {
  if (busy.value) return
  const s = songs.value.find((x) => x.id === id.value)
  if (!s) return
  busy.value = true
  try {
    groups.value = mergeGroups(groups.value, created, [])
    Object.assign(s, data)
    await persistPatch({ upsert: [s] })
    panel.value = ''
    say('已保存歌曲分类')
  } catch {
    return
  } finally {
    busy.value = false
  }
}

watch(allTags, (v) => {
  if (!v.includes(tag.value)) tag.value = ''
})
watch(albums, (v) => {
  if (!v.includes(album.value)) album.value = ''
})

function toggle(key: string) {
  panel.value = panel.value === key ? '' : key
}

function start(edit = false) {
  origin.value = edit ? id.value : ''
  editSong.value = edit ? current.value!.txt : ''
  panel.value = 'editor'
  drawer.value = false
}

function filename(s: string) {
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120) + '.txt'
}

function exportSong() {
  const s = current.value!
  download(filename([s.artist, s.title].filter(Boolean).join(' - ')), s.txt)
  panel.value = ''
}

function backup() {
  download('歌笺-' + new Date().toISOString().slice(0, 10) + '.json', snapshot(), 'application/json;charset=utf-8')
  say('已生成本机曲库备份')
}

function replace(s: Song) {
  const i = songs.value.findIndex((v) => v.id === s.id)
  if (i < 0) songs.value.unshift(s)
  else songs.value[i] = s
}

async function restore(e: Event) {
  const el = e.target as HTMLInputElement
  const f = el.files?.[0]
  el.value = ''
  if (!f || busy.value) return
  busy.value = true
  try {
    if (!ready.value && !storageReachable.value) {
      throw Error('本机存储尚不可用，请检查浏览器存储权限并刷新')
    }
    const b = checkBackup(await readUtf8(f))
    const p = readPrefs(b.settings)
    const base = ready.value ? songs.value : []
    const existing = new Set(base.map((s) => s.id))
    const count = b.songs.filter((s) => existing.has(s.id)).length
    if (
      !confirm(
        '新增 ' +
          (b.songs.length - count) +
          ' 首，相同编号 ' +
          count +
          ' 首。同名不同编号会分别保留。将恢复阅读设置并先下载现有数据。继续？'
      )
    ) {
      return
    }
    const overwrite = count > 0 && confirm('确定：用备份覆盖相同编号的歌曲。取消：跳过相同编号。不会改写磁盘原件。')
    if (ready.value) backup()
    else download('歌笺-恢复前原始数据.json', damaged ?? JSON.stringify({ error: 'corrupted-storage' }), 'application/json;charset=utf-8')
    const next = restoreSongs(base, b.songs, overwrite, !b.groups)
    const keep = ready.value ? groups.value.filter((n) => !defaultLists.includes(n) || !b.groups || b.groups.includes(n)) : []
    const lists = mergeGroups(keep, b.groups ?? defaultLists, next)
    const currentId = next.find((s) => s.id === id.value)?.id ?? next[0]?.id ?? ''
    const nextVersions = ready.value ? versions : {}

    await queue.catch(() => {})
    await commitLibrary({
      meta: {
        catalogVersion: 2,
        versions: { ...nextVersions },
        groups: [...lists],
        current: currentId,
      },
      songIds: next.map((s) => s.id),
      replaceAll: next,
      prefs: p,
      forceReset: !ready.value,
    })

    if (overwrite) {
      for (const song of b.songs) dirLinks.remove(song.id)
    }
    songs.value = next
    groups.value = lists
    id.value = currentId
    versions = nextVersions
    ready.value = true
    damaged = undefined
    failure.value = ''
    prefs.value = p
    browse()
    panel.value = ''
    matchLine.value = -1
    if (reader.value) reader.value.scrollTop = 0
    say('已恢复到本机曲库')
  } catch (e) {
    alert('恢复未完成。' + String(e))
  } finally {
    busy.value = false
  }
}

const folderName = ref('')
const canFolder = 'showDirectoryPicker' in window

async function scan(pick = false) {
  if (busy.value || !ready.value) return
  busy.value = true
  try {
    if (pick || !dirLinks.getFolder()) {
      const next = await (window as any).showDirectoryPicker({ mode: 'readwrite' })
      const token = await directoryId(next)
      dirLinks.setFolder(token, next)
      folderName.value = next.name
    }
    const activeFolder = dirLinks.getFolder()!
    const activeDir = dirLinks.getDir()
    const errors: string[] = []
    const files: (DiskEntry & { file: FileSystemFileHandle })[] = []
    for await (const file of (activeFolder as any).values()) {
      if (file.kind !== 'file' || !file.name.toLowerCase().endsWith('.txt')) continue
      try {
        const raw = await readUtf8(await file.getFile())
        files.push({ file, name: file.name, raw, txt: diskText(file.name, raw) })
      } catch (e) {
        errors.push(file.name + ' ' + String(e))
      }
    }
    const matches = diskMatches(songs.value, activeDir, activeFolder.name, files)
    const previousLinks = dirLinks.snapshot()
    dirLinks.clear()
    let first = ''
    const changed: Song[] = []

    for (const { name, file, raw, txt } of files) {
      const old = matches.get(name)
      const same = old ?? songs.value.find((x) => x.id.startsWith('library-') && !x.disk && x.txt === txt)
      const key = same?.id ?? 'disk:' + crypto.randomUUID()
      if (old && !previousLinks.has(key) && old.txt !== txt && !confirm(name + ' 与本机副本不同。要用磁盘版本替换副本吗？')) {
        continue
      }
      const nextSong: Song = { id: key, txt, disk: { dir: activeDir, name }, fav: same?.fav ?? false, ...details(same) }
      replace(nextSong)
      changed.push(nextSong)
      dirLinks.set(key, { dir: activeDir, folder: activeFolder, file, raw })
      first ||= key
    }

    // A missing file might have been moved or renamed. Keep its local copy detached.
    if (!current.value || !dirLinks.has(id.value)) {
      id.value = first || current.value?.id || songs.value[0]?.id || ''
    }
    browse()
    panel.value = ''
    await persistPatch({ upsert: changed })
    say('已读取 ' + files.length + ' 个 TXT 文件')
    if (errors.length) alert('以下文件未导入，原件未改动：\n' + errors.join('\n'))
  } catch (e: any) {
    if (e.name !== 'AbortError') alert(String(e))
  } finally {
    busy.value = false
  }
}

async function commit(txt: string, copy: boolean) {
  if (busy.value) return
  busy.value = true
  try {
    const isEditingExisting = Boolean(origin.value) && !copy
    const prevScrollTop = isEditingExisting ? (reader.value?.scrollTop ?? 0) : 0
    let key = copy ? '' : origin.value
    const s = parse(txt)
    const activeFolder = dirLinks.getFolder()
    const activeDir = dirLinks.getDir()
    const linked = key ? await dirLinks.writeLinked(key, txt) : null

    if (!linked && !key && activeFolder && !copy && confirm('将新歌保存到已连接的曲库文件夹？取消则仅存到浏览器。')) {
      const name = filename([s.artist, s.title].filter(Boolean).join(' - '))
      for await (const f of (activeFolder as any).values()) {
        if (f.name.toLowerCase() === name.toLowerCase()) {
          throw Error('文件已存在，请更改歌名或选择仅保存本地副本')
        }
      }
      if (songs.value.some((x) => x.disk?.dir === activeDir && x.disk.name === name)) {
        throw Error('本机仍有此文件的副本，请换名或仅保存到浏览器')
      }
      const file = await activeFolder.getFileHandle(name, { create: true })
      const stream = await file.createWritable()
      await stream.write(txt)
      await stream.close()
      key = 'disk:' + crypto.randomUUID()
      dirLinks.set(key, { dir: activeDir, folder: activeFolder, file, raw: txt })
    }

    key ||= crypto.randomUUID()
    const previous = songs.value.find((x) => x.id === origin.value)
    const meta = details(previous)
    if (!previous && playlist.value && !meta.lists.includes(playlist.value)) {
      meta.lists.push(playlist.value)
    }
    const link = dirLinks.get(key)
    const disk = link ? { dir: link.dir, name: link.file.name } : copy ? undefined : previous?.disk
    const nextSong: Song = { id: key, txt, disk, fav: !copy && !!previous?.fav, ...meta }
    replace(nextSong)
    id.value = key

    if (!isEditingExisting) {
      await nextTick()
      if (!visible.value.some((v) => v.id === key)) {
        q.value = ''
        tag.value = ''
        album.value = ''
        if (liked.value && !nextSong.fav) liked.value = false
      }
    }

    await persistPatch({ upsert: [nextSong] })
    panel.value = ''
    await nextTick()
    if (reader.value) {
      reader.value.scrollTop = isEditingExisting ? prevScrollTop : 0
    }
    say(dirLinks.has(key) ? '已写入 TXT 文件' : '已保存到浏览器，未修改外部文件')
  } catch (e) {
    alert('保存未完成，草稿保留。' + String(e))
  } finally {
    busy.value = false
  }
}

async function remove(disk = false) {
  if (busy.value) return
  const s = current.value
  if (!s) return
  const link = dirLinks.get(s.id)
  if (!confirm(disk ? '永久删除磁盘文件 ' + link?.file.name + '？' : '从本机曲库移除「' + s.title + '」？磁盘文件会保留。')) {
    return
  }
  busy.value = true
  try {
    const visibleBefore = visible.value
    const idx = visibleBefore.findIndex((x) => x.id === s.id)
    const nextVisible =
      idx >= 0
        ? visibleBefore[idx + 1]?.id ?? visibleBefore[idx - 1]?.id ?? ''
        : ''

    if (disk && link) {
      await dirLinks.deleteLinked(s.id)
    } else {
      dirLinks.remove(s.id)
    }

    const removedId = s.id
    songs.value = songs.value.filter((x) => x.id !== removedId)
    const nextId = nextVisible || songs.value[0]?.id || ''
    id.value = nextId
    matchLine.value = -1
    drawer.value = false
    panel.value = ''
    await persistPatch({ remove: [removedId] })
    nextTick(() => {
      if (reader.value) reader.value.scrollTop = 0
    })
  } catch (e) {
    alert(String(e))
  } finally {
    busy.value = false
  }
}

function drag(e: PointerEvent) {
  if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as HTMLElement).closest('.word,.zh,button')) return
  const el = reader.value!
  const y = e.clientY
  const top = el.scrollTop
  el.setPointerCapture(e.pointerId)
  el.classList.add('drag')
  el.onpointermove = (ev) => (el.scrollTop = top + y - ev.clientY)
  el.onlostpointercapture = () => {
    el.onpointermove = null
    el.classList.remove('drag')
  }
}
</script>

<template>
  <div class="app" :class="['t' + prefs.theme, { focus, drawer }]" :style="density">
    <div v-if="drawer" class="shade" @click="drawer = false"></div>
    <aside>
      <div class="brand">
        <img src="/clef-192.png" width="36" height="36" alt="" style="border-radius: 23%" />
        歌笺 <small>歌词手帖</small>
        <button class="mobile" aria-label="关闭侧栏" @click="drawer = false"><X /></button>
      </div>
      <label class="search">
        <Search />
        <input
          type="search"
          v-model="q"
          aria-label="搜索歌名、歌手、歌词、假名、专辑或标签"
          placeholder="搜歌曲、歌词、标签…"
          @keydown.enter="!$event.isComposing && visible.length && select(visible[0].id, visible[0].index)"
        />
      </label>
      <div class="shelf">
        <button class="nav" :class="{ active: !liked && !playlist }" @click="browse()">
          <BookOpen />我的曲库<span class="spacer" />{{ songs.length }}
        </button>
        <button class="nav" :class="{ active: liked }" @click="browse('', true)">
          <Heart />我的收藏<span class="spacer" />{{ songs.filter((x) => x.fav).length }}
        </button>
        <div class="caption">
          我的歌单<span class="spacer" />
          <button title="新建歌单" aria-label="新建歌单" @click="manage()"><Plus /></button>
        </div>
        <div class="groupRow" v-for="n in groups" :key="n" :class="{ active: playlist === n }">
          <button :title="n" @click="browse(n)">
            <ListMusic /><span>{{ n }}</span><span class="spacer" />{{ songs.filter((s) => s.lists?.includes(n)).length }}
          </button>
          <button :aria-label="'管理' + n" title="改名或选择歌曲" @click="manage(n)"><Ellipsis /></button>
        </div>
        <div v-if="allTags.length || albums.length" class="filters">
          <select v-if="allTags.length" v-model="tag" aria-label="标签筛选">
            <option value="">全部标签</option>
            <option v-for="t in allTags" :key="t" :value="t">#{{ t }}</option>
          </select>
          <select v-if="albums.length" v-model="album" aria-label="专辑筛选">
            <option value="">全部专辑</option>
            <option v-for="a in albums" :key="a" :value="a">{{ a }}</option>
          </select>
        </div>
        <div class="caption sectionTitle">
          <span>{{ playlist || (liked ? '我的收藏' : '本地歌曲') }}</span> · {{ visible.length }}
          <span class="spacer" />
          <button v-if="playlist" aria-label="选择歌曲" @click="manage(playlist)"><Plus /></button>
        </div>
        <div class="list">
          <button
            v-for="(s, i) in visible"
            :key="s.id"
            :class="['song', { chosen: s.id === id }]"
            @click="select(s.id, s.index)"
          >
            <span class="num">{{ String(i + 1).padStart(2, '0') }}</span>
            <span class="songname">
              {{ s.title }}
              <small>{{ s.artist || '未填歌手' }}</small>
              <small v-if="s.tags?.length" class="tagText">{{ s.tags.map((t) => '#' + t).join('　') }}</small>
              <small class="snippet" v-if="s.snippet">{{ s.snippet }}</small>
            </span>
            <span class="spacer" />
            <Heart v-if="s.fav" class="heart" :size="14" />
          </button>
          <div v-if="!visible.length" class="none">
            <p>
              {{
                q || tag || album
                  ? '没有匹配的歌曲'
                  : playlist
                    ? '这个歌单还是空的'
                    : liked
                      ? '点击爱心收藏歌曲'
                      : '导入第一首歌词'
              }}
            </p>
            <button v-if="q || tag || album" @click="q = tag = album = ''">清除筛选</button>
            <button v-else-if="playlist" @click="manage(playlist)">选择歌曲</button>
          </div>
        </div>
      </div>
      <button class="primary add" @click="start()"><Plus />导入歌词</button>
      <button class="nav storage" @click="panel = 'store'; drawer = false">
        <FolderOpen />曲库管理<span class="spacer" /><Ellipsis />
      </button>
    </aside>
    <main>
      <div class="toolbar">
        <button class="mobile" v-if="!focus" @click="drawer = true"><Menu />曲库</button>
        <span class="desktop crumb">
          <BookOpen /> {{ focus ? '专注阅读' : playlist || (liked ? '我的收藏' : '我的曲库') }}
        </span>
        <span class="spacer" />
        <template v-if="current">
          <button :title="current.fav ? '取消收藏' : '收藏'" @click="star(id)">
            <Heart :class="{ heart: current.fav }" />
          </button>
          <button title="歌单、标签和专辑" @click="panel = 'organize'"><Tag />整理</button>
          <button @click="start(true)"><Pencil />编辑</button>
          <button ref="moreBtn" title="歌曲操作" @click="toggle('more')"><Ellipsis /></button>
        </template>
        <button v-if="focus" @click="focus = false"><Minimize2 />退出</button>
      </div>
      <div class="popover more" ref="moreMenu" v-if="panel === 'more' && current">
        <button @click="exportSong"><Download />导出 TXT</button>
        <button :disabled="busy" @click="remove()"><Trash2 />从曲库移除</button>
        <button v-if="dirLinks.has(id)" :disabled="busy" @click="remove(true)">删除磁盘原文件</button>
      </div>
      <template v-if="current">
        <div class="songhead" v-if="!focus">
          <h1>{{ current.title }}</h1>
          <div class="artist">
            {{ current.artist || '未填歌手' }}
            <span v-if="current.album">　·　《{{ current.album }}》</span>
          </div>
          <div class="parseAlert" v-if="current.parseError" role="alert">
            歌词格式异常，已安全显示原文：{{ current.parseError }}
          </div>
          <div class="switches">
            <button
              v-for="(s, i) in labels"
              :key="s"
              :aria-pressed="prefs.on[i]"
              :class="{ active: prefs.on[i] }"
              @click="prefs.on[i] = !prefs.on[i]"
            >
              <Check v-if="prefs.on[i]" />{{ s }}
            </button>
          </div>
        </div>
        <div class="paper" ref="reader" @pointerdown="drag" tabindex="0">
          <div v-if="!prefs.on.some(Boolean)" class="empty">
            请选择要显示的内容<button @click="prefs.on[0] = true">显示原文</button>
          </div>
          <div
            v-else-if="
              !prefs.on[0] &&
              !prefs.on[1] &&
              !(prefs.on[2] && current.lines.some((l) => l.words.some((w) => w.rom))) &&
              !(prefs.on[3] && current.lines.some((l) => l.zh))
            "
            class="empty"
          >
            该内容尚未填写<button @click="start(true)">编辑歌词</button>
          </div>
          <template v-else>
            <div class="line" :class="{ hit: i === matchLine }" v-for="(line, i) in current.lines" :key="i">
              <Verse :line="line" :on="prefs.on" :space="prefs.space" />
            </div>
          </template>
        </div>
      </template>
      <div v-else class="empty">
        <Music2 />{{ ready && !checking ? '曲库里还没有歌曲' : '打开曲库中…' }}
        <button class="primary" @click="start()">导入歌词</button>
      </div>
      <div class="bar">
        <button @click="toggle('settings')"><Settings2 />阅读设置</button>
        <span class="spacer" />
        <button @click="toggle('settings')"><span class="dot" />{{ themes[prefs.theme] }}<ChevronDown /></button>
        <span class="spacer" />
        <button @click="focus = !focus">
          <Minimize2 v-if="focus" /><Maximize2 v-else />{{ focus ? '退出专注' : '专注阅读' }}
        </button>
      </div>
    </main>
    <div class="veil" v-if="['settings', 'store'].includes(panel)" @click.self="panel = ''">
      <section class="dialog" role="dialog" aria-modal="true" :aria-label="panel === 'settings' ? '阅读设置' : '曲库管理'">
        <header>
          <h2>{{ panel === 'settings' ? '阅读设置' : '曲库管理' }}</h2>
          <button aria-label="关闭" @click="panel = ''"><X /></button>
        </header>
        <div class="body" v-if="panel === 'settings'">
          <div class="themes">
            <button
              v-for="(t, i) in themes"
              :key="t"
              :class="['t' + i, { chosen: prefs.theme === i }]"
              @click="prefs.theme = i"
            >
              {{ t }}
            </button>
          </div>
          <label>字号偏移　{{ prefs.size }} px<input type="range" min="-3" max="10" v-model.number="prefs.size" /></label>
          <label>句间距调整　{{ prefs.gap }} px<input type="range" min="-4" max="22" v-model.number="prefs.gap" /></label>
          <label><input type="checkbox" v-model="prefs.space" /> 纯假名按词留白</label>
          <p>关闭原文时，未注音的汉字用虚线标出。开启罗马音时优先保持逐词对齐。</p>
          <button @click="prefs = defaults()">恢复默认设置</button>
        </div>
        <div class="body" v-else>
          <h3>内置曲库</h3>
          <p>打开时自动检查更新。只获取新增和修订的歌曲，保留个人修改和分类。</p>
          <button :disabled="checking || busy || !ready" @click="checkUpdates(true)">
            <RefreshCw />{{ checking ? '正在检查…' : '检查曲库更新' }}
          </button>
          <template v-if="canFolder && ready">
            <h3>本地文件夹</h3>
            <p>连接后可读写 UTF-8 TXT。文件移走后保留本机副本。重新打开页面后需重新连接，未连接时编辑仅保存到浏览器。</p>
            <div class="flex">
              <button :disabled="busy" @click="scan(true)"><FolderOpen />{{ folderName || '选择文件夹' }}</button>
              <button v-if="folderName" :disabled="busy" @click="scan()"><RefreshCw />刷新曲库</button>
            </div>
          </template>
          <h3>曲库备份</h3>
          <p>包含本机歌曲、歌单、标签、专辑、收藏和阅读设置。分类信息仅保存在本机和 JSON 备份中，单曲 TXT 保持原格式。</p>
          <div class="flex">
            <button @click="backup"><Archive />备份 JSON</button>
            <button :disabled="busy" @click="restoreInput?.click()"><Upload />恢复备份</button>
          </div>
          <input type="file" hidden accept=".json" ref="restoreInput" @change="restore" />
        </div>
      </section>
    </div>
    <Organizer
      v-if="panel === 'organize' || panel === 'group'"
      :song="panel === 'organize' ? current : undefined"
      :items="items"
      :groups="groups"
      :tags="allTags"
      :editing="panel === 'group' ? editingList : ''"
      @close="panel = ''"
      @edit="organize"
      @group="changeGroup"
    />
    <Editor v-if="panel === 'editor'" :txt="editSong" :busy="busy || !ready" @close="panel = ''" @save="commit" />
    <div class="updateBar" v-if="updateAvailable && panel !== 'editor'" role="status">
      发现新版本，不影响当前曲库
      <button class="primary" @click="applyAppUpdate">刷新更新</button>
      <button aria-label="稍后提醒" @click="updateAvailable = false"><X /></button>
    </div>
    <div class="toast" role="status" v-if="failure || notice">{{ failure || notice }}</div>
  </div>
</template>
