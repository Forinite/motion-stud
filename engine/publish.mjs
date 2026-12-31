// Posting schedule, the four platforms, and zip import.
import fs from 'node:fs'; import path from 'node:path'; import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { body, ROOT } from './server.mjs'; import { importZip } from './zip.mjs';
const FILE = path.join(ROOT, 'channel/publish.json'), KEYS = process.env.STUDIO_KEYS || path.join(ROOT, 'channel/youtube-keys.json'), META = 'https://graph.facebook.com/v26.0';
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw e; } };
const write = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 1)); };
const keys = () => { const k = read(KEYS, {}); return k.refresh_token ? { youtube: k } : k; }, saveKeys = (name, v) => write(KEYS, { ...keys(), [name]: v });
export const posts = () => read(FILE, { videos: [] }).videos;
const change = (ep, f) => { const all = read(FILE, { videos: [] }), v = all.videos.find(x => x.ep === ep); f(v); write(FILE, all); return v; };
const result = (ep, p, r) => change(ep, v => { (v.results ||= {})[p] = r; });
const FIELDS = ['ep', 'date', 'time', 'title', 'description', 'tags', 'category', 'visibility', 'madeForKids', 'synthetic', 'platforms'];
export function savePost(p) {
  if (!/^[\w-]+$/.test(p.ep || '')) throw new Error('Pick an episode.');
  if (!p.title?.trim() || p.title.length > 100) throw new Error('A title of 1 to 100 characters is needed.');
  if (Buffer.byteLength(p.description || '') > 5000 || /[<>]/.test(p.title + p.description)) throw new Error('Description is limited to 5000 bytes, without < or >.');
  const all = read(FILE, { videos: [] }); let v = all.videos.find(x => x.ep === p.ep), edited = false;
  if (!v) all.videos.push(v = { status: 'draft' });
  for (const k of FIELDS) if (p[k] !== undefined && JSON.stringify(v[k]) !== JSON.stringify(p[k])) { v[k] = p[k]; edited = true; }
  // an edited post must be approved again before anything queued here is sent
  if (edited) for (const [n, r] of Object.entries(v.results || {})) if (r.status === 'queued') delete v.results[n];
  write(FILE, all); return v;
}
async function call(url, opt = {}) {
  const r = await fetch(url, opt), t = await r.text(); let o = {}; try { o = t ? JSON.parse(t) : {}; } catch {}
  if (!r.ok || (o.error && o.error.code !== 'ok')) throw new Error(o.error?.message || o.error_description || o.debug_info?.message || `${new URL(url).host} answered ${r.status}`);
  return { ...o, headers: r.headers };
}
const form = (url, params) => call(url, { method: 'POST', body: new URLSearchParams(params) });
const when = v => new Date(`${v.date}T${v.time || '18:00'}`), caption = v => [v.title, v.description, String(v.tags || '').split(',').map(t => t.trim().replace(/\s+/g, '')).filter(Boolean).map(t => '#' + t).join(' ')].filter(Boolean).join('\n\n');
const metaUp = (url, token, data) => call(url, { method: 'POST', headers: { authorization: 'OAuth ' + token, offset: '0', file_size: String(data.length) }, body: data });
// native: the platform keeps the schedule itself. Otherwise this app sends at the chosen time.
const P = {
  youtube: { native: true, async send(v, data, k, later) {
    const { access_token } = await form('https://oauth2.googleapis.com/token', { client_id: k.client_id, client_secret: k.client_secret, refresh_token: k.refresh_token, grant_type: 'refresh_token' });
    const vis = v.visibility || 'schedule', status = { privacyStatus: vis === 'schedule' ? (later ? 'private' : 'public') : vis, selfDeclaredMadeForKids: !!v.madeForKids, containsSyntheticMedia: !!v.synthetic, ...(vis === 'schedule' && later && { publishAt: when(v).toISOString() }) };
    const snippet = { title: v.title, description: v.description || '', categoryId: String(v.category || 1), tags: String(v.tags || '').split(',').map(s => s.trim()).filter(Boolean) };
    const a = await call('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', { method: 'POST', headers: { authorization: 'Bearer ' + access_token, 'content-type': 'application/json', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(data.length) }, body: JSON.stringify({ snippet, status }) });
    const out = await call(a.headers.get('location'), { method: 'PUT', headers: { 'content-type': 'video/mp4' }, body: data });
    return { status: status.publishAt ? 'scheduled' : 'uploaded ' + status.privacyStatus, link: 'https://youtube.com/shorts/' + out.id };
  } },
  facebook: { native: true, async send(v, data, k, later) {
    const url = `${META}/${k.page}/video_reels`, s = await form(url, { upload_phase: 'start', access_token: k.token });
    await metaUp(s.upload_url, k.token, data);
    await form(url, { upload_phase: 'finish', video_id: s.video_id, access_token: k.token, title: v.title, description: caption(v), video_state: later ? 'SCHEDULED' : 'PUBLISHED', ...(later && { scheduled_publish_time: String(Math.floor(when(v) / 1000)) }) });
    return { status: later ? 'scheduled' : 'published', link: 'https://www.facebook.com/reel/' + s.video_id };
  } },
  instagram: { async send(v, data, k) {
    if (!k.ig) throw new Error('No Instagram professional account is linked to your Facebook Page.');
    const c = await form(`${META}/${k.ig}/media`, { media_type: 'REELS', upload_type: 'resumable', caption: caption(v), access_token: k.token });
    await metaUp(c.uri || `https://rupload.facebook.com/ig-api-upload/v26.0/${c.id}`, k.token, data);
    for (let i = 0; ; i++) { const s = await call(`${META}/${c.id}?fields=status_code&access_token=${k.token}`); if (s.status_code === 'FINISHED') break; if (s.status_code === 'ERROR' || i > 60) throw new Error('Instagram could not process the video.'); await new Promise(r => setTimeout(r, +(process.env.STUDIO_POLL ?? 5000))); }
    await form(`${META}/${k.ig}/media_publish`, { creation_id: c.id, access_token: k.token });
    return { status: 'published' };
  } },
  tiktok: { async send(v, data, k) {
    const t = await form('https://open.tiktokapis.com/v2/oauth/token/', { client_key: k.client_key, client_secret: k.client_secret, grant_type: 'refresh_token', refresh_token: k.refresh_token });
    saveKeys('tiktok', { ...k, refresh_token: t.refresh_token });
    if (data.length > 64e6) throw new Error('TikTok upload here is limited to 64 MB.');
    const i = await call('https://open.tiktokapis.com/v2/post/publish/inbox/video/init/', { method: 'POST', headers: { authorization: 'Bearer ' + t.access_token, 'content-type': 'application/json' }, body: JSON.stringify({ source_info: { source: 'FILE_UPLOAD', video_size: data.length, chunk_size: data.length, total_chunk_count: 1 } }) });
    await call(i.data.upload_url, { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-range': `bytes 0-${data.length - 1}/${data.length}` }, body: data });
    return { status: 'in your TikTok inbox: open it and tap Post' };
  } },
};
const connected = n => { const k = keys()[n]; return !!(n === 'facebook' || n === 'instagram' ? keys().meta?.token : k?.refresh_token); };
async function send(ep, name, later) {
  const v = posts().find(x => x.ep === ep), old = v.results?.[name]?.status;
  if (old && old !== 'queued' && !/^(failed|missed)/.test(old)) return;
  result(ep, name, { status: 'sending' });
  try { const data = fs.readFileSync(path.join(ROOT, 'episodes', ep, 'final.mp4')); result(ep, name, await P[name].send(v, data, keys()[name === 'facebook' || name === 'instagram' ? 'meta' : name], later)); }
  catch (e) { result(ep, name, { status: 'failed: ' + e.message }); }
}
// The Schedule button: check everything first, then hand over or queue.
export async function approve(ep) {
  const v = posts().find(x => x.ep === ep), list = v?.platforms || [];
  if (!list.length) throw new Error('Tick at least one platform.');
  if (!(when(v) > Date.now())) throw new Error('Choose a date and time in the future.');
  if (!fs.existsSync(path.join(ROOT, 'episodes', ep, 'final.mp4'))) throw new Error('Export this episode first (no final.mp4).');
  for (const n of list) if (!P[n] || !connected(n)) throw new Error('Connect ' + n + ' first.');
  for (const n of list) { if (n === 'youtube' && v.link) continue; if (P[n].native) await send(ep, n, true); else if (!['sending', 'published'].includes(v.results?.[n]?.status) && !v.results?.[n]?.status.startsWith('in your')) result(ep, n, { status: 'queued' }); }
  return change(ep, x => { x.status = 'approved'; });
}
let ticking = false;
export async function tick(now = Date.now()) {
  if (ticking) return; ticking = true;
  try { for (const v of posts()) for (const [n, r] of Object.entries(v.results || {})) {
    if (r.status !== 'queued' || !(when(v) <= now)) continue;
    // never post long after the planned time without being asked again
    if (now - when(v) > 12 * 3600e3) result(v.ep, n, { status: 'missed: the app was closed. Schedule it again.' }); else await send(v.ep, n, false);
  } } finally { ticking = false; }
}
let pending = {};
export async function handle(q, r, u, port) {
  const reply = (o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(o)); return true; }, redirect = `http://127.0.0.1:${port}/oauth`;
  try {
    if (u.pathname === '/oauth') {
      const { name, state, verifier } = pending; if (!state || u.searchParams.get('state') !== state) throw new Error('Sign-in expired. Try Connect again.');
      pending = {}; const k = keys()[name], code = u.searchParams.get('code'), p = { code, client_secret: k.client_secret, redirect_uri: redirect, grant_type: 'authorization_code' };
      const t = name === 'youtube' ? await form('https://oauth2.googleapis.com/token', { ...p, client_id: k.client_id }) : await form('https://open.tiktokapis.com/v2/oauth/token/', { ...p, client_key: k.client_key, code_verifier: verifier });
      saveKeys(name, { ...k, refresh_token: t.refresh_token }); r.writeHead(200, { 'content-type': 'text/plain' }).end('Connected. You can close this tab.'); return true;
    }
    if (u.pathname === '/api/posts') { const dir = path.join(ROOT, 'episodes'), eps = fs.readdirSync(dir).filter(d => fs.existsSync(path.join(dir, d, 'scene.json'))); return reply({ posts: posts(), episodes: eps.map(ep => ({ ep, ready: fs.existsSync(path.join(dir, ep, 'final.mp4')) })), connected: Object.keys(P).filter(connected) }); }
    if (q.method !== 'POST') return false;
    if (u.pathname === '/api/import') return reply(importZip(await body(q), ROOT, u.searchParams.get('name') || 'episode'));
    if (u.pathname === '/api/post') return reply(savePost(JSON.parse(await body(q))));
    if (u.pathname === '/api/approve') return reply(await approve(u.searchParams.get('id')));
    if (u.pathname === '/api/connect') {
      const { name, id, secret, token } = JSON.parse(await body(q)); if (!id || !secret) throw new Error('Enter the ID and secret.');
      if (name === 'meta') {
        const long = await form(META + '/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: id, client_secret: secret, fb_exchange_token: token });
        const page = (await call(`${META}/me/accounts?fields=name,access_token,instagram_business_account&access_token=${long.access_token}`)).data?.[0];
        if (!page) throw new Error('No Facebook Page found for that token.');
        saveKeys('meta', { page: page.id, token: page.access_token, ig: page.instagram_business_account?.id }); return reply({ message: `Connected to the Page “${page.name}”${page.instagram_business_account ? ' and its Instagram.' : '. No Instagram account is linked to it.'}` });
      }
      const state = randomUUID(), verifier = randomBytes(32).toString('hex'); pending = { name, state, verifier };
      const base = { redirect_uri: redirect, response_type: 'code', state };
      saveKeys(name, name === 'youtube' ? { client_id: id, client_secret: secret } : { client_key: id, client_secret: secret });
      return reply({ url: name === 'youtube' ? 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ ...base, client_id: id, scope: 'https://www.googleapis.com/auth/youtube.upload', access_type: 'offline', prompt: 'consent' }) : 'https://www.tiktok.com/v2/auth/authorize/?' + new URLSearchParams({ ...base, client_key: id, scope: 'user.info.basic,video.upload', code_challenge: createHash('sha256').update(verifier).digest('hex'), code_challenge_method: 'S256' }) });
    }
    return false;
  } catch (e) { return reply({ error: e.message }, 400); }
}
