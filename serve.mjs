import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('./dist/',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff':'font/woff','.json':'application/json','.txt':'text/plain; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'}
const url='http://127.0.0.1:43178/'
http.createServer((req,res)=>{
 try{
 const key=new URL(req.url,url).pathname
 const file=path.resolve(root,key==='/'?'index.html':key.slice(1))
 if(!file.startsWith(root)||!fs.statSync(file).isFile())throw Error()
 res.setHeader('Content-Type',types[path.extname(file)]||'text/plain')
 res.setHeader('Cache-Control','no-cache')
 fs.createReadStream(file).pipe(res)
 }catch{res.writeHead(404);res.end()}
}).listen(43178,'127.0.0.1',()=>console.log(url))


