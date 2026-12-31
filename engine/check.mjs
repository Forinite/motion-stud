// node engine/check.mjs <episode> [--draft]   checks the finished video before anyone uploads it
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { ROOT } from './server.mjs'; import { resolveScene, captions } from '../web/timing.js';
const ep = process.argv[2] || 'pilot', draft = process.argv.includes('--draft'), dir = path.join(ROOT, 'episodes', ep), f = path.join(dir, draft ? 'draft.mp4' : 'final.mp4'), J = x => JSON.parse(fs.readFileSync(path.join(dir, x), 'utf8'));
const raw = J('scene.json'), voice = J('build/voice.json'), sc = resolveScene(raw, voice); let bad = 0; const say = (ok, m) => { if (!ok) bad++; console.log((ok ? 'ok    ' : 'FAIL  ') + m); };
const run = (c, a) => new Promise(r => { const p = spawn(c, a); let o = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d); p.on('close', () => r(o)); });
const [info, snd, pic] = await Promise.all([run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,duration', '-of', 'json', f]), run('ffmpeg', ['-hide_banner', '-i', f, '-vn', '-af', 'ebur128=peak=true,silencedetect=n=-50dB:d=1', '-f', 'null', '-']), run('ffmpeg', ['-hide_banner', '-i', f, '-an', '-vf', 'scale=180:-2,blackdetect=d=0.8:pix_th=0.06:pic_th=0.99,freezedetect=n=0.0003:d=1.5', '-f', 'null', '-'])]);
const st = JSON.parse(info).streams, v = st.find(s => s.codec_type === 'video'), a = st.find(s => s.codec_type === 'audio');
say(draft || (v.width === raw.width && v.height === raw.height), `size ${v.width}x${v.height}`);
say(Math.abs(v.duration - sc.duration) < .15 && Math.abs(v.duration - a.duration) < .15, `picture ${(+v.duration).toFixed(2)}s, sound ${(+a.duration).toFixed(2)}s, planned ${sc.duration.toFixed(2)}s`);
const I = +[...snd.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1)[1], P = +[...snd.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].at(-1)[1]; say(I > -16.5 && I < -12.5, `loudness ${I} LUFS`); say(P <= -.8, `peak ${P} dBFS`);
const tl = await run('ffmpeg', ['-hide_banner', '-sseof', '-0.12', '-i', f, '-vn', '-af', 'volumedetect', '-f', 'null', '-']), T = +(/mean_volume: (-?[\d.]+)/.exec(tl)?.[1] ?? -91); say(T < -30, `ending fades out (last moment ${T} dB)`);
const end = voice.at(-1)?.end ?? sc.duration - 2, hits = (o, re) => [...o.matchAll(re)].map(m => +m[1]);
say(!hits(pic, /black_start:([\d.]+)/g).some(t => t < end), 'no black gaps before the ending'); say(!hits(pic, /freeze_start: ([\d.]+)/g).some(t => t < end), 'picture never freezes'); say(!hits(snd, /silence_start: ([\d.]+)/g).some(t => t < end), 'no dead sound before the ending');
say(sc.shots.every((s, i) => i === 0 ? s.from === 0 : Math.abs(s.from - sc.shots[i - 1].to) < .001) && Math.abs(sc.shots.at(-1).to - sc.duration) < .001, 'shots join with no gaps');
const fast = raw.format === 'comic' ? [] : captions(voice).filter(c => c.text.length / (c.to - c.from) > 24); say(!fast.length, 'captions are readable' + fast.map(c => ' [too fast: ' + c.text + ']'));
say(sc.sfx.every(s => s.at >= 0 && s.at < sc.duration), 'every sound falls inside the video');
const VOICES = { john: 'public domain (LibriVox recordings)', kokoro: 'Apache 2.0 (Kokoro)' }; for (const k of new Set(raw.voice.lines.map(l => { const w = raw.voice.cast?.[l.who]; return w?.engine === 'kokoro' ? 'kokoro' : w?.voice || raw.voice.model; }))) say(!!VOICES[k], `voice licence: ${VOICES[k] || 'UNKNOWN for ' + k}`);
for (const [k, x] of Object.entries(raw.art)) say(/public domain|cc0|cc by( |$|-sa)|^original/i.test(x.licence || '') && !!x.source, `art licence, ${k}: ${x.licence || 'MISSING'}`);
console.log(bad ? `${bad} problem(s)` : 'all checks passed'); process.exitCode = bad ? 1 : 0;
