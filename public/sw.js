const cachePrefix = 'gejian-'
const cacheName = 'gejian-v8-library'

const staticAssets = [
  '/mincho.woff2',
  '/gejian.webmanifest',
  '/apple-touch-icon.png',
  '/clef-32.png',
  '/clef-64.png',
  '/clef-192.png',
  '/clef-512.png',
  '/clef-maskable-512.png',
]

function isAppShell(pathname) {
  return pathname === '/' || pathname === '/index.html'
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname === '/mincho.woff2' ||
    pathname === '/gejian.webmanifest' ||
    pathname === '/apple-touch-icon.png' ||
    pathname.startsWith('/clef-')
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      const res = await fetch('/', { cache: 'reload' })
      if (!res.ok) throw Error('Failed to fetch app shell')
      const html = await res.clone().text()
      if (!html.includes('id="app"')) throw Error('not app')
      const bundleAssets = Array.from(
        html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),
        (m) => m[1]
      )
      await cache.addAll([...staticAssets, ...bundleAssets])
      await cache.put('/', res)
    })()
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
          .map((key) => caches.delete(key))
      )
      await self.clients.claim()
    })()
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin) return

  if (isAppShell(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName)
        try {
          const response = await fetch(event.request)
          if (response.ok) {
            await cache.put('/', response.clone())
          }
          return response
        } catch {
          return (await cache.match('/')) || (await cache.match('/index.html')) || Response.error()
        }
      })()
    )
    return
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName)
        return (await cache.match(event.request)) || fetch(event.request)
      })()
    )
  }
})
