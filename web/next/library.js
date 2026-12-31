// The episode shelf: covers grouped into series, with search.
import { $, h, get } from './util.js';
let items = [], open = null; export let extraSounds = []; let current = '';
const INKS = ['#ffd54a', '#8fd3e6', '#f4b3cc', '#f2795f', '#a9d6a0', '#c9b6e4'];

export async function loadLibrary() {
  try { const l = await get('/api/library'); items = l.episodes; extraSounds = l.sounds; }
  catch { // the older studio server has no library: read the titles straight from the scenes
    if (!items.length) for (const ep of await get('/api/episodes')) { try { const s = await get(`/episodes/${ep}/scene.json`); items.push({ ep, title: s.title || ep, format: s.format || 'painting', basic: true }); } catch { items.push({ ep, title: ep, basic: true }); } }
  }
  return items;
}
export const info = ep => items.find(x => x.ep === ep);
// "The Giant Guarding the Bridge | One Flower Ep 2" -> title and series note
export const nice = t => { const [a, ...b] = t.split('|').map(s => s.trim()); return { name: a, tag: b.join(', ') }; };

function groups(list) {
  const fam = {}; for (const x of items) { const m = /^([a-z][a-z_-]*?)(\d+)$/i.exec(x.ep); if (m) (fam[m[1]] ??= []).push(x); }
  const out = [], taken = new Set();
  for (const [k, all] of Object.entries(fam)) if (all.length > 1) {
    const named = all.map(x => /^(.+?)\s+Ep\b/i.exec(nice(x.title).tag)?.[1]).find(Boolean); all.forEach(x => taken.add(x));
    out.push([(named || k.charAt(0).toUpperCase() + k.slice(1)) + ' series', list.filter(x => all.includes(x)).sort((a, b) => parseInt(a.ep.slice(k.length)) - parseInt(b.ep.slice(k.length)))]);
  }
  const rest = list.filter(x => !taken.has(x)).sort((a, b) => a.title.localeCompare(b.title));
  out.push(['Single comics', rest.filter(x => x.format === 'comic')], ['Painting stories', rest.filter(x => x.format !== 'comic')]); return out.filter(g => g[1].length);
}
const state = x => x.problem ? 'Has a problem' : x.basic ? '' : !x.voiceAt ? 'No voices yet' : !x.finalAt ? 'Not exported yet' : x.sceneAt > x.finalAt ? 'Changed since export' : 'Exported';

function card(x, i) {
  const n = nice(x.title), art = h('span', { className: 'art', style: `--c:${INKS[i % INKS.length]}` }, h('em', {}, n.name));
  if (x.finalAt) art.append(h('img', { alt: '', loading: 'lazy', src: `/api/cover?ep=${encodeURIComponent(x.ep)}&v=${Math.round(x.finalAt)}`, onerror: e => e.target.remove() }));
  return h('button', { className: 'cover' + (x.ep === current ? ' now' : ''), onclick: () => open(x.ep), 'data-ep': x.ep }, art, h('strong', {}, n.name), h('small', {}, [n.tag.match(/Ep\s*\d+/i)?.[0], x.seconds && Math.round(x.seconds) + ' s', state(x)].filter(Boolean).join(' · ')));
}
function fill(box, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = items.filter(x => words.every(w => (x.title + ' ' + x.ep).toLowerCase().includes(w)));
  box.replaceChildren(...groups(hit).flatMap(([name, list]) => [h('h3', {}, name), h('div', { className: 'covers' }, list.map(card))])); if (!hit.length) box.append(h('p', { className: 'sub' }, `No episode matches “${q}”.`));
}
export function showShelf(on, ep) {
  const s = $('shelf'); current = ep ?? current; $('shelfBtn').setAttribute('aria-expanded', on); s.hidden = !on; if (!on) return;
  const box = h('div'), find = h('input', { type: 'search', placeholder: 'Find an episode', 'aria-label': 'Find an episode', oninput: () => fill(box, find.value) });
  s.replaceChildren(h('div', { className: 'shelfbar' }, h('h2', {}, 'Episodes'), find, h('span', {}, `${items.length} episodes`), h('button', { onclick: () => showShelf(false) }, 'Close')), box); fill(box, ''); s.scrollTop = 0; find.focus();
}
export const onOpen = f => open = f;
