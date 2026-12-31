import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.css': 'text/css' };
export const body = r => new Promise((ok, no) => { const p = []; r.on('data', d => p.push(d)).on('end', () => ok(Buffer.concat(p))).on('error', no); });
// Serves web/ and episodes/ on this computer only. `extra` handles other requests and returns true if it did.
export function serve(port, extra) {
  const s = http.createServer(async (q, r) => {
    try {
      const u = new URL(q.url, 'http://x'); if (extra && await extra(q, r, u)) return;
      const p = decodeURIComponent(u.pathname), f = path.normalize(path.join(ROOT, p.startsWith('/episodes/') ? p : '/web' + (p === '/' ? '/index.html' : p)));
      if (!['web', 'episodes'].some(d => f.startsWith(path.join(ROOT, d) + path.sep)) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404).end(); return; }
      const size = fs.statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), h = { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
      const a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], size - 1) : size - 1; if (m) h['content-range'] = `bytes ${a}-${b}/${size}`; h['content-length'] = b - a + 1;
      r.writeHead(m ? 206 : 200, h); fs.createReadStream(f, { start: a, end: b }).pipe(r);
    } catch (e) { if (!r.headersSent) r.writeHead(500); r.end(String(e.message || e)); }
  });
  return new Promise((ok, no) => s.on('error', no).listen(port, '127.0.0.1', () => ok(s)));
}
