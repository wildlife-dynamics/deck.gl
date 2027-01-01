import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const routes = new Map([
 ['/', 'example/index.html'], ['/example.js', 'example/example.js'],
 ['/style.css', 'example/style.css'], ['/stock.json', 'example/stock.json'],
 ['/manifest.json', 'manifest.json'],
 ['/deck-jupyter-9.4.2-selective.js', 'deck-jupyter-9.4.2-selective.js']
]);
const root = new URL('../', import.meta.url);
createServer(async (req, res) => {
 try {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
  const file = routes.get(pathname);
  if (!file) { res.writeHead(404).end('Not found'); return; }
  const body = await readFile(new URL(file, root));
  const type = file.endsWith('.json') ? 'application/json' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
  res.writeHead(200, {'Content-Type':type, 'Cache-Control':'no-store'}).end(body);
 } catch { res.writeHead(500).end('Missing sample asset'); }
}).listen(Number(process.env.PORT || 3068), '127.0.0.1', () => console.log('Standalone: http://127.0.0.1:' + (process.env.PORT || 3068)));
