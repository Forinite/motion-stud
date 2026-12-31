// node engine/studio.mjs   opens the editor
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { serve, body, ROOT } from './server.mjs'; import { resolveScene } from '../web/timing.js';
const PORT = +process.env.PORT || 4870, EP = path.join(ROOT, 'episodes'); let job = { log: '', busy: false, code: 0 };
await serve(PORT, async (q, r, u) => {
  if (!u.pathname.startsWith('/api/')) return false;
  const send = (o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(o)); return true; };
  // Only the editor page itself may change files.
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(q.headers.host) || (q.method !== 'GET' && q.headers.origin !== `http://${q.headers.host}`)) return send({ error: 'not allowed' }, 403);
  const eps = fs.readdirSync(EP).filter(d => fs.existsSync(path.join(EP, d, 'scene.json')));
  if (u.pathname === '/api/episodes') return send(eps); if (u.pathname === '/api/job') return send(job);
  const ep = u.searchParams.get('ep'); if (!eps.includes(ep) || q.method !== 'POST') return send({ error: 'unknown episode' }, 404);
  if (u.pathname === '/api/save') { const s = JSON.parse(await body(q)); const v = path.join(EP, ep, 'build/voice.json'); if (fs.existsSync(v)) { const voice = JSON.parse(fs.readFileSync(v)); if (voice.length === s.voice.lines.length) resolveScene(s, voice); } const f = path.join(EP, ep, 'scene.json'); fs.copyFileSync(f, path.join(EP, ep, 'scene.previous.json')); fs.writeFileSync(f, JSON.stringify(s, null, 1)); return send({ ok: true }); }
  const cmd = { '/api/sound': ['audio.mjs', ep], '/api/draft': ['render.mjs', ep, '--draft'], '/api/final': ['render.mjs', ep], '/api/check': ['check.mjs', ep] }[u.pathname]; if (!cmd) return send({ error: 'unknown' }, 404); if (job.busy) return send({ error: 'Still working on the last job' }, 409);
  job = { log: '', busy: true, code: 0 }; const j = job, p = spawn(process.execPath, [path.join(ROOT, 'engine', cmd[0]), ...cmd.slice(1)]); for (const s of [p.stdout, p.stderr]) s.on('data', d => j.log += d); p.on('close', c => { j.busy = false; j.code = c; }); return send({ ok: true });
});
const url = `http://localhost:${PORT}/`; console.log('Motion Studio is open at ' + url + '  (close this window to stop it)'); if (!process.argv.includes('--quiet')) spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore' });
