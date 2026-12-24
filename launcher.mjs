import {spawn} from 'node:child_process'
const url='http://127.0.0.1:43178/'
async function running(){
 try{return (await (await fetch(url)).text()).includes('歌笺 · 日文歌词阅读本')}catch{return false}
}
if(!await running()){
 await import('./serve.mjs')
 await new Promise(r=>setTimeout(r,400))
 console.log('请在使用期间保留此窗口。关闭窗口即可停止本地服务。')
}
if(await running())spawn('explorer.exe',[url],{detached:true,stdio:'ignore'}).unref()
