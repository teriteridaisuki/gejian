import { test, expect } from 'vitest'
import { plain, parse, parsePlain, encode, example, checkBackup, sanitizeTemplate } from '../src/lyrics'
import calc from '../src/catalog/calc.txt?raw'
import bokura from '../src/catalog/bokura.txt?raw'

const seeds = [calc, bokura].map((txt, i) => ({ id: String(i), txt, fav: false }))

test('round trips', () => {
  for (const s of seeds) expect(parse(encode(parse(s.txt)))).toEqual(parse(s.txt))
})

test('word boundaries', () => {
  const w = parse(example.replace('[mo]', '')).lines[0].words
  expect(w[2].rom).toBe('sora')
  expect(w[4].parts[1].text).toBe('い')
})

test('literal text', () => {
  expect(parse(plain('a/b{c}[d]\\')).lines[0].words[0].parts[0].text).toBe('a/b{c}[d]\\')
})

test('errors', () => {
  for (const s of ['{物', '> 译', 'a//b', 'a[xx', '/', 'a|b', 'a]']) {
    expect(() => parse(s)).toThrow(/第 1 行/)
  }
})

test('backup', () => {
  expect(() => checkBackup('{}')).toThrow()
  expect(checkBackup(JSON.stringify({ version: 1, songs: seeds, settings: {} })).songs).toEqual(seeds)
})

test('ai template: spaces around slash delimiter', () => {
  const variants = [
    '[歌名] 窓辺\n\n{今日|きょう}[kyou]/も[mo]',
    '[歌名] 窓辺\n\n{今日|きょう}[kyou] / も[mo]',
    '[歌名] 窓辺\n\n{今日|きょう}[kyou] /も[mo]',
    '[歌名] 窓辺\n\n{今日|きょう}[kyou]/ も[mo]',
  ]
  const expected = parse(variants[0], { compat: true })
  for (const v of variants) {
    expect(parse(v, { compat: true })).toEqual(expected)
    expect(encode(parse(v, { compat: true }))).toBe('[歌名] 窓辺\n[歌手] \n\n{今日|きょう}[kyou]/も[mo]')
  }
})

test('ai template: strips paired markdown code fence and zero-width chars', () => {
  const fenced =
    '```text\n' +
    '\uFEFF[歌名] 朝\u200Bの窓\n' +
    '[歌手] 凪\u200D\n\n' +
    '{空|そら}[sora] / が\u2060[ga]\n' +
    '> 天空\n' +
    '```'
  expect(sanitizeTemplate(fenced)).not.toContain('```')
  const doc = parse(fenced, { compat: true })
  expect(doc.title).toBe('朝の窓')
  expect(doc.artist).toBe('凪')
  expect(doc.lines[0].words[0].parts[0]).toEqual({ text: '空', kana: 'そら' })
  expect(doc.lines[0].words[1].parts[0].text).toBe('が')
  expect(doc.lines[0].zh).toBe('天空')
})

test('compat mode supports fullwidth template delimiters and normalizes output', () => {
  const full = '［歌名］ テスト\n［歌手］ 歌手A\n\n｛今日｜きょう｝［kyou］ ／ も［mo］\n＞ 今天'
  const doc = parse(full, { compat: true })
  expect(doc.title).toBe('テスト')
  expect(doc.artist).toBe('歌手A')
  expect(doc.lines[0].words).toEqual([
    { parts: [{ text: '今日', kana: 'きょう' }], rom: 'kyou' },
    { parts: [{ text: 'も', kana: '' }], rom: 'mo' },
  ])
  expect(doc.lines[0].zh).toBe('今天')
  expect(encode(doc)).toBe('[歌名] テスト\n[歌手] 歌手A\n\n{今日|きょう}[kyou]/も[mo]\n> 今天')
})

test('standard parse and parsePlain preserve fullwidth lyric characters untouched', () => {
  const samples = ['君［LOVE］', 'A｜B', '花［A］／私', '君［仮］／私']
  const plainDoc = parsePlain(samples.join('\n'))
  plainDoc.title = 'テスト'
  expect(plainDoc.lines.map((l) => l.words)).toEqual(
    samples.map((text) => [{ parts: [{ text, kana: '' }], rom: '' }])
  )
  // Full round-trip through encode -> standard parse must stay identical.
  expect(parse(encode(plainDoc))).toEqual(plainDoc)

  // Direct standard parse also keeps fullwidth characters literal without errors or romaji splitting.
  const stdDoc = parse('[歌名] P\n\n' + samples.join('\n'))
  expect(stdDoc.lines.map((l) => l.words)).toEqual(
    samples.map((text) => [{ parts: [{ text, kana: '' }], rom: '' }])
  )
})

test('parsePlain preserves half-width special characters and blank stanzas', () => {
  const raw = 'a/b{c}[d]\\\n> 保留\n\n君［LOVE］'
  const doc = parsePlain(raw)
  doc.title = 'Literal'
  expect(doc.lines).toHaveLength(4)
  expect(doc.lines[0].words[0].parts[0].text).toBe('a/b{c}[d]\\')
  expect(doc.lines[1].words[0].parts[0].text).toBe('> 保留')
  expect(doc.lines[2].words).toEqual([])
  expect(doc.lines[3].words[0].parts[0].text).toBe('君［LOVE］')
  expect(parse(encode(doc))).toEqual(doc)
})

test('ai template: preserves meaningful spaces inside words and escapes', () => {
  const doc = parse('[歌名] S\n\nI love you[I love you] / 君と[kimi to]')
  expect(doc.lines[0].words[0].parts[0].text).toBe('I love you')
  expect(doc.lines[0].words[0].rom).toBe('I love you')
  expect(doc.lines[0].words[1].parts[0].text).toBe('君と')

  const escaped = parse(plain('a  b / c　d'))
  expect(escaped.lines[0].words[0].parts[0].text).toBe('a  b / c　d')
})

test('ai template: clear error for consecutive translation lines', () => {
  expect(() => parse('[歌名] T\n\n空[sora]\n> 第一行\n> 第二行')).toThrow(/仅支持一行译文/)
})
