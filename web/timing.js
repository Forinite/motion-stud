// Shared by the browser player and the Node tools.
// A time is a number of seconds, or an anchor to a spoken line:
//   "v2" = start of line 2 (from 0), "v2e" = its end, "v2+0.4", "v2e-0.1", "end".
export function resolve(t, voice, duration = 0) {
  if (typeof t === 'number') return t;
  const m = /^(?:v(\d+)(e?)|end)([+-]\d*\.?\d+)?$/.exec(String(t).trim());
  if (!m) throw new Error('Bad time: ' + t);
  const off = m[3] ? parseFloat(m[3]) : 0;
  if (m[1] === undefined) return duration + off;
  const l = voice[+m[1]];
  if (!l) throw new Error('No voice line for time: ' + t);
  return (m[2] ? l.end : l.start) + off;
}
const TIMES = new Set(['t', 'at', 'from', 'to']);
export function resolveScene(scene, voice) {
  const last = voice.length ? voice[voice.length - 1].end : 0;
  const duration = resolve(scene.duration, voice, last);
  const walk = o => Array.isArray(o) ? o.map(walk) : o && typeof o === 'object'
    ? Object.fromEntries(Object.entries(o).map(([k, v]) =>
        [k, TIMES.has(k) && (typeof v === 'number' || typeof v === 'string') ? resolve(v, voice, duration) : walk(v)])) : o;
  return { ...scene, duration, shots: walk(scene.shots), sfx: walk(scene.sfx || []), flashes: walk(scene.flashes || []), fades: walk(scene.fades || []), music: walk(scene.music || {}), labels: walk(scene.labels || []) };
}
const E = {
  linear: x => x, in: x => x * x * x, out: x => 1 - (1 - x) ** 3,
  inout: x => x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2,
  soft: x => x * x * (3 - 2 * x), snap: x => 1 - 2 ** (-10 * x), hold: () => 0,
};
export function key(keys, t) {
  if (t <= keys[0].t) return keys[0];
  for (let i = 1; i < keys.length; i++) if (t < keys[i].t) {
    const a = keys[i - 1], b = keys[i], k = (E[b.ease] || E.soft)((t - a.t) / (b.t - a.t)), o = {};
    for (const n in b) if (typeof b[n] === 'number') o[n] = (a[n] ?? b[n]) + (b[n] - (a[n] ?? b[n])) * k;
    return o;
  }
  return keys[keys.length - 1];
}
// Captions: "|" in a line marks where the caption breaks.
export function captions(voice) {
  const out = [];
  for (const l of voice) {
    const parts = l.text.split('|').map(s => s.trim()), n = parts.reduce((s, p) => s + p.length + 3, 0);
    let t = l.start;
    parts.forEach((p, i) => { const d = (l.end - l.start) * (p.length + 3) / n; out.push({ from: t, to: i === parts.length - 1 ? l.end + .25 : t + d, text: p }); t += d; });
  }
  return out;
}
