// Builds the narration, sound effects, music and final mix for an episode.
//   node engine/audio.mjs pilot
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { resolveScene } from '../web/timing.js';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), SR = 48000, TAU = Math.PI * 2;
const run = (c, a, o = {}) => { const r = spawnSync(c, a, { maxBuffer: 1 << 28, ...o }); if (r.error || r.status) throw new Error(c + ' failed: ' + (r.error || r.stderr)); return r; };

function speak(scene, dir) {
  const { model, speed = 1, lines, cast = {} } = scene.voice, todo = [], kok = [], who = l => ({ engine: 'piper', voice: model, speed, ...cast[l.who] });
  fs.mkdirSync(path.join(dir, 'voice'), { recursive: true });
  const files = lines.map(l => {
    const say = (l.say || l.text).replace(/\s*\|\s*/g, ' ');
    const w = who(l), f = path.join(dir, 'voice', createHash('sha1').update((w.engine === 'kokoro' ? 'k|' : '') + `${w.voice}|${l.speed || w.speed}|${say}`).digest('hex').slice(0, 12) + '.wav');
    if (!fs.existsSync(f)) w.engine === 'kokoro' ? kok.push({ text: say, voice: w.voice, speed: l.speed || w.speed, out: f }) : todo.push({ text: say, output_file: f });
    return f;
  });
  if (todo.length) run(path.join(ROOT, 'vendor/piper/piper.exe'), ['-m', path.join(ROOT, 'vendor/voices', model + '.onnx'), '--json-input', '--length_scale', String(speed), '--noise_scale', '0.5'], { input: todo.map(x => JSON.stringify(x)).join('\n') + '\n' });
  if (kok.length) run(process.execPath, [path.join(ROOT, 'engine/kokoro.mjs')], { input: kok.map(x => JSON.stringify(x)).join('\n') + '\n' });
  const FX = { tiny: 'highpass=f=90,asetrate=48000*1.34,aresample=48000,atempo=0.84,equalizer=f=3500:t=q:w=1:g=2,acompressor=threshold=-20dB:ratio=3:attack=6:release=120:makeup=2', deep: 'asetrate=48000*0.8,aresample=48000,atempo=1.1,equalizer=f=110:t=q:w=1:g=5,acompressor=threshold=-22dB:ratio=3:attack=8:release=140:makeup=2', robot: 'highpass=f=150,aecho=0.8:0.7:9:0.5,equalizer=f=1200:t=q:w=1:g=4,acompressor=threshold=-20dB:ratio=3:attack=5:release=100:makeup=1.6', phone: 'highpass=f=380,highpass=f=380,lowpass=f=3100,lowpass=f=3100,equalizer=f=1700:t=q:w=1:g=6,acompressor=threshold=-26dB:ratio=6:attack=3:release=80:makeup=4,acrusher=bits=9:mix=0.25', close: 'highpass=f=60,equalizer=f=130:t=q:w=1:g=3,equalizer=f=4500:t=q:w=1:g=1.5,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=140:makeup=1.5' };
  let t = 0;
  return lines.map((l, i) => {
    const raw = run('ffmpeg', ['-v', 'error', '-i', files[i], '-af', 'aresample=48000,' + (FX[who(l).fx] || 'highpass=f=70,equalizer=f=140:t=q:w=1:g=2.5,equalizer=f=3200:t=q:w=1.2:g=2,acompressor=threshold=-20dB:ratio=3:attack=6:release=120:makeup=2'), '-ar', SR, '-ac', '1', '-f', 'f32le', '-']).stdout;
    let a = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), s = 0, e = a.length - 1;
    while (s < e && Math.abs(a[s]) < .012) s++; while (e > s && Math.abs(a[e]) < .012) e--;
    // The voice engine sometimes adds stray noise after a short line: drop anything after a long gap inside one phrase.
    if (who(l).engine === 'piper' && !/[.,;:!?].*\w/.test(l.text)) for (let j = s, q = 0; j < e; j++) { q = Math.abs(a[j]) < .012 ? q + 1 : 0; if (q > .6 * SR) { e = j - q; break; } }
    a = a.slice(Math.max(0, s - 960), Math.min(a.length, e + 2400));
    let pk = 0; for (const x of a) pk = Math.max(pk, Math.abs(x)); for (let j = 0; j < a.length; j++) a[j] *= .7 / pk;
    const start = l.at !== undefined ? Math.max(l.at, t + .06) : t + (l.gap || 0); t = start + a.length / SR; if (l.to && t > l.to + .05) console.log(`LONG by ${(t - l.to).toFixed(2)}s: ${l.who} ${l.at}-${l.to} ${l.text}`);
    return { text: l.text, ...(l.who && { who: l.who }), start, end: t, pcm: a };
  });
}

// ---- synthesis helpers ----
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31) - 1;
const buf = s => new Float32Array(Math.ceil(s * SR));
const gen = (s, f) => { const b = buf(s); for (let i = 0; i < b.length; i++) b[i] = f(i / SR, i); return b; };
// State-variable filter; the cutoff can move over time.
function svf(b, type, fc, q = .8) {
  let l = 0, d = 0; const o = new Float32Array(b.length), f = typeof fc === 'function' ? fc : () => fc;
  for (let i = 0, g = 0, k = 1 / q, a1, a2, a3; i < b.length; i++) {
    if (i % 32 === 0) { g = Math.tan(Math.PI * Math.min(f(i / SR), 20000) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
    const v3 = b[i] - l, v1 = a1 * d + a2 * v3, v2 = l + a2 * d + a3 * v3; d = 2 * v1 - d; l = 2 * v2 - l;
    o[i] = type === 'lp' ? v2 : type === 'bp' ? v1 * k : b[i] - k * v1 - v2;
  } return o;
}
const noise = s => gen(s, rnd), env = (b, f) => { for (let i = 0; i < b.length; i++) b[i] *= f(i / SR); return b; };
const mix = (...x) => { const o = new Float32Array(Math.max(...x.map(b => b.length))); for (const b of x) for (let i = 0; i < b.length; i++) o[i] += b[i]; return o; };
const wob = (t, r, p = 0) => .5 + .25 * Math.sin(TAU * r * t + p) + .25 * Math.sin(TAU * r * 2.37 * t + p * 1.7);
const ad = (t, a, d) => t < a ? t / a : Math.exp(-(t - a) / d);
const S = {
  storm: d => { const w = env(svf(noise(d), 'bp', t => 260 + 520 * wob(t, .23), 1.6), t => 1.5 * (.3 + .7 * wob(t, .19, 1))), h = env(svf(noise(d), 'bp', t => 900 + 700 * wob(t, .31, 2), 7), t => .5 * wob(t, .27, 3) ** 2), r = env(svf(noise(d), 'hp', 3800), t => .1 + .05 * wob(t, .5)), l = env(svf(noise(d), 'lp', 110), t => 2.2 * wob(t, .15)); return mix(w, h, r, l); },
  thunder: () => { const d = 4.5, c = env(svf(noise(d), 'hp', 900), t => .9 * Math.exp(-t / .05) + .5 * (t > .11 ? Math.exp(-(t - .11) / .07) : 0)), b = env(svf(noise(d), 'lp', t => 90 + 700 * Math.exp(-t / .35)), t => 4 * ad(t, .02, 1.1) * (.55 + .45 * wob(t, 2.6))); return mix(c, b); },
  wave: () => env(svf(noise(3), 'lp', t => 300 + 5200 * Math.exp(-(((t - .9) / .5) ** 2)), .7), t => .9 * Math.exp(-(((t - 1) / (t < 1 ? .4 : .75)) ** 2))),
  creak: () => { let p = 0; const x = gen(1.3, t => { p += (34 + 26 * Math.sin(t * 3.1) + 5 * rnd()) / SR; if (p > 1) { p -= 1; return 1; } return 0; }); return env(mix(svf(x, 'bp', 420, 14), svf(x, 'bp', 960, 16), svf(x, 'bp', 1730, 12)), t => 9 * Math.sin(Math.PI * t / 1.3) ** 1.5); },
  whoosh: () => env(svf(noise(.75), 'bp', t => 250 + 3800 * (t / .6) ** 3, 1.4), t => t < .58 ? 1.3 * (t / .58) ** 2.5 : 1.3 * Math.exp(-(t - .58) / .03)),
  boom: () => { let p = 0; const s = gen(2.6, t => { p += (34 + 60 * Math.exp(-t / .07)) / SR; return Math.tanh(1.8 * Math.sin(TAU * p)) * ad(t, .003, .6); }); return mix(s, env(svf(noise(.4), 'lp', 900), t => .8 * Math.exp(-t / .05))); },
  heart: () => { const h = t => t < 0 ? 0 : Math.sin(TAU * (48 * t + 1.1 * (1 - Math.exp(-t / .03)))) * ad(t, .006, .075); return gen(.6, t => 1.2 * h(t) + .8 * h(t - .2)); },
  room: d => mix(env(svf(noise(d), 'lp', 180), () => .35), gen(d, t => .025 * Math.sin(TAU * 60 * t) + .012 * Math.sin(TAU * 120 * t))),
  click: () => env(mix(svf(noise(.06), 'bp', 2600, 3), gen(.06, t => .3 * Math.sin(TAU * 1500 * t))), t => Math.exp(-t / .006) + .6 * (t > .025 ? Math.exp(-(t - .025) / .005) : 0)),
  step: () => mix(gen(.3, t => .9 * Math.sin(TAU * 82 * t) * ad(t, .004, .04)), env(svf(noise(.3), 'bp', 1100, 1), t => .35 * ad(t, .002, .02))),
  slice: () => { let g = 0; return env(mix(svf(noise(.45), 'bp', t => 2600 + 5200 * t, 2.2), svf(gen(.45, () => { g = rnd() > .985 ? 1 : g * .93; return g * rnd() * 2.2; }), 'hp', 1800)), t => 1.1 * Math.min(1, t / .05) * Math.min(1, (.45 - t) / .06)); },
  cloth: () => env(svf(noise(1.0), 'bp', t => 500 + 900 * wob(t, 3.1), .9), t => .8 * Math.sin(Math.PI * t) * (.35 + .65 * wob(t, 6.3) ** 2)),
  rain: d => mix(env(svf(noise(d), 'hp', 2600), t => .30 + .05 * wob(t, .4)), env(svf(gen(d, () => rnd() > .9985 ? rnd() * 6 : 0), 'bp', 2200, 2), () => 1.1), env(svf(noise(d), 'lp', 300), () => .3)),
  ring: () => gen(1.25, t => { const g = (t < .5 || (t > .62 && t < 1.12)) ? 1 : 0, a = Math.abs(Math.sin(TAU * 11 * t)); return .5 * (g ? .5 + .5 * a : .25 * Math.exp(-(t - (t > 1.1 ? 1.12 : .5)) / .05)) * (Math.sin(TAU * 1180 * t) + .7 * Math.sin(TAU * 1490 * t) + .35 * Math.sin(TAU * 2960 * t) + .2 * Math.sin(TAU * 4430 * t)); }),
  slash: () => env(mix(svf(noise(.4), 'bp', t => 7500 * Math.exp(-t / .16) + 700, 2.2), gen(.4, t => .25 * Math.sin(TAU * (2600 * t - 2200 * t * t)))), t => 1.7 * Math.min(1, t / .015) * Math.exp(-t / .08)),
  slam: () => mix(gen(.4, t => 1.3 * Math.sin(TAU * (85 * t + 1.4 * (1 - Math.exp(-t / .018)))) * ad(t, .002, .06)), env(svf(noise(.4), 'bp', 1500, .8), t => 1.1 * Math.exp(-t / .018))),
  pop: () => gen(.14, t => .9 * Math.sin(TAU * (420 * t + 1800 * t * t)) * Math.sin(Math.PI * t / .14) ** .7 * Math.exp(-t / .05)),
  pickup: () => { const b = buf(.7); add(b, S.click(), 0, 1.6); add(b, S.click(), .13, 1); add(b, env(svf(noise(.4), 'bp', 1200, 2), t => .3 * Math.exp(-t / .06)), .02, 1); return b; },
  dial: d => env(svf(gen(d, t => .22 * (Math.sin(TAU * 350 * t) + Math.sin(TAU * 440 * t))), 'bp', 900, .7), () => 1),
  engine: d => { let p = 0; return svf(gen(d, t => { const k = t / d; p += (38 + 75 * k * k) / SR; const q = p % 1; return (.15 + 1.5 * k * k) * ((q < .3 ? 1 - q / .3 : 0) - .15 + .25 * rnd() * (q < .3)); }), 'lp', t => 300 + 1900 * (t / d) ** 2, 1.1); },
  screech: () => { let p = 0; return env(mix(gen(1.1, t => { p += (1150 - 260 * t + 60 * Math.sin(t * 61) + 40 * rnd()) / SR; return .55 * Math.tanh(3 * Math.sin(TAU * p)) + .35 * Math.sin(TAU * p * 1.52); }), svf(noise(1.1), 'bp', 2100, 2)), t => .9 * Math.min(1, t / .05) * Math.min(1, (1.1 - t) / .05)); },
  crash: () => { const b = mix(env(svf(noise(3), 'lp', t => 300 + 7000 * Math.exp(-t / .2)), t => 2.6 * ad(t, .002, .28)), S.boom()); for (let i = 0; i < 34; i++) { const f = 1800 + 4600 * Math.abs(rnd()), s = .03 + 1.5 * Math.abs(rnd()) ** 1.6; add(b, gen(.35, t => .5 * (Math.sin(TAU * f * t) + .6 * Math.sin(TAU * f * 1.73 * t)) * Math.exp(-t / .05)), s, 1 / (1 + s)); } return b; },
  bass: (_, f = 55) => { let p = 0; return env(svf(gen(.9, () => { p += f / SR; return (p % 1) * 2 - 1; }), 'lp', t => 120 + 900 * Math.exp(-t / .07), 1.6), t => 1.1 * ad(t, .004, .22)); },
  brush: () => env(svf(noise(.16), 'hp', 5200), t => .4 * Math.exp(-t / .03)),
  sea: d => mix(env(svf(noise(d), 'bp', t => 300 + 420 * wob(t, .13), .9), t => .3 + 1.1 * wob(t, .17, 1)), env(svf(noise(d), 'lp', 120), t => 1.6 * wob(t, .11))),
  clock: d => { const b = buf(d); for (let t = .1, i = 0; t < d - .1; t += .5, i++) { const f = i % 2 ? 1750 : 2300; add(b, env(mix(gen(.09, x => .8 * Math.sin(TAU * f * x) + .5 * Math.sin(TAU * f * 1.63 * x)), svf(noise(.09), 'bp', 3400, 2)), x => 1.5 * Math.exp(-x / .009)), t, 1); add(b, gen(.12, x => .5 * Math.sin(TAU * 210 * x) * Math.exp(-x / .02)), t, 1); } return b; },
  lute: (_, f = 220) => { const n = Math.round(SR / f), d = Float32Array.from({ length: n }, rnd); let j = 0, p = 0; return env(svf(gen(2.6, () => { const k = (j + 1) % n, y = d[j]; d[j] = .4985 * (d[j] + d[k]); j = k; p += .5 * (y - p); return p; }), 'hp', 90), t => 1.6 * Math.min(1, t / .002)); },
  snap: () => { let p = 0; return mix(env(svf(noise(.5), 'hp', 1500), t => 1.4 * Math.exp(-t / .008)), gen(.9, t => { p += (190 + 900 * Math.exp(-t / .04) + 25 * Math.sin(t * 70)) / SR; return .8 * ((p % 1) * 2 - 1) * Math.exp(-t / .13); })); },
  match: () => env(svf(noise(1.5), 'bp', t => t < .16 ? 4200 : 900 + 2600 * Math.exp(-(t - .16) / .25), .8), t => t < .16 ? .9 * (.4 + .6 * Math.abs(Math.sin(t * 90))) : 1.5 * Math.exp(-(t - .16) / .22) + .12 * Math.exp(-(t - .16) / .8)),
  breath: () => env(mix(svf(noise(2.2), 'bp', 620, 2.5), svf(noise(2.2), 'bp', 1500, 3)), t => t < .95 ? .55 * Math.sin(Math.PI * t / .95) ** 2 : t > 1.1 ? .8 * Math.sin(Math.PI * Math.min(1, (t - 1.1) / 1.1)) ** 1.5 : 0),
  door: () => mix(env(svf(gen(1.5, (() => { let p = 0; return t => { p += (55 + 45 * t + 6 * rnd()) / SR; if (p > 1) { p -= 1; return 1; } return 0; }; })()), 'bp', 700, 9), t => t < 1.2 ? 7 * Math.sin(Math.PI * t / 1.2) : 0), (() => { const b = buf(2.4); add(b, S.thud(), 1.25, 1.5); add(b, S.click(), 1.3, .8); return b; })()),
  murmur: d => { let o = buf(d); for (let v = 0; v < 6; v++) { const f0 = 95 + 22 * v, k = rnd() * 9; let p = 0; const x = gen(d, t => { p += f0 * (1 + .06 * Math.sin(t * 2.3 + k) + .03 * Math.sin(t * 7.1 + k)) / SR; p -= p | 0; return (p < .12 ? 1 - p / .12 : 0) - .06 + .02 * rnd(); }); const y = mix(svf(x, 'bp', t => 520 + 230 * Math.sin(t * 5.3 + k * 2), 6), svf(x, 'bp', t => 1250 + 420 * Math.sin(t * 4.1 + k * 3), 8)); o = mix(o, env(y, t => 1.3 * Math.max(0, Math.sin(t * (6.5 + v * .4) + k)) * wob(t, .6, k))); } return o; },
  thud: () => mix(gen(.7, t => 1.2 * Math.sin(TAU * (62 * t + .8 * (1 - Math.exp(-t / .02)))) * ad(t, .003, .11)), env(svf(noise(.7), 'lp', 1400), t => .7 * ad(t, .002, .05))),
};
const HELP = [add, svf, gen, noise, env, mix, wob, ad].join(''), CACHE = path.join(ROOT, 'cache');
function cached(id, recipe, make) {
  const f = path.join(CACHE, id + '-' + createHash('sha1').update(HELP + recipe).digest('hex').slice(0, 12) + '.f32');
  if (fs.existsSync(f)) { const b = fs.readFileSync(f); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
  seed = parseInt(createHash('sha1').update(id + recipe).digest('hex').slice(0, 7), 16);
  const b = make(); fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, Buffer.from(b.buffer)); return b;
}
const sound = (n, d, variant, p) => { d = Math.round(d * 100) / 100; return cached(n + (d || variant) + (p ? '-' + p : ''), S[n].toString() + d + '|' + variant + (p ? '|' + p : ''), () => S[n](d, p)); };
// ---- instruments, for written melodies: { inst, bpm, notes: "A2 . C3:2 E3+G3 ...", at, to, gain }. A step is half a beat. ----
const pitch = n => { const m = /^([A-G])([#b]?)(\d)$/.exec(n); if (!m) throw new Error('Bad note: ' + n); return 440 * 2 ** (({ C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (m[3] - 4) * 12) / 12); };
const pluck = (f, d, bright, damp) => { const n = Math.max(2, Math.round(SR / f)), q = Float32Array.from({ length: n }, rnd); let j = 0, y = 0; for (let i = 0; i < n; i++) { y += bright * (q[i] - y); q[i] = y / Math.sqrt(bright); } return gen(d, () => { const h = (j + 1) % n, o = q[j]; q[j] = damp * .5 * (q[j] + q[h]); j = h; return o; }); };
const I = {
  bass: (f, d) => env(mix(pluck(f, d + .5, .18, .996), gen(d + .5, t => .5 * Math.sin(TAU * f * t) * Math.exp(-t / .35))), t => 1.5 * Math.min(1, t / .004) * (t > d ? Math.exp(-(t - d) / .06) : 1)),
  koto: (f, d) => env(pluck(f, d + 1.4, .75, .9985), t => 1.3 * Math.min(1, t / .002)),
  guitar: (f, d) => env(pluck(f, d + .9, .4, .997), t => 1.3 * Math.min(1, t / .003)),
  pizz: (f, d) => env(pluck(f, .5, .3, .985), t => 1.5 * Math.exp(-t / .16)),
  box: (f, d) => gen(d + 1.6, t => .5 * Math.min(1, t / .002) * (Math.sin(TAU * f * t) * Math.exp(-t / .7) + .35 * Math.sin(TAU * f * 3.01 * t) * Math.exp(-t / .22) + .15 * Math.sin(TAU * f * 6.2 * t) * Math.exp(-t / .07))),
  marimba: f => gen(.7, t => .8 * Math.min(1, t / .002) * (Math.sin(TAU * f * t) * Math.exp(-t / .17) + .3 * Math.sin(TAU * f * 3.93 * t) * Math.exp(-t / .04))),
  keys: (f, d) => gen(d + .8, t => .5 * Math.min(1, t / .004) * Math.sin(TAU * f * t + 1.6 * Math.exp(-t / .3) * Math.sin(TAU * f * t * 1.0) + .5 * Math.exp(-t / .05) * Math.sin(TAU * f * 14 * t)) * Math.exp(-t / .8) * (t > d ? Math.exp(-(t - d) / .15) : 1)),
  strings: (f, d) => { let a = 0, b = 0, q = 0; return svf(gen(d + .7, t => { const v = 1 + .004 * Math.sin(TAU * 5.2 * t); a += f * v / SR; b += f * 1.004 * v / SR; q += f * .996 * v / SR; return .2 * ((a % 1) + (b % 1) + (q % 1) - 1.5) * Math.min(1, t / .28) * (t > d ? Math.exp(-(t - d) / .22) : 1); }), 'lp', Math.min(5200, f * 5), .7); },
  flute: (f, d) => mix(gen(d + .2, t => .42 * Math.sin(TAU * f * t + .25 * Math.sin(TAU * 5 * t)) * Math.min(1, t / .07) * (t > d ? Math.exp(-(t - d) / .05) : 1) * (1 + .1 * Math.sin(TAU * 5 * t))), env(svf(noise(d + .2), 'bp', f * 2, 5), t => .1 * Math.min(1, t / .05) * (t > d ? 0 : 1))),
  organ: (f, d) => gen(d + .15, t => .2 * (Math.sin(TAU * f * t) + .6 * Math.sin(TAU * 2 * f * t) + .4 * Math.sin(TAU * 3 * f * t) + .25 * Math.sin(TAU * 4 * f * t)) * Math.min(1, t / .02) * (t > d ? Math.max(0, 1 - (t - d) / .15) : 1)),
  brass: (f, d) => { let a = 0; return svf(gen(d + .15, t => { a += f / SR; return .5 * ((a % 1) * 2 - 1) * Math.min(1, t / .03) * (t > d ? Math.max(0, 1 - (t - d) / .15) : 1); }), 'lp', t => f * (1.5 + 5 * Math.min(1, t / .06) * Math.exp(-t / 1.2)), 1); },
};
const DR = { X: () => gen(.3, t => 1.1 * Math.sin(TAU * (52 * t + 1.6 * (1 - Math.exp(-t / .025)))) * Math.exp(-t / .08)), S: () => env(mix(svf(noise(.22), 'bp', 1900, .7), gen(.22, t => .5 * Math.sin(TAU * 190 * t))), t => .8 * Math.exp(-t / .055)), H: () => env(svf(noise(.07), 'hp', 7000), t => .45 * Math.exp(-t / .016)), B: () => env(svf(noise(.22), 'bp', 4200, .7), t => .4 * Math.sin(Math.PI * Math.min(1, t / .2))), W: () => env(gen(.09, t => Math.sin(TAU * 1050 * t) + .5 * Math.sin(TAU * 1680 * t)), t => .6 * Math.exp(-t / .014)), T: () => env(mix(gen(1, t => 1.2 * Math.sin(TAU * (78 * t + 1.1 * (1 - Math.exp(-t / .03))))), svf(noise(1), 'lp', 700)), t => Math.min(1, t / .002) * Math.exp(-t / .2)) };
function tune(m) { const d = m.to - m.at, st = 30 / m.bpm, b = buf(d + 1.2), memo = {}, seq = m.notes.trim().split(/\s+/); let x = 0; for (let i = 0; x * st < d - .02; i = (i + 1) % seq.length) { const [q, len] = seq[i].split(':'), n = +len || 1; if (q !== '.' && !(m.once && x >= seq.reduce((a, z) => a + (+z.split(':')[1] || 1), 0))) for (const o of q.split('+')) { const key = o + n, w = memo[key] ||= m.inst === 'drums' ? DR[o]() : I[m.inst](pitch(o), n * st); add(b, w, x * st + (m.swing && x % 2 ? st * m.swing : 0), (.85 + .15 * Math.abs(rnd())) / Math.sqrt(q.split('+').length)); } x += n; } return env(b, t => t > d ? Math.max(0, 1 - (t - d) / 1.2) : t > d - .1 ? 1 : 1); }
const tuneCached = m => { const d = Math.round((m.to - m.at) * 100) / 100, { at, to, gain, wet, ...q } = m; return cached('tune-' + m.inst, tune.toString() + pluck.toString() + (I[m.inst] || JSON.stringify(Object.values(DR).map(String))).toString() + JSON.stringify(q) + d, () => tune({ ...m, at: 0, to: d })); };
// ---- real recordings (see sounds/index.json): { s: "real:thunder1", at, gain } ----
const REAL = path.join(ROOT, 'sounds'), realList = fs.existsSync(path.join(REAL, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(REAL, 'index.json'), 'utf8')) : {};
function real(name, d) { const q = realList[name]; if (!q) throw new Error('Unknown real sound: ' + name); const b = fs.readFileSync(path.join(REAL, q.file)); let a = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); if (d) { const o = buf(d), f = Math.min(SR >> 1, a.length >> 2), L = a.length - f; for (let i = 0; i < o.length; i++) { const j = i % L; o[i] = i >= L && j < f ? a[j] * Math.sqrt(j / f) + a[L + j] * Math.sqrt(1 - j / f) : a[j]; } a = o; } return a.slice(); }
const WET = { thunder: .35, boom: .3, slice: .3, cloth: .25, thud: .45, step: .5, click: .4, heart: .1, creak: .2, wave: .15, whoosh: .15, storm: 0, room: 0, rain: 0, ring: .35, slash: .2, slam: .25, pop: .1, pickup: .2, dial: .05, engine: .15, screech: .35, crash: .5, bass: .12, brush: .1, sea: 0, clock: .5, lute: .5, snap: .5, match: .2, breath: .3, door: .6, murmur: .7 };
function part(p) {
    const d = p.to - p.at, notes = [[1, .5], [2, .34], [3, .2], [4, .12], [2 * 1.1892, .22 * p.tense], [4 * 1.0595, .11 * p.tense]];
    let b = buf(d + 1.5);
    for (const [r, a] of notes) if (a) for (const det of [-.17, .13]) { let ph = Math.abs(rnd()); const f = p.root * r + det; for (let i = 0; i < b.length; i++) { ph += f / SR; ph -= ph | 0; b[i] += a * (ph * 2 - 1) * (.7 + .3 * Math.sin(i / SR * (1.1 + r * .3))); } }
    b = svf(b, 'lp', t => 170 + 420 * p.tense * Math.min(1, t / d), .9);
    env(b, t => Math.min(1, t / .5) * (t > d ? Math.max(0, 1 - (t - d) / 1.5) : 1));
    if (p.pulse) for (let t = 0; t < d; t += .5) add(b, S.heart().map(x => x * .55), t, 1);
    return b;
}
const partCached = p => { const { at, to, ...r } = p, d = Math.round((to - at) * 100) / 100; return cached('music', part.toString() + JSON.stringify(r) + d, () => part({ ...r, at: 0, to: d })); };
function add(o, b, at, g) { const s = Math.round(at * SR); for (let i = 0; i < b.length && s + i < o.length; i++) if (s + i >= 0) o[s + i] += b[i] * g; }
function reverb(x, off) { // eight damped combs into two allpasses
  const o = new Float32Array(x.length);
  for (const n of [1687, 1931, 2053, 2251, 2399, 2617, 2797, 3001]) { const L = n + off, d = new Float32Array(L); let j = 0, lp = 0; for (let i = 0; i < x.length; i++) { const y = d[j]; lp += .32 * (y - lp); d[j] = x[i] + lp * .86; o[i] += y * .13; if (++j === L) j = 0; } }
  for (const n of [556, 341]) { const L = n + (off >> 1), d = new Float32Array(L); let j = 0; for (let i = 0; i < o.length; i++) { const y = d[j] - .5 * o[i]; d[j] = o[i] + .5 * y; o[i] = y; if (++j === L) j = 0; } }
  return o;
}

const LONG = new Set(['storm', 'room', 'sea', 'clock', 'murmur', 'rain', 'dial', 'engine']);
export async function buildAudio(name) {
  const ep = path.join(ROOT, 'episodes', name), dir = path.join(ep, 'build'); fs.mkdirSync(dir, { recursive: true });
  const raw = JSON.parse(fs.readFileSync(path.join(ep, 'scene.json'), 'utf8')), v = speak(raw, dir);
  const voice = v.map(({ pcm, ...r }) => r); if (process.argv.includes('--voice')) { fs.writeFileSync(path.join(dir, 'voice.json'), JSON.stringify(voice, null, 1)); return { duration: 0, voice }; } const sc = resolveScene(raw, voice), N = Math.ceil(sc.duration * SR);
  const vb = new Float32Array(N), fx = new Float32Array(N), bed = new Float32Array(N), wet = new Float32Array(N);
  for (const l of v) { add(vb, l.pcm, l.start, 1); add(wet, l.pcm, l.start, .07); }
  // Fill the cache on two threads, then mix from it.
  const jobs = [...(sc.music.parts || []).map(p => ({ p })), ...(sc.music.tunes || []).map(m => ({ m })), ...sc.sfx.filter(c => !c.s.startsWith('real:')).map((c, i) => ({ s: c.s, d: LONG.has(c.s) ? c.to - c.at : 0, k: LONG.has(c.s) ? 0 : i % 3, f: c.p }))];
  for (const j of jobs) if (j.s && !S[j.s]) throw new Error('Unknown sound: ' + j.s);
  const seen = new Set(), uniq = jobs.filter(j => { const k = JSON.stringify(j); return !seen.has(k) && seen.add(k); });
  await Promise.all([0, 1].map(n => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { jobs: uniq.filter((_, i) => i % 2 === n) } }); w.on('error', no).on('exit', c => c ? no(new Error('sound worker failed')) : ok()); })));
  for (const [i, c] of sc.sfx.entries()) {
    if (c.s.startsWith('real:')) { const n = c.s.slice(5), L = c.to !== undefined, b = real(n, L ? c.to - c.at : 0); if (L) env(b, t => Math.min(1, t / .2, Math.max(0, c.to - c.at - t) / .35)); add(L ? bed : fx, b, c.at, c.gain * (L ? .5 : .6)); add(wet, b, c.at, c.gain * (c.wet ?? (L ? 0 : .06))); continue; }
    const long = LONG.has(c.s), d = long ? c.to - c.at : 0, b = sound(c.s, d, long ? 0 : i % 3, c.p);
    if (long) env(b, t => Math.min(1, t / .15, Math.max(0, d - t) / .25));
    add(long ? bed : fx, b, c.at, c.gain * (long ? .3 : .55)); if (WET[c.s]) add(wet, b, c.at, c.gain * WET[c.s] * .5);
  }
  for (const m of sc.music.tunes || []) { const b = tuneCached(m); add(bed, b, m.at, (m.gain ?? .5) * .5); add(wet, b, m.at, (m.gain ?? .5) * (m.wet ?? .12)); }
  for (const p of sc.music.parts || []) { const b = partCached(p); add(bed, b, p.at, sc.music.gain * .55); add(wet, b, p.at, sc.music.gain * .2); }
  const out = new Float32Array(N * 2), rl = reverb(wet, 0), rr = reverb(wet, 37), D = 620; let e = 0;
  for (let i = 0; i < N; i++) { // voice pushes the bed down
    const a = Math.abs(vb[Math.min(N - 1, i + 2400)]); e += (a - e) * (a > e ? .004 : .00006);
    const duck = 1 / (1 + 5 * Math.min(e, .4)), dl = bed[i] * duck, dr = (bed[i] * .55 + (bed[i - D] || 0) * .45) * duck, f = fx[i] * (.6 + .4 * duck);
    out[2 * i] = Math.tanh(vb[i] + f + dl + rl[i]); out[2 * i + 1] = Math.tanh(vb[i] + f + dr + rr[i]);
  }
  run('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', SR, '-ac', '2', '-i', '-', '-af', `loudnorm=I=-14:TP=-1.5:LRA=11,aresample=${SR},afade=t=out:st=${Math.max(0, sc.duration - (raw.tail ?? .8)).toFixed(2)}:d=${raw.tail ?? .8}`, '-ar', SR, '-c:a', 'pcm_s16le', path.join(dir, 'mix.wav')], { input: Buffer.from(out.buffer) });
  fs.writeFileSync(path.join(dir, 'voice.json'), JSON.stringify(voice, null, 1));
  return { duration: sc.duration, voice };
}
if (!isMainThread && workerData?.jobs) for (const j of workerData.jobs) j.p ? partCached(j.p) : j.m ? tuneCached(j.m) : sound(j.s, j.d, j.k, j.f);
else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const t = Date.now(), r = await buildAudio(process.argv[2] || 'pilot'); console.log(`sound built: ${r.duration.toFixed(2)}s in ${((Date.now() - t) / 1000).toFixed(1)}s`); for (const l of r.voice) console.log(l.start.toFixed(2), l.end.toFixed(2), l.text); }
