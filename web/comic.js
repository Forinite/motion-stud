// Comic pages: panels that slide, split and pop in, with speech bubbles and sound words.
// Page units: 100 wide, 100*height/width tall. Same interface as the painting player.
import { resolveScene, key } from './timing.js';
const INK = '#0a0c12', PAPER = '#f4ecd8', RED = '#d3202f', LAMP = '#ffd45e';
const back = k => { const c = 1.9; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; }, out = k => 1 - (1 - k) ** 3, cl = x => Math.max(0, Math.min(1, x)), wob = (t, s) => Math.sin(t * 1.13 + s) * .5 + Math.sin(t * 1.93 + s * 2.1) * .3 + Math.sin(t * 3.1 + s * 3.7) * .2;
const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
// A panel's outline may change over time: poly is a list of points, or [{t, pts, ease}].
function outline(poly, t) {
  if (Array.isArray(poly[0])) return poly; const flat = poly.map(k => ({ t: k.t, ease: k.ease, ...Object.fromEntries(k.pts.flatMap(([x, y], i) => [['x' + i, x], ['y' + i, y]])) })), o = key(flat, t); return poly[0].pts.map((_, i) => [o['x' + i], o['y' + i]]);
}
// Keep only the drawn part of a layer: small parts of a character would otherwise each cost a full page of memory.
function trim(cv, px) {
  const q = 8, w = Math.ceil(cv.width / q), h = Math.ceil(cv.height / q), s = new OffscreenCanvas(w, h), x = s.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; let a = w, b = h, e = -1, f = -1;
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (d[(i * w + j) * 4 + 3]) { if (j < a) a = j; if (j > e) e = j; if (i < b) b = i; if (i > f) f = i; }
  if (e < 0) return { im: null }; a = Math.max(0, a - 1) * q; b = Math.max(0, b - 1) * q; e = Math.min(cv.width, (e + 2) * q); f = Math.min(cv.height, (f + 2) * q); let im = cv; if ((e - a) * (f - b) < cv.width * cv.height * .85) { im = new OffscreenCanvas(e - a, f - b); im.getContext('2d').drawImage(cv, -a, -b); cv.width = cv.height = 1; } else { a = b = 0; e = cv.width; f = cv.height; }
  return { im, x: a / px, y: b / px, w: (e - a) / px, h: (f - b) / px };
}
export async function createComic(canvas, raw, voice, base, scale = 1) {
  const W = canvas.width = Math.round(raw.width * scale / 2) * 2, H = canvas.height = Math.round(raw.height * scale / 2) * 2, U = W / 100, VH = H / U, c = canvas.getContext('2d', { alpha: false });
  await Promise.all([['Bangers', 'Bangers.ttf'], ['ComicNeue', 'ComicNeue-Bold.ttf']].map(async ([n, f]) => { const x = new FontFace(n, `url(/fonts/${f})`); await x.load(); document.fonts.add(x); }));
  const sets = {};
  for (const [k, a] of Object.entries(raw.art)) { const px = (a.px || 1.4) * Math.min(1, scale * 1.4), [w, h] = a.space, imgs = {}; for (const src of new Set(a.layers.map(l => l.src))) { const im = new Image(); im.src = base + src; await im.decode(); const cv = new OffscreenCanvas(Math.round(w * px), Math.round(h * px)); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); imgs[src] = trim(cv, px); } sets[k] = { ...a, imgs }; }
  let sc;
  const path = pts => { c.beginPath(); pts.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * U, y * U)); c.closePath(); };
  function panel(p, t) {
    const age = t - p.at; if (age < 0 || (p.to !== undefined && t > p.to + .22)) return;
    const pts = outline(p.poly, t), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, e = p.enter || 'cut', d = p.dur || .3, k = cl(age / d), q = p.to !== undefined ? cl((t - p.to) / .2) : 0;
    let dx = 0, dy = 0, s = 1; const far = { left: [-x1 - 6, 0], right: [106 - x0, 0], top: [0, -y1 - 6], bottom: [0, VH + 6 - y0] };
    if (far[e]) { const m = 1 - back(k); dx = far[e][0] * m; dy = far[e][1] * m; if (m < 0) { dx = far[e][0] * m * .35; dy = far[e][1] * m * .35; } } if (e === 'pop') s = Math.max(.001, back(k)); if (e === 'slam') s = 1 + .9 * (1 - out(k)); const fl = e === 'flip' ? Math.max(.001, back(k)) : 1;
    if (q) { const o = far[p.exit || (far[e] ? e : 'bottom')]; dx += o[0] * q * q; dy += o[1] * q * q; }
    c.save(); if (e === 'slam') c.globalAlpha = cl(k * 3); c.translate((mx + dx) * U, (my + dy) * U); c.scale(s * fl, s); if (p.tilt) c.rotate(p.tilt * Math.PI / 180); c.translate(-mx * U, -my * U);
    const bw = (p.border ?? .9) * U; if (p.shadow !== 0 && e !== 'cut') { c.save(); c.translate(1.1 * U, 1.3 * U); path(pts); c.fillStyle = 'rgba(0,0,0,.45)'; c.fill(); c.restore(); }
    c.save(); if (e === 'iris' && k < 1) { c.beginPath(); c.arc((p.ix ?? mx) * U, (p.iy ?? my) * U, 130 * U * k * k + .01, 0, 7); c.clip(); } if (e === 'wipe' && k < 1) { c.beginPath(); c.rect((x0 - 1) * U, 0, (x1 - x0 + 2) * U * out(k), H); c.clip(); } path(pts); c.clip(); c.fillStyle = p.bg || INK; c.fill(); const S = sets[p.set];
    if (S) {
      const fit = q => { if (!raw.clamp || p.free || q.rot) return q; const m = .985, ar = (y1 - y0) / (x1 - x0), w = Math.min(q.w, S.space[0] * m, S.space[1] * m / ar), hx = w / 2 + S.space[0] * .007, hy = w * ar / 2 + S.space[1] * .007, b = (v, h, L) => Math.max(h, Math.min(L - h, v)); return { ...q, w, x: b(q.x, hx, S.space[0]), y: b(q.y, hy, S.space[1]) }; }; // never show past the artwork
      const cam = fit(key(p.camera, t)), end = fit(p.camera[p.camera.length - 1]), w = cam.w * (1 + .004 * wob(t, 3)), z = (x1 - x0) * U / w, sh = p.shake ? key(p.shake, t).v : 0;
      c.translate(mx * U, my * U); c.rotate((cam.rot || 0) * Math.PI / 180); c.scale(z, z); const jx = sh * (hash(Math.floor(t * 30)) - .5) * w * .05, jy = sh * (hash(Math.floor(t * 30) + 7) - .5) * w * .05;
      for (const l of S.layers) {
        const has = a => a.includes(l.id) || (l.g && a.includes(l.g)), on = p.only ? has(p.only) : !has(p.hide || []); if (!on) continue; const m = p.move?.[l.id] ? key(p.move[l.id], t) : {}, dp = l.depth ?? 1, cx = end.x + (cam.x - end.x) * dp + w * .012 * wob(t * .8, 1) * dp + jx, cy = end.y + (cam.y - end.y) * dp + w * .012 * wob(t * .8, 5) * dp + jy, pv = l.pivot || [S.space[0] / 2, S.space[1] / 2];
        const G = l.g && p.move?.[l.g] ? key(p.move[l.g], t) : null, st = G?.w ? Math.sin(t * (G.f || 9)) * G.w : 0;
        c.save(); c.globalAlpha *= (m.o ?? 1) * (G?.o ?? 1); c.translate(-cx, -cy); if (G) { c.translate(l.gp[0] + (G.x || 0), l.gp[1] + (G.y || 0) - Math.abs(st) * 1.1); c.rotate((G.r || 0) * Math.PI / 180); c.scale((G.s || 1) * (G.sx ?? 1), (G.s || 1) * (G.sy ?? 1)); c.translate(-l.gp[0], -l.gp[1]); } c.translate(m.x || 0, m.y || 0); c.translate(...pv); c.rotate(((m.r || 0) + st * (l.leg || 0) + (l.swing || 0) * Math.sin(t * 2.3) + (l.spin || 0) * Math.floor(t + 1e-6) + (m.buzz || 0) * (hash(Math.floor(t * 30)) - .5)) * Math.PI / 180); c.scale((m.s || 1) * (m.sx ?? 1), (m.s || 1) * (m.sy ?? 1)); c.translate(-pv[0], -pv[1]); const I = S.imgs[l.src]; if (I.im && (m.o ?? 1) > .004) c.drawImage(I.im, I.x, I.y, I.w, I.h); c.restore();
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
    }
    if (p.tint) { c.save(); c.globalCompositeOperation = p.tintMode || 'multiply'; c.fillStyle = p.tint; c.fillRect(0, 0, W, H); c.restore(); }
    if (p.rain) { c.strokeStyle = 'rgba(190,212,240,.5)'; c.lineCap = 'round'; for (let i = 0; i < 90 * p.rain; i++) { const f = 1.5 + hash(i + 3) * 1.2, y = ((hash(i) + t * f) % 1) * 1.3 * VH - 20, x = hash(i + 50) * 125 - 5 - y * .16, n = 5 + hash(i + 9) * 9; c.lineWidth = U * (.12 + .2 * hash(i + 20)); c.beginPath(); c.moveTo(x * U, y * U); c.lineTo((x - n * .16) * U, (y + n) * U); c.stroke(); } }
    if (p.fall) { const f = p.fall, n = f.n || 50; c.fillStyle = f.color || '#fff'; for (let i = 0; i < n; i++) { const v = (f.speed || .1) * (.6 + hash(i + 2) * .8), q = ((hash(i) + t * v) % 1 + 1) % 1, y = -6 + q * (VH + 12), x = hash(i + 40) * 110 - 5 + (f.sway ?? 3) * Math.sin(t * (1 + hash(i + 7)) + i) + (f.wind || 0) * q * 40, z = (f.size || .6) * (.5 + hash(i + 11)) * U; c.save(); c.globalAlpha *= f.alpha || .85; c.translate(x * U, y * U); if (f.kind === 'petal') { c.rotate(t * 2 + i); c.beginPath(); c.ellipse(0, 0, z * 1.7, z * .8, 0, 0, 7); c.fill(); } else { c.beginPath(); c.arc(0, 0, z, 0, 7); c.fill(); } c.restore(); } }
    for (const f of p.lines || []) if (t >= f.at && t < f.to) { const fx = (f.x ?? mx) * U, fy = (f.y ?? my) * U, n = Math.floor(t * 15); c.fillStyle = f.color || INK; for (let i = 0; i < 70; i++) { const a = i / 70 * 6.283 + hash(i + n * 71) * .07, r = (f.r || 24) * U * (1 + hash(i * 3 + n) * .7), b = .008 + .016 * hash(i + n * 13); c.beginPath(); c.moveTo(fx + r * Math.cos(a), fy + r * Math.sin(a)); c.lineTo(fx + 260 * U * Math.cos(a - b), fy + 260 * U * Math.sin(a - b)); c.lineTo(fx + 260 * U * Math.cos(a + b), fy + 260 * U * Math.sin(a + b)); c.fill(); } }
    c.restore(); if (bw && !(k < 1 && (e === 'iris' || e === 'wipe'))) { path(pts); c.lineJoin = 'miter'; c.lineWidth = bw; c.strokeStyle = p.stroke || INK; c.stroke(); } c.restore();
  }
  // A white blade that shoots across the page before it splits.
  function slash(l, t) { const k = (t - l.at) / (l.dur || .16), keep = l.hold ?? .12; if (k < 0 || t > l.at + (l.dur || .16) + keep) return; const h = out(cl(k)), g = cl((t - l.at - (l.dur || .16)) / keep), [ax, ay] = l.a, [bx, by] = l.b, x = ax + (bx - ax) * h, y = ay + (by - ay) * h, n = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / n, ny = (bx - ax) / n, w = (l.width || 1.6) * (1 - g * .3), tl = .5; for (const [c2, m] of [[INK, 1.7], [l.color || PAPER, 1]]) { c.fillStyle = c2; c.beginPath(); c.moveTo((ax + nx * w * m * tl) * U, (ay + ny * w * m * tl) * U); c.lineTo((x + nx * w * m * .5) * U, (y + ny * w * m * .5) * U); c.lineTo((x + (bx - ax) / n * w * 3) * U, (y + (by - ay) / n * w * 3) * U); c.lineTo((x - nx * w * m * .5) * U, (y - ny * w * m * .5) * U); c.lineTo((ax - nx * w * m * tl) * U, (ay - ny * w * m * tl) * U); c.fill(); } }
  function wrap(text, max) { const o = []; let l = ''; for (const w of text.split(' ')) { const n = l ? l + ' ' + w : w; if (c.measureText(n).width > max && l) { o.push(l); l = w; } else l = n; } o.push(l); return o; }
  function bubble(b, t) {
    if (t < b.at || t >= b.to) return; const k = cl((t - b.at) / .2), s = Math.max(.001, back(k)) * (1 - cl((t - b.to + .1) / .1)), z = (b.size || 5.2) * U, st = b.style || 'speech'; c.save(); c.font = `${z}px ${st === 'shout' ? 'Bangers' : 'ComicNeue'}, sans-serif`; const max = (b.w || 40) * U; let ls = wrap(b.text, max); for (let m = max * .97; m > max * .3; m -= max * .03) { const x = wrap(b.text, m); if (x.length > ls.length) break; ls = x; }
    const lh = z * 1.12, tw = Math.max(...ls.map(l => c.measureText(l).width)), th = ls.length * lh, box = st === 'caption', rx = box ? tw / 2 + 2.2 * U : tw / 2 * 1.16 + 3.4 * U, ry = box ? th / 2 + 1.5 * U : th / 2 * 1.22 + 2.6 * U, m = 1.5 * U, x = Math.max(rx + m, Math.min(W - rx - m, b.x * U)), y = Math.max(ry + m, Math.min(H - ry - m, b.y * U));
    c.translate(x, y); c.scale(s, s); c.lineJoin = 'round'; c.lineWidth = .75 * U; c.strokeStyle = INK; c.fillStyle = b.fill || (box ? '#ffe9a3' : st === 'phone' ? '#dcebff' : '#fffdf5');
    const shape = () => { c.beginPath(); if (box) { c.rect(-rx, -ry, rx * 2, ry * 2); return; } const jag = st === 'phone' || st === 'shout', n = jag ? 44 : 60; for (let i = 0; i <= n; i++) { const a = i / n * 6.2832, g = jag && i % 2 ? 1.13 : 1, q = 2 / 2.6, co = Math.cos(a), si = Math.sin(a); c.lineTo(rx * g * Math.sign(co) * Math.abs(co) ** q, ry * g * Math.sign(si) * Math.abs(si) ** q); } c.closePath(); };
    const tail = b.tail && [b.tail[0] * U - x, b.tail[1] * U - y], tri = () => { const [a, d] = tail, n = Math.hypot(a / rx, d / ry) || 1, px = a / n * .72, py = d / n * .72, L = Math.hypot(a, d) || 1, ox = -d / L * 2.4 * U, oy = a / L * 2.4 * U; c.beginPath(); c.moveTo(px + ox, py + oy); if (st === 'phone') { c.lineTo(px + (a - px) * .5 + ox * 1.1, py + (d - py) * .5 + oy * 1.1); c.lineTo(px + (a - px) * .45 + ox * .1, py + (d - py) * .45 + oy * .1); } c.lineTo(a, d); c.lineTo(px - ox, py - oy); };
    c.save(); c.translate(.7 * U, .9 * U); shape(); c.fillStyle = 'rgba(0,0,0,.4)'; c.fill(); c.restore(); c.fillStyle = b.fill || (box ? '#ffe9a3' : st === 'phone' ? '#dcebff' : '#fffdf5'); if (tail) { tri(); c.closePath(); c.fill(); c.stroke(); } shape(); c.fill(); c.stroke(); if (tail) { tri(); c.fill(); }
    c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle'; ls.forEach((l, i) => c.fillText(l, 0, (i - (ls.length - 1) / 2) * lh + z * .04)); c.restore();
  }
  function word(w, t) {
    if (t < w.at || t >= w.to) return; const k = cl((t - w.at) / .16), n = Math.floor(t * 20), z = (w.size || 18) * U, j = w.jitter ?? .5; c.save(); c.globalAlpha = 1 - cl((t - w.to + .12) / .12); c.translate((w.x + (hash(n) - .5) * j) * U, (w.y + (hash(n + 5) - .5) * j) * U); c.rotate((w.rot || 0) * Math.PI / 180); const s = 1 + 1.4 * (1 - out(k)) + .04 * Math.sin(t * 9); c.scale(s, s); c.font = `${z}px Bangers, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.fillStyle = INK; c.strokeStyle = INK; c.lineWidth = z * .24; c.strokeText(w.text, z * .05, z * .06); c.strokeStyle = w.edge || '#fff'; c.lineWidth = z * .13; c.strokeText(w.text, 0, 0); c.strokeStyle = INK; c.lineWidth = z * .045; c.strokeText(w.text, 0, 0); c.fillStyle = w.color || RED; c.fillText(w.text, 0, 0); c.restore();
  }
  const api = {
    get scene() { return sc; }, get caps() { return []; }, load(r, v) { sc = resolveScene(r, v); }, shotAt: t => sc.shots.find(s => t >= s.from && t < s.to) || sc.shots[sc.shots.length - 1],
    render(t) {
      const s = api.shotAt(t); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = s.paper || PAPER; c.fillRect(0, 0, W, H);
      let sh = 0; for (const k of s.shakes || []) { const d = t - k.at; if (d >= 0) sh += k.a * Math.exp(-d / (k.d || .12)); } const n = Math.floor(t * 30);
      const ox = (hash(n) - .5) * sh * U * 4, oy = (hash(n + 9) - .5) * sh * U * 4;
      for (const p of s.panels) panel(p, t); for (const l of s.slashes || []) slash(l, t); for (const w of s.words || []) word(w, t); for (const b of s.bubbles || []) bubble(b, t);
      c.setTransform(1, 0, 0, 1, 0, 0); if (sh > .02) { c.drawImage(canvas, -ox - U * 2, -oy - U * 2, W + U * 4, H + U * 4); }
      let fl = 0, col = '#fff'; for (const f of sc.flashes) { const d = t - f.t; if (d >= 0 && d < .6) { fl = Math.max(fl, f.a * Math.exp(-d / .07)); col = f.color || col; } } if (fl > .01) { c.globalAlpha = Math.min(1, fl); c.fillStyle = col; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
      const fd = sc.fades.length ? key(sc.fades, t).v : 1; if (fd < 1) { c.globalAlpha = 1 - fd; c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
    } };
  api.load(raw, voice); return api;
}
