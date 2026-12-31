// Reads JSON lines {text, voice, speed, out} on stdin and writes 24 kHz WAV files. Runs on this PC only.
import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
const V = process.env.KOKORO_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '../vendor/kokoro'), req = createRequire(path.join(V, 'package.json'));
const { env } = await import(pathToFileURL(req.resolve('@huggingface/transformers')).href.replace(/\.cjs$/, '.mjs')); env.cacheDir = path.join(V, 'models');
const { KokoroTTS } = await import(pathToFileURL(path.join(V, 'node_modules/kokoro-js/dist/kokoro.js')).href);
let s = ''; for await (const c of process.stdin) s += c; const jobs = s.trim().split('\n').map(x => JSON.parse(x));
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
for (const j of jobs) { const t = Date.now(), a = await tts.generate(j.text, { voice: j.voice, speed: j.speed || 1 }); await a.save(j.out); console.error(`${j.voice}: ${(a.audio.length / a.sampling_rate).toFixed(1)}s of speech in ${((Date.now() - t) / 1000).toFixed(1)}s`); }
