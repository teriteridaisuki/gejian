import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const readerDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const distDir = path.join(readerDir, 'dist')
const pkg = JSON.parse(fs.readFileSync(path.join(readerDir, 'package.json'), 'utf8'))
const releaseDir = path.resolve(readerDir, '..', 'releases', `v${pkg.version}`)

const crcTable = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  crcTable[i] = c >>> 0
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear())
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  return { dosDate, dosTime }
}

function buildZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0
  const { dosDate, dosTime } = dosDateTime()

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8')
    const raw = entry.data
    const crc = crc32(raw)
    const compressed = zlib.deflateRawSync(raw, { level: 9 })
    const useDeflate = compressed.length < raw.length
    const body = useDeflate ? compressed : raw
    const method = useDeflate ? 8 : 0

    const localHeader = Buffer.alloc(30 + nameBuf.length)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8 flag
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt16LE(dosTime, 10)
    localHeader.writeUInt16LE(dosDate, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(body.length, 18)
    localHeader.writeUInt32LE(raw.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)
    nameBuf.copy(localHeader, 30)

    localParts.push(localHeader, body)

    const centralHeader = Buffer.alloc(46 + nameBuf.length)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8) // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(dosTime, 12)
    centralHeader.writeUInt16LE(dosDate, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(body.length, 20)
    centralHeader.writeUInt32LE(raw.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)
    nameBuf.copy(centralHeader, 46)

    centralParts.push(centralHeader)
    offset += localHeader.length + body.length
  }

  const centralBuf = Buffer.concat(centralParts)
  const endRecord = Buffer.alloc(22)
  endRecord.writeUInt32LE(0x06054b50, 0)
  endRecord.writeUInt16LE(0, 4)
  endRecord.writeUInt16LE(0, 6)
  endRecord.writeUInt16LE(entries.length, 8)
  endRecord.writeUInt16LE(entries.length, 10)
  endRecord.writeUInt32LE(centralBuf.length, 12)
  endRecord.writeUInt32LE(offset, 16)
  endRecord.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralBuf, endRecord])
}

function collectFiles(baseDir, prefix = '') {
  const out = []
  const items = fs.readdirSync(baseDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const item of items) {
    const full = path.join(baseDir, item.name)
    const rel = prefix ? `${prefix}/${item.name}` : item.name
    if (item.isDirectory()) out.push(...collectFiles(full, rel))
    else if (item.isFile()) out.push({ name: rel, data: fs.readFileSync(full) })
  }
  return out
}

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw Error('缺少 dist/index.html，请先运行 npm run build')
}

fs.mkdirSync(releaseDir, { recursive: true })

const webEntries = collectFiles(distDir)
const webNames = new Set(webEntries.map((e) => e.name))
if (!webNames.has('mincho.woff2')) throw Error('dist 缺少 mincho.woff2')
if (webNames.has('mincho.woff')) throw Error('dist 不应包含旧版 mincho.woff')
if (webNames.has('leaf.svg')) throw Error('dist 不应包含未使用的 leaf.svg')

const webZipPath = path.join(releaseDir, 'gejian-web.zip')
const webZip = buildZip(webEntries)
fs.writeFileSync(webZipPath, webZip)

const localCmd = Buffer.from('@echo off\r\ncd /d "%~dp0"\r\nnode launcher.mjs\r\nif errorlevel 1 pause\r\n', 'utf8')
const localEntries = [
  ...webEntries.map((e) => ({ name: `dist/${e.name}`, data: e.data })),
  { name: 'launcher.mjs', data: fs.readFileSync(path.join(readerDir, 'launcher.mjs')) },
  { name: 'serve.mjs', data: fs.readFileSync(path.join(readerDir, 'serve.mjs')) },
  { name: '启动歌笺.cmd', data: localCmd },
  { name: 'README.md', data: fs.readFileSync(path.join(readerDir, 'README.md')) },
]
const localZipPath = path.join(releaseDir, 'gejian-local.zip')
const localZip = buildZip(localEntries)
fs.writeFileSync(localZipPath, localZip)

console.log(`已打包发布目录: ${releaseDir}`)
console.log(`- gejian-web.zip   (${webEntries.length} files, ${webZip.length.toLocaleString()} bytes)`)
console.log(`- gejian-local.zip (${localEntries.length} files, ${localZip.length.toLocaleString()} bytes)`)
