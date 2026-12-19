// 模擬登入服務很慢：開 http://127.0.0.1:8002/，shared/firebase.js 會卡 8 秒，其他檔照轉（先起 8001 的 jwebserver；15 分鐘後自動關）
import http from 'node:http';
http.createServer((q,r)=>{ const go=()=>http.get('http://127.0.0.1:8001'+q.url,x=>{r.writeHead(x.statusCode,{'content-type':x.headers['content-type']||'text/plain','cache-control':'no-store'});x.pipe(r);}); q.url.includes('shared/firebase.js')?setTimeout(go,8000):go(); }).listen(8002,'127.0.0.1');
setTimeout(()=>process.exit(0),900000);
