// The steps that turn an episode into a video, and what the studio is doing right now.
// A future "Publish" step belongs in steps() below, after Checks; channel/publish.json already holds titles and dates.
import { $, h, get, ask, day, cut } from './util.js';
import { info, nice } from './library.js';
import { checkView, side } from './inspector.js';
let S, on, job = null, checks = {};
export const setupFinish = (state, handlers) => { S = state; on = handlers; };
export const working = () => !!job?.busy;
const DOING = { sound: 'Building the sound', draft: 'Making a quick draft', final: 'Exporting the video', check: 'Checking the video' }, DONE = { sound: 'Sound is ready', draft: 'Draft is ready', final: 'Video is ready', check: 'Checks finished' };
const title = ep => nice(info(ep)?.title || ep).name, file = (ep, n) => `/episodes/${encodeURIComponent(ep)}/${n}.mp4`, watch = (ep, n, t) => h('a', { href: file(ep, n) + '?' + Date.now(), target: '_blank' }, t);
const span = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };

// Reads "p1: cached, p2: 90 frames" and "shot p2 done, 12s" from the exporter.
function progress(j) {
  if (j.name !== 'draft' && j.name !== 'final') return null; const todo = [...j.log.matchAll(/(?:^|, )([^:,\n]+): (\d+) frames/gm)].map(m => [m[1], +m[2]]), all = todo.reduce((s, x) => s + x[1], 0), done = [...j.log.matchAll(/^shot (.+) done/gm)].length; if (!all) return j.log.trim() ? { part: 1, text: 'Joining the shots and sound' } : null;
  return { part: todo.slice(0, done).reduce((s, x) => s + x[1], 0) / all, text: done < todo.length ? `${done} of ${todo.length} shots drawn` : 'Joining the shots and sound' };
}
const last = log => log.trim().split('\n').at(-1) || '';
const why = log => /Not enough free memory/.test(log) ? 'The computer is too low on memory. Close some programs and try again. Shots already drawn are kept.' : /ENOENT.*final\.mp4|Cannot read prop/.test(log) ? 'The exported video could not be read.' : cut(log.trim().split('\n').find(l => /error|fail|unknown/i.test(l)) || last(log) || 'It stopped without saying why.', 220);

function jobBox() {
  if (!job) return S.elsewhere ? h('div', { id: 'job' }, h('h3', {}, 'Busy elsewhere: ' + cut(S.elsewhere.why || S.elsewhere.who, 60)), h('p', {}, 'Best to wait before exporting here.')) : null;
  const j = job, who = j.ep ? title(j.ep) : 'An episode', log = j.log.trim() && h('details', {}, h('summary', {}, 'Full log'), h('pre', {}, j.log.trim()));
  if (j.busy) { const p = progress(j); return h('div', { id: 'job' }, h('h3', {}, (DOING[j.name] || 'Working') + '…'), h('p', {}, who), h('div', { className: 'bar' + (p ? '' : ' wait') }, h('i', { style: p ? `width:${Math.max(3, p.part * 100)}%` : '' })), h('p', {}, [p?.text, j.started && span(Date.now() - j.started + (j.skew || 0))].filter(Boolean).join(' · ')), j.name === 'final' && h('p', {}, 'You can keep editing. Changes go into the next export.')); }
  const close = h('button', { className: 'link', onclick: () => { job = null; finish(); } }, 'Dismiss');
  if (j.error) return h('div', { id: 'job', className: 'bad' }, h('h3', {}, `${DOING[j.name] || 'The job'}: this did not work`), h('p', {}, j.error), h('div', { className: 'acts' }, j.ep === S.ep && j.name && h('button', { onclick: () => start(j.name) }, 'Try again'), close), log);
  return h('div', { id: 'job' }, h('h3', {}, DONE[j.name] || 'Finished'), h('p', {}, who + (j.ended && j.started ? ` · took ${span(j.ended - j.started)}` : '')), h('div', { className: 'acts' }, (j.name === 'draft' || j.name === 'final') && j.ep && watch(j.ep, j.name, 'Watch it'), close));
}

function steps() {
  const f = S.files, off = working() || !S.raw, changed = S.dirty() || (f.sceneAt && f.finalAt > 1 && f.sceneAt > f.finalAt), c = checks[S.ep], stale = c && f.finalAt !== c.finalAt;
  const step = (name, label, state, cls, id, ...extra) => h('div', { className: 'step' }, h('h3', {}, name), h('p', { className: cls }, state, ...extra), h('button', { id, className: id === 'final' ? 'main' : '', disabled: off || (id === 'check' && !f.finalAt), onclick: () => start(id) }, label));
  return [
    step('Sound', f.mixAt ? 'Rebuild' : 'Build', !f.mixAt ? 'Not built yet' : S.soundOld() ? 'Changed. Rebuild to hear it.' : 'Up to date', !f.mixAt || S.soundOld() ? 'todo' : '', 'sound'),
    step('Quick draft', 'Make draft', f.draftAt ? '' : 'Small and rough, but fast', '', 'draft', f.draftAt ? watch(S.ep, 'draft', 'Watch the last draft') : null),
    step('Video', 'Export video', !f.finalAt ? 'Not exported yet' : changed ? 'Changed since the last export. ' : f.finalAt > 1 ? `Made ${day(f.finalAt)}. ` : 'Exported. ', '', 'final', f.finalAt ? watch(S.ep, 'final', 'Watch') : null),
    step('Checks', 'Run checks', !f.finalAt ? 'Export the video first' : c && !stale ? (c.bad ? `${c.bad} to fix. ` : 'All passed. ') : 'Size, loudness, gaps, credits', c?.bad && !stale ? 'todo' : '', 'check', c && !stale ? h('button', { className: 'link', onclick: () => { on.select(null, true); side(checkView(c.log, title(S.ep))); } }, 'See results') : null),
  ];
}
export function finish() { const box = $('finish'), y = box.scrollTop, open = box.querySelector('#job details')?.open, id = document.activeElement?.id; box.replaceChildren(...[h('h2', {}, 'Finish'), jobBox(), ...steps()].filter(Boolean)); if (open && box.querySelector('#job details')) box.querySelector('#job details').open = true; box.scrollTop = y; if (id && box.querySelector('#' + CSS.escape(id))) $(id).focus({ preventScroll: true }); on.buttons(); }

// Waits for the studio's current job and keeps the panel up to date.
async function follow(name, ep) {
  for (let lost = 0; ;) {
    await new Promise(r => setTimeout(r, 800)); let j; try { j = await get('/api/job'); lost = 0; } catch { if (++lost > 6) throw new Error('Lost contact with the studio. Is the Motion Studio window still open?'); continue; }
    S.elsewhere = null; const was = job; job = { name, ep, started: was?.started, ...j, skew: 0 }; if (j.now && j.started) job.skew = j.now - Date.now(); finish();
    if (!j.busy) { if (j.code && !(job.name === 'check' && /^(ok|FAIL) /m.test(j.log))) throw Object.assign(new Error(why(j.log)), { log: j.log }); return job; }
  }
}
async function run(name, ep) {
  if (name === 'sound') on.soundStart();
  const r = await fetch(`/api/${name}?ep=${encodeURIComponent(ep)}`, { method: 'POST' }).then(r => r.json(), () => { throw new Error('Could not reach the studio. Is the Motion Studio window still open?'); }); if (r.error) throw new Error(r.error);
  job = { name, ep, log: '', busy: true, started: Date.now() }; finish(); return follow(name, ep);
}
const fail = (name, ep, e) => { job = { name, ep, busy: false, log: e.log || '', error: e.message }; };
async function settle(j) { if (!j.ep) return; if (j.name === 'check') { const log = j.log; checks[j.ep] = { log, bad: (log.match(/^FAIL /gm) || []).length, finalAt: (await on.files(j.ep)).finalAt }; } if (j.name === 'sound' && j.ep === S.ep) await on.soundBuilt(); if (j.ep === S.ep) S.files = await on.files(S.ep); if (j.name === 'check' && j.ep === S.ep) { on.select(null, true); side(checkView(j.log, title(S.ep))); } }

export async function start(name) {
  if (working()) return; const ep = S.ep;
  try {
    let other = null; try { other = (await get('/api/job')).elsewhere; } catch {} S.elsewhere = other;
    if (other && name !== 'check' && await ask('This PC is already busy', `Another program is working: ${cut(other.why || other.who, 90)}. Starting now can make both fail, because memory is short.`, [['Start anyway', 'go'], ['Wait', '', true]]) !== 'go') return finish();
    if (S.dirty() && !await on.save()) return;
    if ((name === 'draft' || name === 'final') && (S.soundOld() || !S.files.mixAt)) await settle(await run('sound', ep));
    const j = await run(name, ep); await settle(j); on.say(DONE[name]);
  } catch (e) { fail(name, ep, e); on.say(e.message, true); } finish();
}
// After a page reload, pick up a job that is still going.
export async function resume() {
  try { const j = await get('/api/job'); S.elsewhere = j.elsewhere; if (!j.busy) return finish(); job = j; finish(); try { await settle(await follow(j.name, j.ep)); } catch (e) { fail(j.name, j.ep, e); } finish(); } catch {}
}
