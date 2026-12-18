import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const port=Number(process.env.PORT || 3062);
const allowed=new Map([['/','index.html'],['/example.js','example.js'],['/style.css','style.css'],['/vendor/deck-stock.js','vendor/deck-stock.js'],['/vendor/deck-candidate.js','vendor/deck-candidate.js']]);
createServer(async(req,res)=>{
 try {
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/favicon.ico'){res.writeHead(204).end();return;}
  const file=allowed.get(path);
  if(!file){res.writeHead(404).end('Not found');return;}
  const body=await readFile(new URL(file,import.meta.url));
  res.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html','Cache-Control':'no-store'}).end(body);
 }catch{res.writeHead(500).end('Missing sample asset; see README.md');}
}).listen(port,'127.0.0.1',()=>console.log(`Open http://127.0.0.1:${port}/`));
