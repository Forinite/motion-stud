// node engine/studio-next.mjs   opens the redesigned editor (web/next.html). Same API as studio.mjs, plus
//   /api/library  titles, lengths and what has been built, for the episode shelf
//   /api/cover    a small still from an episode's finished video
// The old editor stays at /index.html.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { handle, tick } from './publish.mjs';
setInterval(tick, 30000);
import { serve, body, ROOT } from './server.mjs'; import { resolveScene } from '../web/timing.js';

const PORT = +process.env.PORT || 4870, EP = path.join(ROOT, 'episodes'), COVERS = path.join(os.tmpdir(), 'motion-studio-covers');
const J = f => JSON.parse(fs.readFileSync(f, 'utf8')), when = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
const JOBS = { sound: ep => ['audio.mjs', ep], draft: ep => ['render.mjs', ep, '--draft'], final: ep => ['render.mjs', ep], check: ep => ['check.mjs', ep] };
let job = { log: '', busy: false, code: 0 };

const episodes = () => fs.readdirSync(EP).filter(d => fs.existsSync(path.join(EP, d, 'scene.json')));

function describe(ep) {
  const f = n => path.join(EP, ep, n), o = { ep, title: ep, sceneAt: when(f('scene.json')), finalAt: when(f('final.mp4')), draftAt: when(f('draft.mp4')), mixAt: when(f('build/mix.wav')), voiceAt: when(f('build/voice.json')) };
  try { const s = J(f('scene.json')); o.title = s.title || ep; o.format = s.format || 'painting'; if (o.voiceAt) o.seconds = resolveScene(s, J(f('build/voice.json'))).duration; } catch (e) { o.problem = e.message; }
  return o;
}

// Another program on this PC may be exporting; pc-turn.mjs keeps a note of it. Read only.
function elsewhere() { try { const t = J(path.join(ROOT, '..', '.turn-heavy.json')); return Date.now() < t.until ? { who: t.who, why: t.why } : null; } catch { return null; } }

// Covers are made one at a time from the first part of the video, so the file is never held open while an export replaces it.
let queue = Promise.resolve();
const cover = ep => {
  const src = path.join(EP, ep, 'final.mp4'), at = when(src), out = path.join(COVERS, `${ep}-${Math.round(at)}.jpg`);
  return !at ? null : fs.existsSync(out) ? out : queue = queue.catch(() => {}).then(() => makeCover(src, out));
};
async function makeCover(src, out) {
  if (os.freemem() < 350e6 || job.busy || elsewhere()) return null; // exports come first; the shelf shows a lettered cover meanwhile
  fs.mkdirSync(COVERS, { recursive: true });
  const fd = fs.openSync(src, 'r'), head = Buffer.alloc(Math.min(fs.fstatSync(fd).size, 5e6)); fs.readSync(fd, head, 0, head.length, 0); fs.closeSync(fd);
  await new Promise(ok => { const p = spawn('ffmpeg', ['-v', 'error', '-y', '-threads', '1', '-i', 'pipe:0', '-ss', '0.9', '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '5', out], { stdio: ['pipe', 'ignore', 'ignore'] }); p.stdin.on('error', () => {}); p.on('error', ok); p.on('close', ok); p.stdin.end(head); });
  return fs.existsSync(out) ? out : null;
}

await serve(PORT, async (q, r, u) => {
  const local = [`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(q.headers.host) && (q.method === 'GET' || q.headers.origin === `http://${q.headers.host}`);
  if (local && await handle(q, r, u, PORT)) return true;
  if (u.pathname === '/') { u.pathname = '/next.html'; return false; }
  if (!u.pathname.startsWith('/api/')) return false;
  const send = (o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(o)); return true; };
  // Only the editor page itself may change files.
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(q.headers.host) || (q.method !== 'GET' && q.headers.origin !== `http://${q.headers.host}`)) return send({ error: 'not allowed' }, 403);
  const eps = episodes(), name = u.pathname.slice(5), ep = u.searchParams.get('ep');
  if (name === 'episodes') return send(eps);
  if (name === 'job') return send({ ...job, now: Date.now(), elsewhere: elsewhere() });
  if (name === 'library') { let sounds = []; try { sounds = Object.keys(J(path.join(ROOT, 'sounds/index.json'))); } catch {} return send({ episodes: eps.map(describe), sounds }); }
  if (!eps.includes(ep)) return send({ error: 'unknown episode' }, 404);
  if (name === 'cover' && q.method === 'GET') { const f = await cover(ep); if (!f) { r.writeHead(204).end(); return true; } r.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'max-age=86400' }).end(fs.readFileSync(f)); return true; }
  if (q.method !== 'POST') return send({ error: 'unknown' }, 404);
  if (name === 'save') {
    const s = JSON.parse(await body(q)), v = path.join(EP, ep, 'build/voice.json'), f = path.join(EP, ep, 'scene.json');
    if (fs.existsSync(v)) { const voice = J(v); if (voice.length === s.voice.lines.length) resolveScene(s, voice); } // refuses broken times
    fs.copyFileSync(f, path.join(EP, ep, 'scene.previous.json')); fs.writeFileSync(f, JSON.stringify(s, null, 1)); return send({ ok: true });
  }
  if (!Object.hasOwn(JOBS, name)) return send({ error: 'unknown' }, 404);
  if (job.busy) return send({ error: 'Still working on the last job' }, 409);
  job = { name, ep, started: Date.now(), log: '', busy: true, code: 0 }; const j = job, [script, ...args] = JOBS[name](ep);
  const p = spawn(process.execPath, [path.join(ROOT, 'engine', script), ...args]); for (const s of [p.stdout, p.stderr]) s.on('data', d => j.log += d);
  p.on('error', e => { j.log += e.message; j.busy = false; j.code = 1; }); p.on('close', c => { j.busy = false; j.code = c; j.ended = Date.now(); });
  return send({ ok: true });
});
const url = `http://localhost:${PORT}/`; console.log('Motion Studio is open at ' + url + '  (close this window to stop it)'); if (!process.argv.includes('--quiet')) !process.env.STUDIO_APP && spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore' });
