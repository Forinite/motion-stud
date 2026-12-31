// The details panel: the selected block in plain words, or the whole episode when nothing is selected.
import { $, h, soundName, tuneName, shift, explain, plain, clock, round } from './util.js';
import { extraSounds } from './library.js';
let S, on, hints = [], expert = false;
export const setupInspector = (state, handlers) => { S = state; on = handlers; };
const at = p => p.split('.').reduce((o, k) => o?.[k], S.raw), put = (p, v) => { const k = p.split('.'), n = k.pop(), o = k.reduce((a, b) => a[b], S.raw); if (v === undefined) delete o[n]; else o[n] = v; };
export const refreshHints = () => hints.forEach(f => f());

const TIME = 'time', NUM = 'number', TEXT = 'text';
// key: [label, kind, help]
const FORMS = {
  shots: { id: ['Name', TEXT], from: ['Starts', TIME], to: ['Ends', TIME], art: ['Picture', TEXT], paper: ['Page colour', TEXT], rain: ['Rain', NUM], water: ['Moving water', NUM], sky: ['Moving sky', NUM], sway: ['Swaying', NUM], drift: ['Camera drift', NUM], focus: ['Blurred edges', NUM], dust: ['Floating dust', NUM], candle: ['Candle flicker', NUM], ambient: ['Room light', NUM], open: ['Camera may leave picture', NUM, '1 is yes, 0 is no'] },
  voice: { text: ['Words', 'long', 'Put | where the caption should break.'], say: ['Say it like this', TEXT, 'Only if a word is pronounced wrongly.'], who: ['Speaker', 'who'], gap: ['Pause before', NUM, 'Seconds of quiet before this line'], at: ['Starts no earlier than', NUM, 'Seconds'], to: ['Should end by', NUM, 'Seconds'] },
  sfx: { s: ['Sound', 'sound'], at: ['Plays at', TIME], to: ['Stops at', TIME], gain: ['Loudness', 'level'], wet: ['Echo', 'level'], p: ['Pitch', NUM, 'Hz'] },
  flashes: { t: ['Strikes at', TIME], a: ['Brightness', 'level'], color: ['Colour', TEXT] },
  labels: { text: ['Words', TEXT], from: ['Appears', TIME], to: ['Goes', TIME], size: ['Size', NUM], y: ['Height on screen', NUM, '0 is the top, 1 is the bottom'] },
  music: { inst: ['Instrument', TEXT], at: ['Starts', TIME], to: ['Stops', TIME], gain: ['Loudness', 'level'], wet: ['Echo', 'level'], bpm: ['Speed', NUM, 'Beats per minute'], notes: ['Notes', 'long'], swing: ['Swing', NUM], root: ['Lowest note', NUM, 'Hz'], tense: ['Tension', 'level'], pulse: ['Pulse', NUM] },
};
const BUILT_IN = 'storm thunder wave creak whoosh boom heart room click step slice cloth thud sea clock lute snap match breath door murmur rain ring slash slam pop pickup dial engine screech crash bass brush'.split(' ');

function field(path, label, kind, help) {
  const v = at(path), json = v !== null && typeof v === 'object', wrap = h('label', { className: 'f' }, h('b', {}, label)); let i, busy = false;
  const show = x => x === undefined ? '' : json ? JSON.stringify(x, null, 1).replace(/\n\s{2,}/g, ' ').replace(/\n (?=[}\]])/g, ' ') : String(x);
  const commit = () => {
    if (busy) return; const x = i.value.trim(); let n;
    const ok = on.change(() => {
      if (json) { try { n = JSON.parse(x); } catch (e) { throw new Error(`${label}: there is a typing mistake. ${e.message}`); } }
      else if (kind === NUM || kind === 'level') { if (x === '' || isNaN(x)) throw new Error(`${label} needs a number.`); n = +x; }
      else if (kind === TIME) n = x !== '' && !isNaN(x) ? +x : x;
      else if (typeof v === 'boolean') n = x === 'true'; else if (typeof v === 'number' && x !== '' && !isNaN(x)) n = +x;
      else n = x === '' && v === undefined ? undefined : x.replace(/\s*\n\s*/g, ' ');
      if (path.endsWith('.say') && x === '') n = undefined; put(path, n);
    }); if (!ok) { busy = true; i.value = show(at(path)); busy = false; }
  };
  if (kind === 'who' && S.raw.voice.cast) { i = h('select', { onchange: commit }, Object.keys(S.raw.voice.cast).map(n => h('option', { value: n }, n))); i.value = v; wrap.append(i); }
  else if (kind === 'level') { const out = h('output', {}, show(v)); i = h('input', { type: 'range', min: 0, max: Math.max(1.5, v), step: .05, oninput: () => out.value = i.value, onchange: () => { commit(); out.value = i.value; } }); i.value = v; wrap.append(h('div', { className: 'row' }, i, out)); hints.push(() => { if (at(path) !== undefined) out.value = at(path); }); }
  else if (kind === TIME) {
    i = h('input', { value: show(v), onchange: commit, spellcheck: false }); const s = h('small'), nudge = d => { const ok = on.change(() => put(path, shift(at(path), d))); if (ok) i.value = show(at(path)); };
    const btn = (t, title, f) => h('button', { type: 'button', title, 'aria-label': title, onclick: e => { e.preventDefault(); f(); } }, t);
    wrap.append(h('div', { className: 'row' }, i, btn('−', 'Earlier by 0.1 s', () => nudge(-.1)), btn('+', 'Later by 0.1 s', () => nudge(.1)), btn('Here', 'Use the playhead time', () => { const a = secs(at(path)); nudge(S.T - a); })), s);
    const hint = () => { const x = at(path); if (x !== undefined) s.textContent = explain(x, S.voice, S.pl.scene.duration); }; hint(); hints.push(hint);
  } else {
    const long = json || kind === 'long' || kind === 'lettering'; i = h(long ? 'textarea' : 'input', { onchange: commit, spellcheck: !json && (kind === 'long' || kind === 'lettering' || label === 'Words'), className: json ? 'code' : '' }); i.value = show(v); if (long && kind !== 'lettering') wrap.classList.add('wide');
    if (kind === 'sound') { i.setAttribute('list', 'sounds'); const s = h('small'), hint = () => { const x = at(path); if (x) s.textContent = x.startsWith('real:') ? 'A real recording' : 'Made by the studio'; }; hint(); hints.push(hint); wrap.append(i, s, h('datalist', { id: 'sounds' }, [...BUILT_IN, ...extraSounds.map(x => 'real:' + x)].map(x => h('option', { value: x }, soundName(x))))); }
    else wrap.append(i);
  }
  if (help) wrap.append(h('small', {}, help)); return wrap;
}
const secs = t => parseFloat(explain(t, S.voice, S.pl.scene.duration));

export function side(view) {
  const box = $('side'); hints = []; box.scrollTop = 0; if (view) return box.replaceChildren(...view); if (!S.raw) return box.replaceChildren(); if (!S.sel || !S.pl) return overview(box);
  const o = at(S.sel), [kind, ...rest] = S.sel.split('.'), n = +rest.at(-1), form = FORMS[kind], comic = S.raw.format === 'comic';
  const name = () => ({ shots: () => 'Shot: ' + o.id, voice: () => `Spoken line ${n + 1}`, sfx: () => 'Sound: ' + soundName(o.s), flashes: () => comic ? 'White flash' : 'Lightning', labels: () => 'On-screen title', music: () => 'Music: ' + tuneName(o) }[kind]());
  const title = h('h2', {}, name()); hints.push(() => { const x = at(S.sel || ''); if (x === o) title.textContent = name(); });
  const head = h('div', { className: 'head' }, title);
  if (kind === 'sfx' || kind === 'flashes') head.append(h('button', { onclick: () => on.duplicate() }, 'Duplicate'), h('button', { onclick: () => on.remove() }, 'Remove'));
  head.append(h('button', { onclick: () => on.select(null, true) }, 'Done'));
  const note = { voice: 'New words are heard after you rebuild the sound. Everything tied to this line moves with it.', sfx: 'Drag it on the timeline, or set its time below. “Here” uses the red playhead.', flashes: 'Drag it on the timeline, or set its time below. “Here” uses the red playhead.' }[kind];
  const keys = Object.keys(o), simple = Object.keys(form).filter(k => (k in o && (o[k] === null || typeof o[k] !== 'object')) || (kind === 'voice' && k === 'say')), other = keys.filter(k => !simple.includes(k));
  const out = [head, note && h('p', { className: 'note' }, note), h('div', { className: 'fields' }, simple.map(k => field(`${S.sel}.${k}`, ...form[k])))];
  if (kind === 'shots') { // the lettering on a comic page, without digging through the details
    const text = [...(o.bubbles || []).map((b, i) => [`bubbles.${i}.text`, { caption: 'Caption box', phone: 'Phone bubble', shout: 'Shout' }[b.style] || 'Speech bubble']), ...(o.words || []).map((w, i) => [`words.${i}.text`, 'Sound lettering'])];
    if (text.length) out.push(h('h3', { className: 'sub' }, 'Lettering on this page'), h('div', { className: 'fields' }, text.map(([p, l]) => field(`${S.sel}.${p}`, l, 'lettering'))));
  }
  if (other.length) out.push(h('details', { open: expert, ontoggle: e => expert = e.target.open }, h('summary', {}, 'Fine details'), h('p', { className: 'note' }, 'The raw settings, for exact work. A mistake here is refused, and Undo brings anything back. Times can be seconds, or tied to speech: v2+0.4 is 0.4 s after a line starts, v2e is its end. Lines count from 0.'), h('div', { className: 'fields' }, other.map(k => field(`${S.sel}.${k}`, k)))));
  box.replaceChildren(...out.filter(Boolean));
}

function overview(box) {
  const r = S.raw, sc = S.pl?.scene, many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, credits = new Map();
  for (const [k, a] of Object.entries(r.art || {})) { const id = `${a.licence || ''}\n${a.source || ''}`; credits.set(id, [...(credits.get(id) || []), k]); }
  const facts = [r.format === 'comic' ? 'Video comic' : 'Painting story', sc && round(sc.duration, 10) + ' s', many(r.shots.length, 'shot'), many((r.sfx || []).length, 'sound'), `${r.width} × ${r.height}`].filter(Boolean).join(' · ');
  const lines = r.voice.lines.map((l, i) => h('li', {}, h('button', { onclick: () => { if (!S.pl) return; on.select('voice.lines.' + i, true); on.seek((S.voice[i]?.start ?? 0) + .01); } }, h('time', {}, S.voice?.[i] ? clock(S.voice[i].start) : ''), h('span', {}, l.who && h('em', {}, l.who + ': '), plain(l.text)))));
  box.replaceChildren(h('div', { className: 'head' }, h('h2', {}, 'This episode')), field('title', 'Title', TEXT), h('p', { className: 'facts' }, facts), h('div', { className: 'over' },
    h('div', {}, h('h3', { className: 'sub' }, 'Script'), lines.length ? h('ol', { className: 'script' }, lines) : h('p', { className: 'note' }, 'Nobody speaks in this one.')),
    h('div', {}, h('h3', { className: 'sub' }, 'Picture credits'), h('ul', { className: 'credits' }, [...credits].map(([id, ks]) => { const [l, s] = id.split('\n'); return h('li', {}, l || 'No licence written down', h('small', {}, `${many(ks.length, 'picture')}${s ? ', from ' + s : ', no source written down'}`)); })))));
}
export function checkView(log, title) {
  const rows = log.trim().split('\n').map(l => /^(ok|FAIL)\s+(.*)$/.exec(l.trim())).filter(Boolean), bad = rows.filter(r => r[1] === 'FAIL').sort(), good = rows.filter(r => r[1] === 'ok');
  return [h('div', { className: 'head' }, h('h2', {}, bad.length ? `${bad.length} thing${bad.length > 1 ? 's' : ''} to fix` : 'All checks passed'), h('button', { onclick: () => on.select(null, true) }, 'Done')), h('p', { className: 'note' }, `Checked the exported video of ${title}.`), h('ul', { className: 'checks' }, [...bad, ...good].map(r => h('li', { className: r[1] === 'FAIL' ? 'bad' : '' }, r[2].charAt(0).toUpperCase() + r[2].slice(1))))];
}
