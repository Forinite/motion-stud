// Draws any moment of a scene. render(t) depends only on t, so preview and export match.
import { resolveScene, key, captions } from './timing.js';
const VS = `#version 300 es
in vec2 p; out vec2 q; void main(){ q = p; gl_Position = vec4(p, 0., 1.); }`;
const NOISE = `
float h(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }`;
const LIGHT = `
uniform vec4 light; uniform float ambient, warm, imgA;
vec3 lit(vec3 c, vec2 uv){ float d = length((uv-light.xy)*vec2(1.,1./imgA)); float s = smoothstep(light.z, light.z*.45, d) + .22*smoothstep(light.z*2.2, 0., d);
  vec3 night = c*ambient*mix(vec3(.55,.72,1.1), vec3(1.), smoothstep(.2,.9,ambient)); return night + c*light.w*s*mix(vec3(1.12,1.02,.84), vec3(1.42,1.02,.60), warm); }`;
const ART = `#version 300 es
precision highp float; in vec2 q; out vec4 o;
uniform sampler2D art, maps; uniform vec3 cam; uniform float rot, imgA, t, water, sky, sway; uniform vec2 par, sq; uniform float outA, open;
${NOISE}${LIGHT.replace(', imgA;', ';')}
void main(){
  vec2 p = q*.5; p.y *= -outA; float c = cos(rot), s = sin(rot); 
  // stepping to one side: the picture is squeezed along the direction you walked
  if (sq.x > 1.) { float g = .55*(1.-1./sq.x), k = 1./(1.-g*p.x); p = vec2(p.x*sq.x, p.y)*k; }
  p = mat2(c,-s,s,c)*p*cam.z;
  vec2 uv = cam.xy + p*vec2(1., imgA), b = uv;
  for (int i = 0; i < 5; i++) { float d = texture(maps, uv).r - .25; vec2 r = (b-vec2(.55,.8)); r.y /= imgA;
    uv = b - par*d - sway*smoothstep(0.,.6,d+.05)*vec2(-r.y, r.x*imgA); }
  vec3 m = texture(maps, uv).rgb;
  float a = n(uv*vec2(9.,7.)+3.)*6.283;
  vec2 fw = (vec2(-.75,-.45) + .7*vec2(cos(a), sin(a)))*.021*water*m.g, fs = vec2(.026, .002)*sky*m.b, f = fw+fs;
  float sp = mix(.13, .42, smoothstep(.0,.3,m.g)), of = n(uv*6.)*.7, p1 = fract(t*sp+of), p2 = fract(t*sp+of+.5);
  vec3 col = mix(texture(art, uv-f*(p1-.5)).rgb, texture(art, uv-f*(p2-.5)).rgb, abs(p1*2.-1.));
  float foam = smoothstep(.45,.95,dot(col,vec3(.33)))*m.g*water; col += foam*.22*(n(uv*170.+vec2(t*7.,-t*5.))-.4);
  if (open > 0.) { vec2 e = smoothstep(vec2(-.004), vec2(.004), b)*smoothstep(vec2(1.004), vec2(.996), b); col = mix(vec3(.012,.011,.010), col, e.x*e.y); }
  o = vec4(lit(col, uv), 1.);
}`;
const INV = `#version 300 es
in vec2 p; out vec2 uv; out vec2 base; out float shade; out float back;
uniform vec4 rect; uniform vec3 cam; uniform float rot, imgA, outA, roll, drop;
void main(){
  uv = p; float H = 1.18, L = roll*H, r = .034, y = p.y, z = 0.; shade = 1.; back = 0.;
  if (p.y < L) { float d = L-p.y, R = r + .010*d, a = d/R; y = L - R*sin(a); z = R*(1.-cos(a)); shade = .95+.45*cos(a-1.9); back = step(1.2, a); }
  y += drop*drop*2.6 ; vec2 b = mix(rect.xy, rect.zw, vec2(p.x, y)); base = b;
  vec2 e = (b-cam.xy)/vec2(1., imgA)/cam.z; float c = cos(rot), s = sin(rot); e = mat2(c,s,-s,c)*e; e *= 1.+z*.25;
  gl_Position = vec4(e.x*2., -e.y*2./outA, -z*3., 1.);
}`;
const IN = `#version 300 es
precision highp float; in vec2 uv; in vec2 base; in float shade, back; out vec4 o;
uniform sampler2D art; uniform float cuts, roll;
${NOISE}${LIGHT}
void main(){
  vec3 c = texture(art, uv).rgb; if (back > .5 && !(roll <= 0.)) c = vec3(.46,.37,.26)*(.75+.35*n(uv*vec2(160.,210.)));
  c *= roll > 0. ? shade : 1.;
  // the knife runs top, right, bottom, left
  float w = .011, wob = (n(uv*24.)-.5)*.008; vec4 e = abs(vec4(uv.y, 1.-uv.x, 1.-uv.y, uv.x) - w*1.6 + wob), al = vec4(uv.x, uv.y, 1.-uv.x, 1.-uv.y); float gap = 0., tip = 0.;
  for (int i = 0; i < 4; i++) { float g = clamp(cuts-float(i),0.,1.); if (g <= 0.) continue; gap = max(gap, smoothstep(w*.42, w*.2, e[i])*step(al[i], g)); if (g < 1.) tip += exp(-pow(length(vec2(e[i],al[i]-g))/.016,2.)); }
  c = mix(c, vec3(.015), gap); o = vec4(lit(c, base) + tip*vec3(1.,.95,.8)*light.w, 1.);
}`;
const POST = `#version 300 es
precision highp float; in vec2 q; out vec4 o; uniform sampler2D img, txt; uniform float night, t, flash, rain, fade, outA, focus, dust, px;
${NOISE}
float streak(vec2 p, float s, float sp, float th){ p.x += p.y*.22; p *= vec2(s, s*.055); p.y += t*sp; vec2 i = floor(p); p.y += h(vec2(i.x,3.))*9.; i = floor(p); vec2 f = fract(p); float r = h(i); return step(th, r)*smoothstep(.10,.0,abs(f.x-.5))*smoothstep(0.,.5,f.y)*smoothstep(1.,.6,f.y); }
void main(){
  vec2 u = q*.5+.5, p = q*vec2(.5,.5*outA); vec3 c = texture(img, u).rgb;
  if (focus > 0.) { float k = focus*smoothstep(.22,.75,length(p*vec2(1.,.62))); vec3 a = vec3(0.); for (int i = 0; i < 14; i++) { float g = float(i)*2.4; a += texture(img, u + vec2(cos(g), sin(g)/outA)*sqrt(float(i)/14.)*.017*k).rgb; } c = mix(c, a/14.*(1.-.45*k), min(1.,k*2.)); }
  float R = streak(p,26.,3.1,.62)*.55 + streak(p+4.,44.,3.8,.6)*.34 + streak(p+9.,75.,4.4,.55)*.2;
  c += rain*R*vec3(.62,.72,.85)*(.35+.6*dot(c,vec3(.33)) + flash*.8);
  if (dust > 0.) for (int i = 0; i < 26; i++) { float k = float(i); vec2 d = vec2(h(vec2(k,1.)),h(vec2(k,2.)))-.5; d.y *= outA; d += .05*vec2(sin(t*.31+k), cos(t*.23+k*1.7)); c += dust*.16*exp(-pow(length(p-d)/(.0016+.0022*h(vec2(k,5.))),2.))*vec3(1.,.93,.8); }
  c = mix(c, vec3(dot(c,vec3(.33)))*vec3(.20,.30,.52) + c*.10, night);
  c = c*(1.+flash*1.5) + flash*vec3(.10,.13,.19);
  c = mix(vec3(dot(c,vec3(.3,.59,.11))), c, 1.05); c = c/(1.+max(vec3(0.),c-.72)*.9);
  c *= 1.-.55*smoothstep(.35,1.08,length(p*vec2(.95,.72)));
  c += (h(floor(gl_FragCoord.xy/px)+fract(t*7.13)*91.)-.5)*.028;
  vec4 x = texture(txt, vec2(u.x, 1.-u.y)); c = mix(c, x.rgb/max(x.a,.001), x.a); o = vec4(c*fade, 1.);
}`;
const wob = (t, s) => Math.sin(t * 1.13 + s) * .5 + Math.sin(t * 1.93 + s * 2.1) * .3 + Math.sin(t * 3.1 + s * 3.7) * .2;

export async function createPlayer(canvas, raw, voice, base, scale = 1) {
  if (raw.format === 'comic') return (await import('./comic.js')).createComic(canvas, raw, voice, base, scale);
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false }); if (!gl) throw new Error('This browser has no WebGL2');
  const W = canvas.width = Math.round(raw.width * scale / 2) * 2, H = canvas.height = Math.round(raw.height * scale / 2) * 2, outA = H / W;
  const prog = (v, f) => { const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const loc = {}; return { p, set(o) { gl.useProgram(p); for (const n in o) { const l = loc[n] ??= gl.getUniformLocation(p, n), v = o[n]; if (l) Array.isArray(v) ? gl['uniform' + v.length + 'fv'](l, v) : gl.uniform1f(l, v); } }, tex(n, u, x) { gl.useProgram(p); gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(gl.getUniformLocation(p, n), u); } }; };
  const A = prog(VS, ART), I = prog(INV, IN), P = prog(VS, POST);
  const vao = data => { const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); return v; };
  const quad = vao([-1, -1, 1, -1, -1, 1, 1, 1]), rows = [], NY = 260; for (let y = 0; y < NY; y++) rows.push(0, y / NY, 1, y / NY, 0, (y + 1) / NY, 1, y / NY, 1, (y + 1) / NY, 0, (y + 1) / NY); const mesh = vao(rows);
  const texture = (src, mip) => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); if (mip) { gl.generateMipmap(gl.TEXTURE_2D); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 16); } return x; };
  const arts = {};
  await Promise.all(Object.entries(raw.art).map(async ([k, a]) => { const im = new Image(); im.src = base + a.src; await im.decode(); arts[k] = { tex: texture(im, true), A: im.width / im.height, maps: texture(drawMaps(a, im.width / im.height)) }; }));
  const target = texture(null); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  const tc = new OffscreenCanvas(W, H), tx = tc.getContext('2d'), tt = texture(tc); let shown = null, sc, caps;
  const api = {
    aspect: s => arts[s.art].A, get scene() { return sc; }, get caps() { return caps; },
    load(r, v) { sc = resolveScene(r, v); caps = captions(v); shown = null; },
    shotAt: t => sc.shots.find(s => t >= s.from && t < s.to) || sc.shots[sc.shots.length - 1],
    camera(s, t) { const c = key(s.camera, t), d = (s.drift ?? .4) * .006, w = c.w; 
      // Never show past the edge of the artwork.
      const A = arts[s.art].A, m = s.sway ? .028 : .012, ww = Math.min(w * (1 + d * .5 * wob(t * .7, 7)), 1 - 2 * m, (1 - 2 * m) / (outA * A)), hx = ww / 2 + m, hy = ww * outA * A / 2 + m, cl = (v, h) => s.open ? v : Math.max(h, Math.min(1 - h, v));
      return { x: cl(c.x + d * w * 2 * wob(t, 1), hx), y: cl(c.y + d * w * 2 * wob(t, 4), hy), w: s.open ? w : ww, sq: Math.max(1, c.sq || 1), rot: (c.rot || 0) + (s.sway ? .010 * s.sway * Math.sin(t * .95) : d * .3 * wob(t * .6, 9)) }; },
    render(t) {
      const s = api.shotAt(t), a = arts[s.art], c = api.camera(s, t);
      let flash = 0; for (const f of sc.flashes) { const d = t - f.t; if (d >= 0 && d < 1) flash += f.a * (Math.exp(-d / .06) + .7 * (d > .13 ? Math.exp(-(d - .13) / .13) : 0)); }
      const L = s.light ? key(s.light, t) : { x: 0, y: 0, r: 1, a: 0 }, cam = [c.x, c.y, c.w], light = [L.x, L.y, L.r, L.a * (s.light ? (s.candle ? .86 + .10 * wob(t * 7, 2) + .06 * wob(t * 17, 5) : .95 + .05 * wob(t * 9, 2)) : 1)], ambient = s.ambient ?? 1;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
      const sw = s.sway || 0;
      A.tex('art', 0, a.tex); A.tex('maps', 1, a.maps); A.set({ cam, rot: c.rot, imgA: a.A, outA, t, water: s.water || 0, sky: s.sky || 0, sway: -.045 * sw * Math.sin(t * 1.25 + .6), par: [(.5 - c.x) * .05 + .010 * sw * Math.sin(t * .8), (.6 - c.y) * .05 + .012 * sw * Math.sin(t * 1.25)], light, ambient, warm: s.candle || 0, sq: [c.sq, 0], open: s.open ? 1 : 0 });
      gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const n = s.inset; if (n) { const drop = key(n.drop, t).v; if (drop < 1) { gl.enable(gl.DEPTH_TEST); I.tex('art', 0, arts[n.art].tex); I.set({ rect: n.rect, cam, rot: c.rot, imgA: a.A, outA, light, ambient, warm: s.candle || 0, cuts: key(n.cuts, t).v, roll: key(n.roll, t).v, drop }); gl.bindVertexArray(mesh); gl.drawArrays(gl.TRIANGLES, 0, NY * 6); gl.disable(gl.DEPTH_TEST); } }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); caption(t);
      P.tex('img', 0, target); P.tex('txt', 1, tt); P.set({ night: s.night ? key(s.night, t).v : 0, t, flash, rain: s.rain || 0, fade: sc.fades.length ? key(sc.fades, t).v : 1, outA, focus: s.focus || 0, dust: s.dust || 0, px: W / 540 });
      gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
  function caption(t) {
    const c = caps.find(c => t >= c.from && t < c.to), k = c ? Math.min(1, (t - c.from) / .14) : 0, L = sc.labels.filter(l => t >= l.from && t < l.to), id = (c ? c.text + (k < 1 ? k : '') : '') + '~' + L.map(l => l.text).join('~'); if (id === shown) return; shown = id;
    tx.clearRect(0, 0, W, H);
    if (c) { const z = W * .068, e = 1 - (1 - k) ** 3; tx.font = `600 ${z}px Georgia, serif`; tx.textAlign = 'center'; tx.textBaseline = 'middle';
      const wrap = max => { const o = []; let l = ''; for (const w of c.text.split(' ')) { const n = l ? l + ' ' + w : w; if (tx.measureText(n).width > max && l) { o.push(l); l = w; } else l = n; } o.push(l); return o; };
      // Fewest lines that fit, then as even as possible, so no word is left alone.
      let lines = wrap(W * .8); if (lines.length > 1) for (let m = W * .78; m > W * .2; m -= W * .02) { const x = wrap(m); if (x.length > lines.length) break; lines = x; }
      tx.globalAlpha = e; tx.shadowColor = 'rgba(0,0,0,.9)'; tx.shadowBlur = z * .35; tx.lineJoin = 'round'; tx.strokeStyle = 'rgba(0,0,0,.75)'; tx.lineWidth = z * .13; tx.fillStyle = '#fbf3e2';
      lines.forEach((s, i) => { const y = H * .735 + (i - (lines.length - 1) / 2) * z * 1.22 + (1 - e) * z * .3; tx.strokeText(s, W / 2, y); tx.fillText(s, W / 2, y); }); tx.globalAlpha = 1; tx.shadowBlur = 0; }
    for (const l of L) { const z = W * (l.size || .1); tx.font = `700 ${z}px Georgia, serif`; tx.textAlign = 'center'; tx.textBaseline = 'middle'; tx.shadowColor = 'rgba(0,0,0,.9)'; tx.shadowBlur = z * .3; tx.fillStyle = '#fbf3e2'; tx.fillText(l.text, W / 2, H * (l.y || .2)); tx.shadowBlur = 0; }
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tt); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
  api.load(raw, voice); return api;
}
// Hand-drawn regions become soft maps: red = depth, green = moving water, blue = moving sky.
function drawMaps(a, A) {
  const W = 768, H = Math.round(W / A), sx = W / a.space[0], sy = H / a.space[1], ch = { depth: 0, water: 1, sky: 2 }, out = new ImageData(W, H), d = out.data;
  for (let i = 0; i < d.length; i += 4) { d[i] = 64; d[i + 3] = 255; }
  for (const m of a.maps) { const c = new OffscreenCanvas(W, H), x = c.getContext('2d'); x.filter = `blur(${m.blur * sx}px)`; x.fillStyle = '#fff'; x.beginPath(); m.poly.forEach(([X, Y], i) => x[i ? 'lineTo' : 'moveTo'](X * sx, Y * sy)); x.fill(); const s = x.getImageData(0, 0, W, H).data, k = ch[m.ch]; for (let i = 0; i < d.length; i += 4) d[i + k] += (m.v * 255 - d[i + k]) * s[i + 3] / 255; }
  const c = new OffscreenCanvas(W, H); c.getContext('2d').putImageData(out, 0, 0); return c;
}
