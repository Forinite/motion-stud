// The redesigned editor: opens episodes, plays them, keeps undo and save. Panels live in the files beside this one.
import { createPlayer } from '../player.js'; import { key } from '../timing.js';
import { $, get, shift, clock, ask, round } from './util.js';
import { loadLibrary, info, nice, showShelf, onOpen } from './library.js';
import { setupTimeline, lanes, headTo, resetZoom } from './timeline.js';
import { setupInspector, side, refreshHints } from './inspector.js';
import { setupFinish, finish, resume, working } from './finish.js';

const au = $('au'); let past = [], disk = '', heard = '', building = null, webgl = false, turn = 0, loadingEp = false;
const S = { ep: null, raw: null, voice: null, pl: null, sel: null, T: 0, files: {}, elsewhere: null, dirty: () => !!S.raw && JSON.stringify(S.raw) !== disk, soundOld: () => !!S.raw && soundOf(S.raw) !== heard };
const soundOf = r => JSON.stringify([r.voice, r.sfx, r.music, r.duration, r.tail]), base = ep => `/episodes/${encodeURIComponent(ep)}/`;
let quiet; const say = (m, bad) => { const e = $('msg'); e.textContent = m; e.title = m; e.className = bad ? 'bad' : ''; clearTimeout(quiet); if (!bad) quiet = setTimeout(status, 5000); };
const status = () => { const e = $('msg'); e.className = ''; e.textContent = !S.raw ? '' : S.dirty() ? 'Not saved yet' : 'All changes saved'; };
const buttons = () => { $('undo').disabled = !past.length; $('save').disabled = !S.dirty(); };

/* Playing */
let playing = false, from = 0;
const icon = () => { $('play').disabled = !S.pl; if (!S.pl) for (const b of ['zin', 'zout', 'zfit']) $(b).disabled = true; $('play').querySelector('path').setAttribute('d', playing ? 'M4 2h4v16H4zM12 2h4v16h-4z' : 'M4 1l14 9-14 9z'); $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); hint(); };
const draw = follow => { if (!S.pl) return; S.pl.render(Math.min(S.T, S.pl.scene.duration - .001)); $('time').textContent = `${clock(S.T)} / ${clock(S.pl.scene.duration)}`; headTo(follow); };
const seek = t => { if (!S.pl) return; S.T = Math.max(0, Math.min(S.pl.scene.duration, t)); if (S.files.mixAt) au.currentTime = S.T; from = performance.now() - S.T * 1000; draw(); };
function frame() { if (!playing) return; S.T = Math.min(S.pl.scene.duration, S.files.mixAt ? au.currentTime : (performance.now() - from) / 1000); draw(true); if (!S.files.mixAt && S.T >= S.pl.scene.duration) return stop(); requestAnimationFrame(frame); }
const stop = () => { playing = false; au.pause(); icon(); };
function play() {
  if (!S.pl) return; if (playing) return stop(); if (S.T >= S.pl.scene.duration - .05) seek(0); from = performance.now() - S.T * 1000;
  playing = true; icon();
  if (S.files.mixAt) au.play().catch(e => { if (e.name === 'AbortError') return; S.files.mixAt = 0; from = performance.now() - S.T * 1000; say('The sound file would not play, so this is silent.', true); }); else say('No sound built yet, so this is silent.');
  frame();
}
au.onpause = () => { if (playing && S.files.mixAt) { playing = false; icon(); if (au.ended) { S.T = S.pl.scene.duration; draw(); } } };
$('play').onclick = play;
const hint = () => { $('hint').textContent = !S.pl ? '' : playing ? 'Space pauses' : 'Drag the picture to aim. Scroll to zoom in.'; $('c').classList.toggle('aim', !!S.pl && !playing); };

/* Changing things */
const refresh = note => { lanes(); draw(); refreshHints(); finish(); if (note) say(note); else status(); };
// Runs one change. A change that breaks the scene is put back and explained.
function change(f, note) {
  const was = JSON.stringify(S.raw);
  try { f(); if (JSON.stringify(S.raw) === was) { lanes(); return true; } S.pl?.load(S.raw, S.voice); draw(); past.push(was); if (past.length > 100) past.shift(); }
  catch (e) { S.raw = JSON.parse(was); S.pl?.load(S.raw, S.voice); draw(); if (S.pl) lanes(); const m = /^Bad time: (.*)/.exec(e.message); say(m ? `“${m[1]}” is not a time. Use seconds, like 3.5.` : e.message, true); return false; }
  if (S.pl) refresh(note); else { finish(); status(); } $('epTitle').textContent = nice(S.raw.title || S.ep).name; return true;
}
function undo() { if (!past.length) return say('Nothing to undo'); S.raw = JSON.parse(past.pop()); S.pl?.load(S.raw, S.voice); if (S.sel && S.sel.split('.').reduce((o, k) => o?.[k], S.raw) === undefined) S.sel = null; side(); if (S.pl) refresh('Undone'); else finish(); $('epTitle').textContent = nice(S.raw.title || S.ep).name; }
const select = (k, redraw) => { S.sel = k; side(); if (redraw && S.pl) lanes(); };
function duplicate() { const [kind, n] = S.sel.split('.'); if (change(() => { const c = structuredClone(S.raw[kind][n]); for (const k of ['at', 'to', 't']) if (c[k] !== undefined) c[k] = shift(c[k], .5); S.raw[kind].push(c); }, 'Copied, half a second later')) select(`${kind}.${S.raw[kind].length - 1}`, true); }
function remove() { const [kind, n] = (S.sel || '').split('.'); if (kind !== 'sfx' && kind !== 'flashes') return; S.sel = null; if (change(() => S.raw[kind].splice(n, 1), 'Removed. Undo brings it back.')) side(); }

async function save() {
  if (!S.raw || !S.dirty()) return true; const ep = S.ep, body = JSON.stringify(S.raw);
  try {
    if (JSON.stringify(await get(base(ep) + 'scene.json')) !== disk && await ask('This episode changed on disk', 'Something else edited it while it was open here. Saving replaces those edits with yours.', [['Save mine', 'go'], ['Cancel', '', true]]) !== 'go') return false;
    const r = await fetch('/api/save?ep=' + encodeURIComponent(ep), { method: 'POST', body }).then(r => r.text()); let o; try { o = JSON.parse(r); } catch { throw new Error(r); } if (o.error) throw new Error(o.error);
    if (ep === S.ep) { disk = body; if (S.soundOld()) localStorage['soundOld:' + ep] = Date.now(); S.files = await files(ep); say('Saved'); finish(); } return true;
  } catch (e) { say('Not saved. ' + (e instanceof TypeError ? 'Is the Motion Studio window still open?' : e.message), true); return false; }
}

/* Aiming the camera by dragging the picture. Paintings have one camera per shot; comics have one per panel. */
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const shape = (poly, t) => { if (Array.isArray(poly[0])) return poly; const o = key(poly.map(k => ({ t: k.t, ease: k.ease, ...Object.fromEntries(k.pts.flatMap(([x, y], i) => [['x' + i, x], ['y' + i, y]])) })), t); return poly[0].pts.map((_, i) => [o['x' + i], o['y' + i]]); };
function aim(e, box) {
  const sc = S.pl.scene, s = S.pl.shotAt(S.T), i = sc.shots.indexOf(s), near = ks => ks.reduce((b, k, j) => Math.abs(k.t - S.T) < Math.abs(ks[b].t - S.T) ? j : b, 0), shot = () => S.raw.shots[i];
  if (s.camera && S.pl.camera) { const j = near(s.camera), w = S.pl.camera(s, S.T).w, a = S.pl.aspect(s); return { k: () => shot().camera[j], sx: w / box.width, sy: w / box.width * a, rot: 0, min: .05, max: 1, n: 1e4 }; }
  const x = (e.clientX - box.left) / box.width * 100, y = (e.clientY - box.top) / box.width * 100;
  for (let p = (s.panels || []).length - 1; p >= 0; p--) { const q = s.panels[p]; if (S.T < q.at || (q.to !== undefined && S.T > q.to) || !q.camera?.length || !S.raw.art[q.set]) continue; const pts = shape(q.poly, S.T); if (!inside(pts, x, y)) continue;
    const xs = pts.map(v => v[0]), j = near(q.camera), c = key(q.camera, S.T), z = c.w / ((Math.max(...xs) - Math.min(...xs)) / 100 * box.width), [W, H] = S.raw.art[q.set].space; return { k: () => shot().panels[p].camera[j], sx: z, sy: z, rot: (c.rot || 0) * Math.PI / 180, min: W * .05, max: W * 1.5, n: 10, W, H }; }
}
function bind(c) {
  c.onpointerdown = e => {
    if (playing || !S.pl || e.button) return; const box = c.getBoundingClientRect(), a = aim(e, box); if (!a) return; const was = JSON.stringify(S.raw), k = a.k(), X = k.x, Y = k.y, cos = Math.cos(a.rot), sin = Math.sin(a.rot); let moved = false; c.setPointerCapture(e.pointerId);
    const lim = (v, m) => m ? Math.max(0, Math.min(m, v)) : v;
    c.onpointermove = m => { const dx = m.clientX - e.clientX, dy = m.clientY - e.clientY; if (!moved && Math.hypot(dx, dy) < 3) return; moved = true; k.x = round(lim(X - (dx * cos + dy * sin) * a.sx, a.W), a.n); k.y = round(lim(Y - (dy * cos - dx * sin) * a.sy, a.H), a.n); S.pl.load(S.raw, S.voice); draw(); };
    c.onpointerup = c.onpointercancel = () => { c.onpointermove = c.onpointerup = null; if (!moved) return; past.push(was); if (past.length > 100) past.shift(); side(); refresh('Camera aimed'); };
  };
  let wheelAt = 0, wheelKey = null;
  c.onwheel = e => { e.preventDefault(); if (playing || !S.pl) return; const a = aim(e, c.getBoundingClientRect()); if (!a) return; const k = a.k(); if (performance.now() - wheelAt > 700 || wheelKey !== k) { past.push(JSON.stringify(S.raw)); if (past.length > 100) past.shift(); } wheelAt = performance.now(); wheelKey = k; k.w = round(Math.max(a.min, Math.min(a.max, k.w * (e.deltaY > 0 ? 1.05 : .952))), a.n); S.pl.load(S.raw, S.voice); draw(); buttons(); clearTimeout(c.late); c.late = setTimeout(() => { side(); refresh('Camera zoomed'); }, 250); };
}

/* Opening an episode */
async function files(ep) {
  await loadLibrary(); const i = info(ep); if (!i.basic) return { ...i };
  const has = async f => { try { const r = await fetch(base(ep) + f, { headers: { range: 'bytes=0-0' }, cache: 'no-store' }); return r.ok ? 1 : 0; } catch { return 0; } }; // the older server gives no dates
  return { mixAt: await has('build/mix.wav'), voiceAt: await has('build/voice.json'), finalAt: await has('final.mp4'), draftAt: await has('draft.mp4') };
}
async function mount(me) {
  const old = $('c'), c = old.cloneNode(); if (webgl) old.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); old.replaceWith(c); old.width = old.height = 1; $('blank').hidden = true;
  const pl = await createPlayer(c, S.raw, S.voice, base(S.ep), innerHeight > 900 ? .5 : .4); if (me !== turn) return; S.pl = pl; webgl = S.raw.format !== 'comic'; bind(c); if (S.files.mixAt) au.src = `${base(S.ep)}build/mix.wav?${Date.now()}`; else au.removeAttribute('src');
}
async function open(ep) {
  if (loadingEp) return; if (S.raw && ep === S.ep) return showShelf(false);
  if (S.dirty()) { const a = await ask('Save your changes?', `“${nice(S.raw.title || S.ep).name}” has changes that are not saved.`, [['Throw them away', 'drop'], ['Stay here', ''], ['Save', 'save', true]]); if (!a || (a === 'save' && !await save())) return; }
  loadingEp = true; const me = ++turn; stop(); showShelf(false, ep); say('Opening…');
  try {
    const f = await files(ep), raw = await get(base(ep) + 'scene.json'), voice = f.voiceAt ? await get(base(ep) + 'build/voice.json') : null;
    Object.assign(S, { ep, raw, voice, files: f, pl: null, sel: null, T: 0 }); past = []; disk = JSON.stringify(raw); heard = +localStorage['soundOld:' + ep] > f.mixAt ? '' : soundOf(raw); $('tl').replaceChildren(); $('time').textContent = '';
    $('epTitle').textContent = nice(raw.title || ep).name; document.title = nice(raw.title || ep).name + ' - Motion Studio'; $('page').style.setProperty('--ar', raw.width / raw.height); localStorage.lastEpisode = ep; history.replaceState(null, '', '#' + encodeURIComponent(ep));
    if (voice) { await mount(me); resetZoom(); lanes(); draw(); status(); } else { $('blank').hidden = false; $('blank').textContent = 'This episode has no voices yet. Press Build next to Sound, and the picture will appear.'; status(); }
    side(); finish(); icon();
  } catch (e) { $('blank').hidden = false; $('blank').textContent = 'This episode could not be opened. ' + e.message; S.raw = S.pl = S.voice = null; S.ep = ep; S.files = {}; disk = ''; past = []; $('tl').replaceChildren(); $('epTitle').textContent = ep; say('Could not open it: ' + e.message, true); side(); finish(); } loadingEp = false;
}
async function soundBuilt() {
  S.files = await files(S.ep); S.voice = await get(base(S.ep) + 'build/voice.json'); const t = S.T; stop();
  if (S.pl) { S.pl.load(S.raw, S.voice); au.src = `${base(S.ep)}build/mix.wav?${Date.now()}`; } else { await mount(turn); }
  heard = building ?? soundOf(JSON.parse(disk)); building = null; if (!S.soundOld()) delete localStorage['soundOld:' + S.ep]; side(); lanes(); seek(t); icon();
}

/* Wiring */
const on = { seek, select, change, say, duplicate, remove, save, files, soundBuilt, buttons, soundStart: () => building = soundOf(JSON.parse(disk)) };
setupTimeline(S, on); setupInspector(S, on); setupFinish(S, on); onOpen(open); icon();
$('undo').onclick = undo; $('save').onclick = save; $('shelfBtn').onclick = () => showShelf($('shelf').hidden, S.ep);
onkeydown = e => {
  if ($('ask').open) return; if (e.key === 'Escape') { if (!$('shelf').hidden) showShelf(false); else if (S.sel) select(null, true); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); document.activeElement?.blur?.(); save(); return; }
  if (!$('shelf').hidden || (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  if (e.code === 'Space' && !(e.target.closest('button,a,summary') && e.target.matches(':focus-visible'))) { e.preventDefault(); play(); }
  if (e.ctrlKey || e.altKey) return; const step = e.shiftKey ? 1 : .1;
  if (e.key === 'ArrowLeft') { e.preventDefault(); seek(S.T - step); } if (e.key === 'ArrowRight') { e.preventDefault(); seek(S.T + step); } if (e.key === 'Home') seek(0); if (e.key === 'End') seek(1e9); if (e.key === 'Delete') remove();
};
onbeforeunload = e => { if (S.dirty()) e.preventDefault(); };
window.studio = { get raw() { return S.raw; }, get T() { return S.T; }, get ep() { return S.ep; }, get sel() { return S.sel; }, get playing() { return playing; }, get dirty() { return S.dirty(); }, seek, open };

try {
  await document.fonts.load("12px Lettering"); const list = await loadLibrary(), want = [decodeURIComponent(location.hash.slice(1)), localStorage.lastEpisode].find(x => info(x));
  if (!list.length) { $('epTitle').textContent = 'No episodes yet'; $('blank').hidden = false; $('blank').textContent = 'No episodes yet. Each one is a folder in “episodes”.'; } else { await open(want || list[0].ep); if (!want) showShelf(true, S.ep); }
} catch (e) { say('Could not reach the studio. ' + e.message, true); }
await resume();
// Notice when another program starts or finishes an export.
setInterval(async () => { if (document.hidden || working()) return; try { const o = (await get('/api/job')).elsewhere || null; if (JSON.stringify(o) !== JSON.stringify(S.elsewhere || null)) { S.elsewhere = o; finish(); } } catch {} }, 15000);
