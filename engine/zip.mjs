// Imports episodes from a .zip. Only scene.json, art and media are copied: nothing runnable.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
const OK = /^(scene\.json|art\/[\w .-]+\.(svg|png|jpg|webp)|[\w .-]+\.(wav|mp3))$/i;
function entries(b) {
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('That is not a zip file.');
  const out = []; let p = b.readUInt32LE(e + 16);
  for (let n = b.readUInt16LE(e + 10); n--;) {
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), full = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl).replace(/\\/g, '/'); p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
    out.push({ name, full, data: () => { const s = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), d = b.subarray(s, s + size); return method === 8 ? zlib.inflateRawSync(d, { maxOutputLength: 50e6 }) : d; } });
  }
  return out;
}
export function importZip(buf, root, zipName = 'episode') {
  const all = entries(buf), scenes = all.filter(f => /(^|\/)scene\.json$/.test(f.name));
  if (!scenes.length) throw new Error('No scene.json in that zip, so there is no episode to add.');
  if (all.reduce((n, f) => n + f.full, 0) > 500e6) throw new Error('That zip is too large.');
  return scenes.map(s => {
    const base = s.name.slice(0, -10), ep = (base.split('/').filter(Boolean).pop() || zipName.replace(/\.zip$/i, '')).replace(/[^\w-]+/g, '-').slice(0, 40);
    JSON.parse(s.data());
    const files = all.filter(f => f.name.startsWith(base) && OK.test(f.name.slice(base.length))).map(f => [f.name.slice(base.length), f.data()]);
    for (const [n, d] of files) if (n.endsWith('.svg') && /<script|<foreignObject|\son\w+\s*=|href\s*=\s*["'](?!#|data:image\/)/i.test(d.toString())) throw new Error('Unsafe drawing refused: ' + n);
    const dir = path.join(root, 'episodes', ep), replaced = fs.existsSync(dir);
    if (replaced) { fs.mkdirSync(path.join(root, 'backups'), { recursive: true }); fs.renameSync(dir, path.join(root, 'backups', `${ep}-${Date.now()}`)); }
    for (const [n, d] of files) { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); }
    return { ep, files: files.length, replaced };
  });
}
