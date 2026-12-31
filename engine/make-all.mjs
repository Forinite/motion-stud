// node engine/make-all.mjs <episode...> : sound (if needed), export shot by shot, checks. Takes the "heavy" turn so two Claude sessions do not clash.
import { spawnSync } from 'node:child_process'; import path from 'node:path'; import { ROOT } from './server.mjs';
const run = (a, o = {}) => spawnSync(process.execPath, a, { encoding: 'utf8', cwd: ROOT, ...o }), turn = path.join(ROOT, '../pc-turn.mjs'), zz = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
for (const ep of process.argv.slice(2)) { let n = 0; while (run([turn, 'take', 'video', 'exporting ' + ep, '15', 'heavy']).status && n++ < 60) zz(20000);
  const a = run(['engine/audio.mjs', ep]); if (a.status) { console.log(ep + ' SOUND FAILED\n' + a.stderr.slice(-900)); continue; } console.log(a.stdout.split('\n')[0]);
  for (let i = 0, low = 0; i < 40; i++) { run([turn, 'take', 'video', 'exporting ' + ep, '15', 'heavy']); const x = run(['engine/render.mjs', ep, '--next']); if (x.status === 3 && low++ < 20) { zz(20000); continue; } if (x.status) { console.log(ep + ' EXPORT FAILED\n' + (x.stderr || x.stdout).slice(-900)); break; } if (!/shot\(s\) left/.test(x.stdout)) break; }
  const k = run(['engine/check.mjs', ep]); console.log(ep + ': ' + k.stdout.split('\n').filter(l => !l.startsWith('ok')).join(' ').trim() + (k.status ? k.stderr.slice(-300) : '')); run([turn, 'done', 'video', 'heavy']); }
