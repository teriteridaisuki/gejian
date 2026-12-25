import { names } from './groups'

export type Part = { text: string; kana: string }
export type Word = { parts: Part[]; rom: string }
export type Line = { words: Word[]; zh: string }
export type Doc = { title: string; artist: string; lines: Line[] }
export type ParseOptions = { compat?: boolean }
export type Song = {
  id: string
  txt: string
  fav: boolean
  album?: string
  tags?: string[]
  lists?: string[]
  disk?: { dir: string; name: string }
}

const zeroWidthPattern = /[\u200B-\u200D\u2060]/g
const fullwidthRomajiPattern = /^[A-Za-z0-9\s'’.,!?~-]+$/
const markupHintPattern = /[{｛[]/
const standardHeaderPattern = /^\[(歌名|歌手)\]\s*(.*)/
const compatHeaderPattern = /^[\[［](歌名|歌手)[\]］]\s*(.*)/

export const esc = (s: string) => s.replace(/[\\{}|/[\]>]/g, '\\$&')

/**
 * Strip UTF-8 BOM, zero-width copy artifacts, CRLF, and an outer paired Markdown code fence.
 * Meaningful lyric spaces (including full-width spaces) and punctuation are preserved.
 */
export function sanitizeTemplate(raw: string): string {
  const normalized = raw
    .replace(/^\uFEFF/, '')
    .replace(zeroWidthPattern, '')
    .replace(/\r\n?|\n/g, '\n')
  const lines = normalized.split('\n')
  let start = 0
  let end = lines.length - 1
  while (start <= end && !lines[start].trim()) start++
  while (end >= start && !lines[end].trim()) end--
  if (
    end > start &&
    /^```[^\n]*$/.test(lines[start].trim()) &&
    /^```$/.test(lines[end].trim())
  ) {
    return lines.slice(start + 1, end).join('\n')
  }
  return normalized
}

function isHorizontalSpace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t'
}

function isFullwidthRomajiAtWordEnd(s: string, start: number, allowFullwidthSlash: boolean): { end: number; value: string } | null {
  let j = start + 1
  let buf = ''
  while (j < s.length) {
    const ch = s[j]
    if (ch === '］') {
      const value = buf
      if (!value.trim() || !fullwidthRomajiPattern.test(value)) return null
      let k = j + 1
      while (k < s.length && isHorizontalSpace(s[k])) k++
      if (k === s.length || s[k] === '/' || (allowFullwidthSlash && s[k] === '／')) {
        return { end: j, value }
      }
      return null
    }
    if (ch === '［' || ch === '\n') return null
    buf += ch
    j++
  }
  return null
}

function shouldTreatFullwidthSlashAsDelimiter(s: string, index: number, hasMarkup: boolean): boolean {
  if (hasMarkup) return true
  let j = index - 1
  while (j >= 0 && isHorizontalSpace(s[j])) j--
  if (j < 0) return false
  if (s[j] === '}' || s[j] === '｝' || s[j] === ']') return true
  if (s[j] === '］') {
    const open = s.lastIndexOf('［', j)
    if (open >= 0) {
      const inner = s.slice(open + 1, j)
      return Boolean(inner.trim()) && fullwidthRomajiPattern.test(inner)
    }
  }
  return false
}

function lineHasTemplateMarkup(s: string): boolean {
  if (markupHintPattern.test(s)) return true
  let idx = s.indexOf('［')
  while (idx >= 0) {
    if (isFullwidthRomajiAtWordEnd(s, idx, true)) return true
    idx = s.indexOf('［', idx + 1)
  }
  return false
}

function trimTrailingUnescapedSpaces(word: Word, trimFromIndex: number) {
  while (word.parts.length > 0 && trimFromIndex > 0) {
    const last = word.parts[word.parts.length - 1]
    if (last.kana) break
    const trimmed = last.text.replace(/[ \t]+$/, '')
    const removed = last.text.length - trimmed.length
    if (removed === 0) break
    const actualRemove = Math.min(removed, trimFromIndex)
    last.text = last.text.slice(0, last.text.length - actualRemove)
    trimFromIndex -= actualRemove
    if (!last.text) word.parts.pop()
  }
}

export function parseLine(s: string, n = 1, options?: ParseOptions): Word[] {
  const compat = Boolean(options?.compat)
  const cleaned = s.replace(zeroWidthPattern, '')
  if (!cleaned.trim()) return []

  const hasMarkup = compat ? lineHasTemplateMarkup(cleaned) : false
  const out: Word[] = []
  let i = 0
  let word: Word = { parts: [], rom: '' }
  let trailingUnescapedSpaces = 0

  function fail(msg: string): never {
    throw Error('第 ' + n + ' 行，第 ' + (i + 1) + ' 列：' + msg)
  }

  function skipSpaces() {
    while (i < cleaned.length && isHorizontalSpace(cleaned[i])) i++
  }

  function isDelimiter(index: number): boolean {
    const ch = cleaned[index]
    if (ch === '/') return true
    if (compat && ch === '／') return shouldTreatFullwidthSlashAsDelimiter(cleaned, index, hasMarkup)
    return false
  }

  function read(stop: string, stopAtFullwidthSlash = false, trackTrailingSpaces = false): string {
    let acc = ''
    let localTrailing = 0
    while (i < cleaned.length && !stop.includes(cleaned[i])) {
      const ch = cleaned[i]
      if (compat && stopAtFullwidthSlash && ch === '／' && shouldTreatFullwidthSlashAsDelimiter(cleaned, i, hasMarkup)) {
        break
      }
      if (compat && ch === '［' && stopAtFullwidthSlash && isFullwidthRomajiAtWordEnd(cleaned, i, hasMarkup)) {
        break
      }
      if (ch === '\\') {
        if (++i >= cleaned.length) fail('反斜杠后缺少字符')
        acc += cleaned[i++]
        localTrailing = 0
        continue
      }
      if ('{}|[]/'.includes(ch)) {
        fail('意外的 ' + ch + '，请检查括号或使用反斜杠转义')
      }
      if (compat && (ch === '｛' || ch === '｝' || ch === '｜')) {
        if (stop.includes('|') && ch === '｜') break
        if (stop.includes('}') && ch === '｝') break
        fail('意外的 ' + ch + '，请检查括号或使用反斜杠转义')
      }
      acc += ch
      i++
      if (isHorizontalSpace(ch)) localTrailing++
      else localTrailing = 0
    }
    if (trackTrailingSpaces) trailingUnescapedSpaces = localTrailing
    return acc
  }

  function field(stop: string): string {
    const val = read(stop)
    const ch = cleaned[i]
    const matched =
      ch === stop ||
      (compat &&
        ((stop === '|' && ch === '｜') ||
          (stop === '}' && ch === '｝') ||
          (stop === ']' && ch === '］')))
    if (!matched) fail('缺少 ' + stop)
    if (!val.trim()) fail('注音或原文不能为空')
    i++
    return val
  }

  function pushWord() {
    if (trailingUnescapedSpaces > 0) {
      trimTrailingUnescapedSpaces(word, trailingUnescapedSpaces)
      trailingUnescapedSpaces = 0
    }
    if (!word.parts.length) fail('分词符之间需要原文')
    out.push(word)
    word = { parts: [], rom: '' }
  }

  skipSpaces()
  while (i < cleaned.length) {
    if (isDelimiter(i)) {
      pushWord()
      i++
      skipSpaces()
      continue
    }
    if (word.rom) {
      const save = i
      skipSpaces()
      if (i >= cleaned.length) break
      if (isDelimiter(i)) {
        pushWord()
        i++
        skipSpaces()
        continue
      }
      i = save
      fail('罗马音应放词尾，后面用 / 分词')
    }

    const ch = cleaned[i]
    if (ch === '{' || (compat && ch === '｛')) {
      trailingUnescapedSpaces = 0
      i++
      word.parts.push({ text: field('|'), kana: field('}') })
    } else if (ch === '[') {
      trailingUnescapedSpaces = 0
      i++
      word.rom = field(']')
    } else if (compat && ch === '［') {
      const rom = isFullwidthRomajiAtWordEnd(cleaned, i, hasMarkup)
      if (rom) {
        trailingUnescapedSpaces = 0
        word.rom = rom.value
        i = rom.end + 1
      } else {
        const text = read('{｛[/', true, true)
        if (text) word.parts.push({ text, kana: '' })
      }
    } else {
      const text = read(compat ? '{｛[/' : '{[/', compat, true)
      if (text) word.parts.push({ text, kana: '' })
    }
  }

  pushWord()
  return out
}

export function parse(s: string, options?: ParseOptions): Doc {
  const compat = Boolean(options?.compat)
  const d: Doc = { title: '', artist: '', lines: [] }
  let prev: Line | undefined
  let prevHadTranslation = false
  const cleaned = sanitizeTemplate(s)
  const headerRe = compat ? compatHeaderPattern : standardHeaderPattern

  cleaned.split('\n').forEach((raw, idx) => {
    const lineNo = idx + 1
    const trimmed = raw.trim()
    const m = trimmed.match(headerRe)
    if (m && !d.lines.length) {
      const key = m[1] === '歌名' ? 'title' : 'artist'
      d[key] = m[2].trim()
      return
    }
    if (trimmed.startsWith('>') || (compat && trimmed.startsWith('＞'))) {
      if (!prev?.words.length) {
        if (prevHadTranslation) {
          throw Error('第 ' + lineNo + ' 行：每句日文仅支持一行译文，请合并到上一行译文或新增一句日文')
        }
        throw Error('第 ' + lineNo + ' 行：翻译需要紧跟一句日文')
      }
      prev.zh = trimmed.slice(1).trim()
      prev = undefined
      prevHadTranslation = true
      return
    }
    if (!trimmed && !d.lines.length) return
    prev = { words: parseLine(raw, lineNo, options), zh: '' }
    prevHadTranslation = false
    d.lines.push(prev)
  })

  while (d.lines.length && !d.lines[d.lines.length - 1].words.length) d.lines.pop()
  if (!d.lines.length) throw Error('请填写至少一句原文')
  return d
}

/**
 * Parse plain Japanese lyrics strictly as literal text without interpreting
 * any half-width or full-width template markers.
 */
export function parsePlain(raw: string): Doc {
  const lines = raw
    .replace(/^\uFEFF/, '')
    .replace(zeroWidthPattern, '')
    .replace(/\r\n?|\n/g, '\n')
    .split('\n')

  let start = 0
  let end = lines.length - 1
  while (start <= end && !lines[start].trim()) start++
  while (end >= start && !lines[end].trim()) end--
  if (start > end) throw Error('请填写至少一句原文')

  const parsedLines: Line[] = lines.slice(start, end + 1).map((line) => {
    if (!line.trim()) return { words: [], zh: '' }
    return {
      words: [{ parts: [{ text: line, kana: '' }], rom: '' }],
      zh: '',
    }
  })

  return { title: '', artist: '', lines: parsedLines }
}

export const encodeWord = (w: Word) =>
  w.parts
    .map((p) => (p.kana ? '{' + esc(p.text) + '|' + esc(p.kana) + '}' : esc(p.text)))
    .join('') + (w.rom ? '[' + esc(w.rom) + ']' : '')

export const encodeLine = (l: Line) => l.words.map(encodeWord).join('/')

export const encode = (d: Doc) =>
  '[歌名] ' +
  d.title +
  '\n[歌手] ' +
  d.artist +
  '\n\n' +
  d.lines.map((l) => encodeLine(l) + (l.zh ? '\n> ' + l.zh : '')).join('\n')

export const plain = (s: string) => sanitizeTemplate(s).split('\n').map(esc).join('\n')

export const example =
  '[歌名] 窓辺の朝\n[歌手] 朝凪\n\n{今日|きょう}[kyou]/も[mo]/{空|そら}[sora]/が[ga]/{青|あお}い[aoi]\n> 今天的天空依然湛蓝'

export const guidance =
  '请将我提供的日文文本整理为 UTF-8 歌词模板，仅输出纯文本。保留原句和段落。用 / 分词，{原字|假名} 只标注对应汉字，送假名放在括号外。每个词末用 [罗马音] 标整词读音。每句日文的中文翻译紧跟原句另起一行，以 > 开头。未知读音留空并省略相应括号，不能猜测特殊读法。原文中的格式符（\\ { } | / [ ] >）用反斜杠转义。自查每个词和括号，勿附加解释。示例：\n' +
  example

export function checkBackup(raw: string) {
  const x = JSON.parse(raw)
  if (x?.version !== 1 || !Array.isArray(x.songs) || !x.settings || typeof x.settings !== 'object') {
    throw Error('备份格式或版本不支持')
  }
  const ids = new Set<string>()
  const songs: Song[] = x.songs.map((s: Song) => {
    if (
      !s ||
      typeof s.txt !== 'string' ||
      typeof s.id !== 'string' ||
      !s.id ||
      ids.has(s.id) ||
      typeof s.fav !== 'boolean' ||
      !parse(s.txt).title
    ) {
      throw Error('歌曲数据不完整或编号重复')
    }
    if (s.album !== undefined && typeof s.album !== 'string') {
      throw Error('专辑格式错误')
    }
    const out: Song = { id: s.id, txt: s.txt, fav: s.fav }
    if (s.disk !== undefined) {
      if (
        !s.disk ||
        typeof s.disk.dir !== 'string' ||
        typeof s.disk.name !== 'string' ||
        !s.disk.dir ||
        !s.disk.name
      ) {
        throw Error('文件关联格式错误')
      }
      out.disk = { dir: s.disk.dir, name: s.disk.name }
    }
    if (s.album !== undefined) out.album = s.album.trim()
    if (s.tags !== undefined) out.tags = names(s.tags)
    if (s.lists !== undefined) out.lists = names(s.lists)
    ids.add(s.id)
    return out
  })
  return {
    songs,
    settings: x.settings,
    groups: x.groups === undefined ? undefined : names(x.groups),
  }
}
