const cacheName='gejian-v3-library'
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const c=await caches.open(cacheName)
 const res=await fetch('/',{cache:'reload'})
 const html=await res.clone().text()
 if(!html.includes('id="app"'))throw Error('not app')
 await c.addAll(['/mincho.woff','/leaf.svg',...Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),m=>m[1])])
 await c.put('/',res)
})()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(e.request.method!=='GET'||u.origin!==location.origin||!(/^\/(assets\/|mincho\.woff|leaf\.svg)/.test(u.pathname)||u.pathname==='/'))return
 e.respondWith((async()=>{
 const c=await caches.open(cacheName)
 if(u.pathname==='/'){try{return await fetch(e.request)}catch{return await c.match('/')||Response.error()}}
 return await c.match(e.request)||fetch(e.request)
 })())
})
