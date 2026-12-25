import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(fileURLToPath(new URL('./dist/', import.meta.url)))
const port = Number(process.env.PORT) || 43178
const host = '127.0.0.1'
const baseUrl = `http://${host}:${port}/`

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
}

function send(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(message)
}

const server = http.createServer((req, res) => {
  const method = req.method || ''
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Method Not Allowed')
    return
  }

  let decodedPath = ''
  try {
    const parsed = new URL(req.url || '/', baseUrl)
    decodedPath = decodeURIComponent(parsed.pathname)
  } catch {
    send(res, 400, 'Bad Request')
    return
  }

  if (decodedPath.includes('\0')) {
    send(res, 400, 'Bad Request')
    return
  }

  const relativeTarget = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '')
  const filePath = path.resolve(root, relativeTarget)
  const rel = path.relative(root, filePath)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    send(res, 403, 'Forbidden')
    return
  }

  let stat
  try {
    stat = fs.statSync(filePath)
  } catch {
    send(res, 404, 'Not Found')
    return
  }
  if (!stat.isFile()) {
    send(res, 404, 'Not Found')
    return
  }

  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, {
    'Content-Type': mimeTypes[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
  })
  if (method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(filePath).pipe(res)
})

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`端口 ${port} 已被占用，请关闭已有的歌笺窗口或其他占用程序后重试。`)
  } else {
    console.error(`本地服务启动失败：${err?.message || err}`)
  }
  process.exit(1)
})

server.listen(port, host, () => console.log(baseUrl))
