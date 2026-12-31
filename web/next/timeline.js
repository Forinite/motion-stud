// The timeline: its own scrolling, zoom, and rows that make room so every sound's name can be read.
import { $, h, soundName, tuneName, shift, plain, clock } from './util.js';
const LEFT = 74, PAD = 84, pen = document.createElement('canvas').getContext('2d');
let S, on, zoom = 1, pps = 40;
const tl = $('tl'), D = () => S.pl.scene.duration, fit = () => (tl.clientWidth - LEFT - PAD) / D(), top = () => Math.max(1, 260 / fit());
const BOLT = '<svg viewBox="0 0 18 22" aria-hidden="true"><path d="M11 1 2 13h5l-2 8 11-13h-6z"/></svg>';

export function setupTimeline(state, handlers) {
  S = state; on = handlers;
  $('zin').onclick = () => setZoom(zoom * 1.5); $('zout').onclick = () => setZoom(zoom / 1.5); $('zfit').onclick = () => setZoom(1);
  tl.addEventListener('wheel', e => { if (!e.ctrlKey || !S.pl) return; e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - tl.getBoundingClientRect().left); }, { passive: false });
  // Empty space or the ruler: move the playhead.
  tl.onpointerdown = e => {
    if (!S.pl || e.button || e.target.closest('.b,.k')) return; const box = tl.getBoundingClientRect(); if (e.clientX - box.left > tl.clientWidth || e.clientY - box.top > tl.clientHeight) return;
    const go = m => on.seek((m.clientX - box.left + tl.scrollLeft - LEFT) / pps); go(e); tl.setPointerCapture(e.pointerId); tl.onpointermove = go; tl.onpointerup = tl.onpointercancel = () => tl.onpointermove = null;
  };
  new ResizeObserver(() => S.pl && lanes()).observe(tl);
}
function setZoom(z, x = null) {
  if (!S.pl) return; const px = x ?? Math.min(tl.clientWidth, Math.max(LEFT, LEFT + S.T * pps - tl.scrollLeft)), t = (px - LEFT + tl.scrollLeft) / pps;
  zoom = Math.max(1, Math.min(top(), z)); lanes(); tl.scrollLeft = t * pps + LEFT - px;
}
export const resetZoom = () => { zoom = 1; tl.scrollTo(0, 0); };
export function headTo(follow) {
  const e = $('head'); if (!e) return; const x = LEFT + S.T * pps; e.style.left = x + 'px';
  if (follow && zoom > 1 && (x < tl.scrollLeft + LEFT || x > tl.scrollLeft + tl.clientWidth - 40)) tl.scrollLeft = x - LEFT - 30;
}
// Give each item the first row where it fits.
function pack(list) { const ends = []; for (const o of list) { let r = ends.findIndex(e => e <= o.x + .5); if (r < 0) r = ends.length; ends[r] = o.x + o.w + 3; o.r = r; } return Math.max(1, ends.length); }

export function lanes() {
  const sc = S.pl.scene, raw = S.raw, keep = document.activeElement?.dataset?.key; zoom = Math.min(zoom, top()); pps = fit() * zoom;
  const roll = h('div', { id: 'roll', style: `width:${LEFT + D() * pps + PAD}px` }), lane = (name, height) => { const b = h('div'), l = h('div', { className: 'lane', style: `height:${height}px` }, h('b', {}, name), b); roll.append(l); return b; };
  $('zout').disabled = $('zfit').disabled = zoom <= 1; $('zin').disabled = zoom >= top() - .01;

  function block(box, cls, a, w, y, height, text, key, move, title = text) {
    const e = h('button', { className: `b ${cls}${S.sel === key ? ' on' : ''}`, title, style: `left:${a * pps}px;width:${w}px;top:${y}px;height:${height}px`, 'data-key': key }); if (cls === 'flash') { e.innerHTML = BOLT; e.setAttribute('aria-label', title); } else e.append(cls === 'voice' ? h('span', {}, text) : text); box.append(e);
    const pick = () => { on.select(key); tl.querySelectorAll('.b.on').forEach(x => x.classList.remove('on')); e.classList.add('on'); if (!move) on.seek(a + .01); };
    e.onclick = ev => { if (!ev.detail) pick(); }; // from the keyboard
    e.onpointerdown = ev => {
      if (ev.button) return; pick(); if (!move) return; const x0 = ev.clientX, s0 = tl.scrollLeft; let d = 0, live = false; e.setPointerCapture(ev.pointerId);
      e.onpointermove = m => { const px = m.clientX - x0 + tl.scrollLeft - s0; if (!live && Math.abs(px) < 3) return; live = true; d = Math.max(-a, Math.min(D() - .01 - a, px / pps)); e.style.left = (a + d) * pps + 'px'; on.say(`${title}: ${clock(a + d)}`); };
      e.onpointerup = () => { e.onpointermove = null; if (live && Math.abs(d) >= .01) on.change(() => move(d), `Moved to ${clock(a + d)}`); else lanes(); }; e.onpointercancel = () => lanes();
    }; return e;
  }
  const wide = (a, b) => Math.max((b - a) * pps, 8);

  // Ruler: a label roughly every 70 pixels
  const step = [.5, 1, 2, 5, 10, 15, 30, 60].find(s => s * pps >= 58) || 60, r = lane('', 22); r.parentNode.classList.add('ruler');
  for (let t = 0; t <= D(); t += step / (step === .5 ? 1 : step % 5 ? 2 : 5)) { const big = Math.abs(t / step - Math.round(t / step)) < .001; r.append(h('i', { className: big ? 'big' : '', style: `left:${t * pps}px` }, big ? `${Math.floor(t / 60)}:${step < 1 ? (t % 60).toFixed(1).padStart(4, '0') : String(Math.round(t % 60)).padStart(2, '0')}` : '')); }

  const L1 = lane('Shots', 32);
  sc.shots.forEach((s, i) => block(L1, 'shot', s.from, wide(s.from, s.to) - 2, 3, 26, s.id, 'shots.' + i));
  sc.shots.forEach((s, i) => (s.camera || []).forEach((k, j) => L1.append(h('button', { className: 'k', title: 'Camera point', 'aria-label': 'Camera point in ' + s.id, style: `left:${k.t * pps}px`, onclick: () => { on.select('shots.' + i); lanes(); on.seek(j === s.camera.length - 1 ? k.t - .02 : k.t + .01); } }))));

  pen.font = "12px Lettering, 'Segoe UI'"; const text = s => Math.ceil(pen.measureText(s).width);
  // A short line's bubble may grow into the quiet after it, so its words can be read. With no room for a word it shows its line number; zoom in for the text.
  const L2 = lane('Voice', 40);
  S.voice.forEach((v, i) => { const t = plain(raw.voice.lines[i]?.text ?? v.text), real = wide(v.start, v.end), room = ((S.voice[i + 1]?.start ?? D()) - v.start) * pps - 3, w = Math.max(real, Math.min(room, text(t) > 90 ? text(t) * .62 + 24 : text(t) + 22)), fits = w >= 56 || Math.max(...t.split(' ').map(text)) <= w - 19; block(L2, 'voice', v.start, w, 3, 34, fits ? t : String(i + 1), 'voice.lines.' + i, null, t).style.setProperty('--len', real + 'px'); });
  const L4 = lane('Flashes', 28);
  sc.flashes.forEach((f, i) => block(L4, 'flash', f.t, 18, 3, 22, '', 'flashes.' + i, d => { raw.flashes[i].t = shift(raw.flashes[i].t, d); }, 'Flash'));

  const sounds = sc.sfx.map((s, i) => { const name = soundName(s.s), long = s.to !== undefined; return { i, a: s.at, x: s.at * pps, w: long ? Math.max(wide(s.at, s.to), text(name) + 17) : text(name) + 15, name, long }; }).sort((a, b) => b.long - a.long || a.a - b.a), bars = sounds.filter(o => o.long), flags = sounds.filter(o => !o.long);
  const n1 = bars.length ? pack(bars) : 0, n2 = flags.length ? pack(flags) : 0; flags.forEach(o => o.r += n1);
  const L3 = lane('Sounds', Math.max(1, n1 + n2) * 21 + 5);
  sounds.forEach(o => block(L3, 'sfx' + (o.long ? '' : ' once'), o.a, o.w, 3 + o.r * 21, 18, o.name, 'sfx.' + o.i, d => { const q = raw.sfx[o.i]; q.at = shift(q.at, d); if (q.to !== undefined) q.to = shift(q.to, d); }));

  if (sc.labels.length) { const ls = sc.labels.map((l, i) => ({ l, i, x: l.from * pps, w: Math.max(wide(l.from, l.to), text(l.text) + 17) })), n = pack(ls), L = lane('Titles', n * 23 + 5); ls.forEach(o => block(L, 'title', o.l.from, o.w, 3 + o.r * 23, 20, o.l.text, 'labels.' + o.i, d => { const q = raw.labels[o.i]; q.from = shift(q.from, d); q.to = shift(q.to, d); })); }

  const ms = ['tunes', 'parts'].flatMap(k => (sc.music[k] || []).map((m, i) => ({ key: `music.${k}.${i}`, name: tuneName(m), a: m.at, x: m.at * pps, w: Math.max(wide(m.at, m.to), text(tuneName(m)) + 17) }))).sort((a, b) => a.a - b.a);
  const L5 = lane('Music', (ms.length ? pack(ms) : 1) * 21 + 5); ms.forEach(o => block(L5, 'music', o.a, o.w, 3 + o.r * 21, 18, o.name, o.key));

  roll.append(h('div', { id: 'head' })); const x = tl.scrollLeft, y = tl.scrollTop; tl.replaceChildren(roll); tl.scrollLeft = x; tl.scrollTop = y; if (keep) tl.querySelector(`[data-key="${keep}"]`)?.focus({ preventScroll: true }); headTo();
}
