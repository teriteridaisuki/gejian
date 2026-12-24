import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import {readFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {parse,encode} from './src/lyrics'

// Only explicitly published files live here. Never scan the personal folder.
function catalogFiles(){
 const files=new Map<string,string>()
 const index=readdirSync('src/catalog').filter(f=>f.endsWith('.txt')).sort().map(name=>{
  const slug=name.slice(0,-4)
  if(!/^[a-z0-9_-]+$/.test(slug))throw Error('Use stable ASCII catalog filenames: '+name)
  const doc=parse(readFileSync('src/catalog/'+name,'utf8'))
  if(!doc.title)throw Error('缺少歌名 '+name)
  const id=slug==='calc'?'library-calc-kano':slug==='bokura'?'library-bokura-john':'library-'+slug
  const text=encode(doc)
  const revision=createHash('sha256').update(text).digest('hex')
  files.set('catalog/'+name,text)
  return {id,slug,revision}
 })
 if(new Set(index.map(s=>s.id)).size!==index.length)throw Error('曲库编号重复')
 files.set('catalog/index.json',JSON.stringify(index))
 return files
}
export default defineConfig({plugins:[vue(),{
 name:'published-catalog',
 generateBundle(){for(const [fileName,source] of catalogFiles())this.emitFile({type:'asset',fileName,source})},
 configureServer(server){
  server.middlewares.use((req,res,next)=>{
   const key=req.url?.split('?')[0].slice(1)
   if(!key?.startsWith('catalog/'))return next()
   const value=catalogFiles().get(key)
   if(!value)return next()
   res.setHeader('Content-Type',key.endsWith('.json')?'application/json':'text/plain; charset=utf-8')
   res.end(value)
  })
 }
}]})
