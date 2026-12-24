import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const [dir = 'dist', port = process.env.PORT || 4173] = process.argv.slice(2);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (p.endsWith('/')) p += 'index.html';
  try { const body = await readFile(join(dir, p)); res.writeHead(200, { 'Content-Type': types[extname(p)] ?? 'application/octet-stream' }).end(body); } catch { res.writeHead(404).end('없는 주소입니다'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
