// Small helpers, and everything that turns the scene's shorthand into plain words.
import { resolve } from '../timing.js';
export const $ = i => document.getElementById(i);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (v === undefined) continue; if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list') e[k] = v; else if (v !== false) e.setAttribute(k, v); }
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false)); return e;
}
export const get = f => fetch(f, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('Could not find ' + f); return r.json(); });
export const round = (x, n = 100) => Math.round(x * n) / n;
export const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
export const cut = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
export const plain = s => String(s).replaceAll('|', '');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

const SOUNDS = { cloth: 'Cloth', heart: 'Heartbeat', sfx: 'Sound', bass: 'Bass note', ring: 'Phone ring', dial: 'Dial tone', brush: 'Brush stroke', slice: 'Slice', step: 'Footstep', step1: 'Footstep', steps: 'Footsteps', tack: 'Tack', liftup: 'Lift up', liftdown: 'Lift down', liftstop: 'Lift stop', knobturn: 'Knob turn', schoolbell: 'School bell', musicbox: 'Music box' };
export const soundName = s => { const n = s.replace(/^real:/, ''); return SOUNDS[n] || cap(n.replace(/(\d+)$/, ' $1')); };
const INST = { box: 'Music box', pizz: 'Plucked strings', keys: 'Keys' };
export const tuneName = m => m.inst ? INST[m.inst] || cap(m.inst) : 'Low drone';

// Move a time without losing its link to the spoken line.
export function shift(t, d) {
  if (typeof t === 'number') return Math.max(0, round(t + d));
  const m = /^(v\d+e?|end)([+-][\d.]+)?$/.exec(t.trim()), o = round((+m[2] || 0) + d); return m[1] + (o ? (o > 0 ? '+' : '') + o : '');
}
// "v1e+2.35" -> 12.30 s: 2.35 s after "I need less." ends
export function explain(t, voice, D) {
  let s; try { s = resolve(t, voice, D); } catch { return 'Not a time'; }
  if (typeof t === 'number') return `${s.toFixed(2)} s from the start`;
  const m = /^(?:v(\d+)(e?)|end)([+-]\d*\.?\d+)?$/.exec(t.trim()), o = +m[3] || 0, gap = o ? `${Math.abs(o)} s ${o > 0 ? 'after' : 'before'} ` : 'when ';
  if (m[1] === undefined) return `${s.toFixed(2)} s: ${o ? gap : 'at '}the end of the video`;
  return `${s.toFixed(2)} s: ${gap}“${cut(plain(voice[+m[1]].text), 26)}” ${m[2] ? 'ends' : 'starts'}`;
}
export const day = ms => new Date(ms).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// A question with buttons. Gives back the chosen value, or null if closed.
export function ask(title, text, choices) {
  const d = $('ask'); d.replaceChildren(h('h2', {}, title), h('p', {}, text), h('div', { className: 'acts' }, choices.map(([label, value, main]) => h('button', { className: main ? 'main' : '', onclick: () => d.close(value) }, label))));
  d.returnValue = ''; d.showModal(); d.querySelector('.main')?.focus(); return new Promise(ok => d.onclose = () => ok(d.returnValue || null));
}
