// node engine/render.mjs <episode> [--draft]         full video; unchanged shots come from the cache
// node engine/render.mjs <episode> --at=1,5.2 --out=DIR [--scale=.5]   still frames
import { spawn, spawnSync } from 'node:child_process'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { serve, body, ROOT } from './server.mjs'; import { resolveScene, captions } from '../web/timing.js';
const ep = process.argv[2] || 'pilot', opt = n => { const a = process.argv.find(x => x.startsWith('--' + n)); return a && (a.split('=')[1] ?? true); };
const at = opt('at'), draft = !!opt('draft'), scale = +(opt('scale') || (draft ? .5 : 1)), dir = path.join(ROOT, 'episodes', ep), t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8'), json = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const raw = json('scene.json'), voice = json('build/voice.json'), sc = resolveScene(raw, voice), fps = draft ? 15 : raw.fps, CRF = draft ? 25 : 21;
const artOf = s => [...new Set([s.art, s.inset?.art, ...(s.panels || []).map(p => p.set)].filter(Boolean))];
let times, segs = [], todo = [];
if (at) times = String(at).split(',').map(Number);
else {
  const N = Math.round(sc.duration * fps), caps = raw.format === 'comic' ? [] : captions(voice), code = (raw.format === 'comic' ? read('web/comic.js') : read('web/player.js')) + read('web/timing.js'), near = (l, a, b) => l.filter(x => x.from < b && x.to > a);
  for (let i = 0; i < N;) {
    const s = sc.shots.find(s => i / fps >= s.from - 1e-6 && i / fps < s.to - 1e-6) || sc.shots.at(-1); let j = i + 1; while (j < N && j / fps < s.to - 1e-6) j++; if (s === sc.shots.at(-1)) j = N;
    const a = i / fps, b = j / fps, used = artOf(s).map(k => [raw.art[k], (raw.art[k].layers || [raw.art[k]]).map(l => fs.statSync(path.join(dir, l.src)).mtimeMs)]);
    const h = createHash('sha1').update(JSON.stringify([code, s, used, near(caps, a, b), near(sc.labels, a, b), sc.flashes.filter(f => f.t < b && f.t + 1 > a), sc.fades, i, j, fps, scale, CRF, raw.width, raw.height])).digest('hex').slice(0, 14);
    segs.push({ id: s.id, i, j, file: path.join(ROOT, 'cache', `${ep}-${s.id}-${h}.mp4`) }); i = j;
  }
  for (const s of segs) s.hit = fs.existsSync(s.file);
  console.log(segs.map(s => `${s.id}: ${s.hit ? 'cached' : s.j - s.i + ' frames'}`).join(', '));
  // --next renders one missing shot and stops, which keeps memory low on small PCs
  todo = segs.filter(s => !s.hit); if (opt('next')) todo = todo.slice(0, 1);
  times = todo.flatMap(s => Array.from({ length: s.j - s.i }, (_, k) => (s.i + k) / fps));
}
if (at) fs.mkdirSync(opt('out'), { recursive: true }); else fs.mkdirSync(path.join(ROOT, 'cache'), { recursive: true });
const V = ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'animation', '-threads', 2, '-rc-lookahead', 15, '-crf', CRF, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
let cur = null;
async function put(b) { // frames arrive in order
  if (!cur) { const s = todo.shift(); cur = { s, left: s.j - s.i, p: spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', fps, '-i', '-', '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p', ...V, s.file + '.part.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] }) }; cur.p.stdin.on('error', () => {}); cur.end = new Promise(r => cur.p.on('exit', r)); }
  if (!cur.p.stdin.write(b)) await Promise.race([new Promise(k => cur.p.stdin.once('drain', k)), cur.end]);
  if (--cur.left === 0) { const c = cur; cur = null; c.p.stdin.end(); if (await c.end) throw new Error('ffmpeg failed on shot ' + c.s.id); fs.renameSync(c.s.file + '.part.mp4', c.s.file); console.log(`shot ${c.s.id} done, ${secs()}`); }
}
let err = '';
if (times.length && os.freemem() < 250e6) { console.error('Not enough free memory (' + Math.round(os.freemem() / 1e6) + ' MB). Close something and run it again; finished shots are kept.'); process.exit(3); }
const arts = at ? null : [...new Set(todo.flatMap(s => artOf(sc.shots.find(y => y.id === s.id))))];
if (times.length) {
  const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(f => f && fs.existsSync(f));
  const wait = new Map(); let next = 0, chain = Promise.resolve(), finish; const done = new Promise(r => finish = r);
  const srv = await serve(0, async (q, r, u) => {
    if (u.pathname === '/times') { r.end(JSON.stringify({ times, arts })); return true; }
    if (u.pathname === '/frame') { const i = +u.searchParams.get('i'), b = await body(q);
      if (at) fs.writeFileSync(path.join(opt('out'), String(i).padStart(2, '0') + '.jpg'), b);
      else { wait.set(i, b); while (wait.has(next)) { const x = wait.get(next); wait.delete(next++); chain = chain.then(() => put(x)); } chain.catch(e => finish(e.message)); await chain; }
      r.end(); return true; }
    if (u.pathname === '/done') { const e = String(await body(q)); r.end(); finish(e); return true; }
  });
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-')), br = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions', process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=swiftshader', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--ignore-gpu-blocklist', '--user-data-dir=' + prof, `http://127.0.0.1:${srv.address().port}/render.html?ep=${encodeURIComponent(ep)}&scale=${scale}`], { stdio: 'ignore' });
  br.on('error', e => finish(e.message)); br.on('exit', c => finish('browser closed early (' + c + ')'));
  err = await done; br.removeAllListeners('exit'); const gone = new Promise(r => br.on('exit', r)); br.kill(); await Promise.race([gone, new Promise(r => setTimeout(r, 4000))]);
  srv.closeAllConnections(); srv.close(); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {}
}
const left = segs.filter(s => !fs.existsSync(s.file)).length;
if (!err && left) console.log(left + ' shot(s) left');
if (!err && !at && !left) {
  const out = path.join(dir, draft ? 'draft.mp4' : 'final.mp4'), list = path.join(dir, 'build/shots.txt'); fs.writeFileSync(list, segs.map(s => `file '${s.file.replaceAll('\\', '/')}'`).join('\n'));
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', path.join(dir, 'build/mix.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out + '.part.mp4'], { encoding: 'utf8' });
  if (r.status) err = r.stderr; else { fs.renameSync(out + '.part.mp4', out); // forget shots of this episode that have not been used for three days
    const keep = new Set(segs.map(s => path.basename(s.file))); for (const s of segs) fs.utimesSync(s.file, new Date(), new Date());
    for (const n of fs.readdirSync(path.join(ROOT, 'cache'))) { const f = path.join(ROOT, 'cache', n); if (n.startsWith(ep + '-') && n.includes('.mp4') && !keep.has(n) && Date.now() - fs.statSync(f).mtimeMs > 2592e5) fs.rmSync(f); } }
}
if (err) { console.error(err); process.exitCode = 1; } else console.log(`done in ${secs()}`);
