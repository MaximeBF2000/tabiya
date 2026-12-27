// Deterministic drawing kit. Everything is a pure function of time t (seconds): no Math.random, no Date, no CSS animation.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, p) => a + (b - a) * p;
export const TAU = Math.PI * 2;

// cubic-bezier solver, so easings match CSS values
export function bezier(x1, y1, x2, y2) {
  const f = (a, b, u) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  return x => { if (x <= 0) return 0; if (x >= 1) return 1; let lo = 0, hi = 1, u = x; for (let i = 0; i < 24; i++) { f(x1, x2, u) < x ? lo = u : hi = u; u = (lo + hi) / 2; } return f(y1, y2, u); };
}
export const ease = {
  linear: x => clamp(x),
  out: bezier(.16, 1, .3, 1),        // arrivals: text, cards, logos
  outSoft: bezier(.22, 1, .36, 1),   // calmer arrival
  inOut: bezier(.76, 0, .24, 1),     // camera and long travel
  in: bezier(.7, 0, .84, 0),         // exits
  back: bezier(.34, 1.56, .64, 1),   // one playful pop
  sine: x => .5 - Math.cos(Math.PI * clamp(x)) / 2,
  smoother: x => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); },
};
/** progress 0..1 of t between a and b, eased */
export const seg = (t, a, b, e = ease.out) => e(clamp((t - a) / (b - a)));
/** 0 -> 1 -> 0 : enters over `i` s at a, leaves over `o` s before b */
export const inOut = (t, a, b, i = .4, o = .2) => Math.min(seg(t, a, a + i), 1 - seg(t, b - o, b, ease.in));
/** closed-form damped spring 0 -> 1. zeta 1 = no bounce, .75 = premium, .5 = playful */
export function spring(t, { freq = 2.4, zeta = .75 } = {}) {
  if (t <= 0) return 0; const w = TAU * freq;
  if (zeta >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
  const d = w * Math.sqrt(1 - zeta * zeta); return 1 - Math.exp(-zeta * w * t) * (Math.cos(d * t) + zeta * w / d * Math.sin(d * t));
}
/** animate "on twos": hold each drawing. fps 12 = twos, 8 = threes at 24 fps */
export const onTwos = (t, fps = 12) => Math.floor(t * fps + 1e-6) / fps;
/** keyframes [[t, value, easeToHere], ...] ; values are numbers or arrays */
export function keys(t, ks) {
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (t < ks[i][0]) { const p = seg(t, ks[i - 1][0], ks[i][0], ks[i][2] ?? ease.inOut), a = ks[i - 1][1], b = ks[i][1]; return Array.isArray(a) ? a.map((x, j) => lerp(x, b[j], p)) : lerp(a, b, p); }
  return ks[ks.length - 1][1];
}

export const hash = (n, s = 0) => { let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((s | 0) + 0x7f4a7c15, 0xc2b2ae35); x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; return (x >>> 0) / 4294967296; };
export function rng(seed = 1) { let a = seed >>> 0; return () => { a = a + 0x6d2b79f5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
export function noise(x, y = 0, seed = 0) { // smooth value noise, -1..1
  const X = Math.floor(x), Y = Math.floor(y), u = ease.sine(x - X), v = ease.sine(y - Y), h = (i, j) => hash(X + i + (Y + j) * 7919, seed) * 2 - 1;
  return lerp(lerp(h(0, 0), h(1, 0), u), lerp(h(0, 1), h(1, 1), u), v);
}
export const fbm = (x, y, o = 4, s = 0) => { let r = 0, a = .5; for (let i = 0; i < o; i++) { r += a * noise(x, y, s + i); x *= 2.03; y *= 2.03; a *= .5; } return r; };

// ---------- colour
export const rgb = h => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
export const mix = (a, b, p) => { const A = rgb(a), B = rgb(b); return '#' + A.map((x, i) => Math.round(lerp(x, B[i], clamp(p))).toString(16).padStart(2, '0')).join(''); };
export const alpha = (h, a) => `rgba(${rgb(h).join(',')},${clamp(a)})`;

// ---------- layers
const pool = new Map();
/** offscreen canvas with the same size and transform as ctx, cleared; reuse by key */
export function layer(ctx, key, draw) {
  let c = pool.get(key); const { width: w, height: h } = ctx.canvas;
  if (!c || c.width !== w || c.height !== h) { c = document.createElement('canvas'); c.width = w; c.height = h; pool.set(key, c); }
  const g = c.getContext('2d'); g.resetTransform(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, w, h);
  const s = w / ctx.W; g.W = ctx.W; g.H = ctx.H; g.setTransform(s, 0, 0, s, 0, 0); g.save(); draw(g); g.restore(); return c;
}
/** static art, painted once per key (textures, painted skies) in its own w x h pixels */
export function baked(key, w, h, draw) { let c = pool.get('b:' + key); if (!c) { c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.W = w; g.H = h; draw(g); pool.set('b:' + key, c); } return c; }
/** draw a full-frame layer in design coordinates */
export const blit = (ctx, img, x = 0, y = 0, w = ctx.W, h = ctx.H) => ctx.drawImage(img, x, y, w, h);
export const at = (ctx, x, y, { s = 1, sx = s, sy = s, r = 0, a = 1 } = {}, draw) => { ctx.save(); ctx.translate(x, y); ctx.rotate(r); ctx.scale(sx, sy); ctx.globalAlpha *= clamp(a); draw(ctx); ctx.restore(); };
/** camera: look at (x,y) with zoom z. Interpolate zoom in log space so a push feels constant */
export const camera = (ctx, { x, y, z = 1, r = 0 }, draw) => { ctx.save(); ctx.translate(ctx.W / 2, ctx.H / 2); ctx.rotate(r); ctx.scale(z, z); ctx.translate(-x, -y); draw(ctx); ctx.restore(); };
export const zoomLerp = (a, b, p) => Math.exp(lerp(Math.log(a), Math.log(b), p));

// ---------- shapes
export const box = (ctx, x, y, w, h, r = 0) => { ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.max(0, Math.min(r, w / 2, h / 2))); };
export const circle = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, TAU); };
export const fill = (ctx, c) => { ctx.fillStyle = c; ctx.fill(); };
export const bg = (ctx, c) => { ctx.fillStyle = c; ctx.fillRect(0, 0, ctx.W, ctx.H); };
/** soft layered shadow for UI cards */
export function shadow(ctx, blur, a, y = blur * .4, c = '#0b1020') { const k = ctx.getTransform().a; ctx.shadowColor = alpha(c, a); ctx.shadowBlur = blur * k; ctx.shadowOffsetY = y * k; }
export const noShadow = ctx => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };

// ---------- lines that look drawn
/** wobble a polyline. `frame` picks the drawing: change it 6-8 times per second for line boil */
export function rough(pts, { amp = 2, step = 14, seed = 1, frame = 0 } = {}) {
  const out = []; let d = 0;
  for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) { const p = k / n, q = (d + L * p) / 46; out.push([lerp(ax, bx, p) + noise(q, frame * 13.7, seed) * amp, lerp(ay, by, p) + noise(q, frame * 13.7, seed + 91) * amp]); } d += L; }
  return out;
}
export const arcPts = (x, y, rx, ry = rx, a = 0, b = TAU, n = 48) => Array.from({ length: n + 1 }, (_, i) => { const q = lerp(a, b, i / n); return [x + Math.cos(q) * rx, y + Math.sin(q) * ry]; });
export const trace = (ctx, pts, close) => { ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); if (close) ctx.closePath(); };
/** stroke the first p (0..1) of a polyline, with pressure: thin at both ends */
export function ink(ctx, pts, { p = 1, w = 4, color = '#111', taper = .6, seed = 1 } = {}) {
  if (p <= 0 || pts.length < 2) return; const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const T = L[L.length - 1], end = T * p; ctx.strokeStyle = color; ctx.lineCap = 'round';
  for (let i = 1; i < pts.length && L[i - 1] < end; i++) { const k = Math.min(1, (end - L[i - 1]) / (L[i] - L[i - 1] || 1)), u = L[i] / T, pr = lerp(1, Math.sin(Math.PI * clamp(u, .02, .98)) ** .5, taper) * (1 + .18 * noise(i / 3, 0, seed));
    ctx.lineWidth = Math.max(.3, w * pr); ctx.beginPath(); ctx.moveTo(...pts[i - 1]); ctx.lineTo(lerp(pts[i - 1][0], pts[i][0], k), lerp(pts[i - 1][1], pts[i][1], k)); ctx.stroke(); }
}
/** hatch a closed region with pencil or crayon strokes */
export function hatch(ctx, pts, { color = '#333', gap = 9, w = 2, angle = -.7, amp = 2, seed = 1, frame = 0, a = .8 } = {}) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, R = Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy) + 10;
  ctx.save(); trace(ctx, pts, true); ctx.clip(); ctx.translate(cx, cy); ctx.rotate(angle); ctx.globalAlpha *= a;
  for (let y = -R, i = 0; y < R; y += gap * (.7 + .6 * hash(i, seed)), i++) ink(ctx, rough([[-R, y], [R, y]], { amp, step: 30, seed: seed + i, frame }), { w: w * (.7 + .6 * hash(i, seed + 5)), color, taper: 0, seed: i });
  ctx.restore();
}
/** draw an SVG path on, 0..1 */
const lens = new Map();
export function drawPath(ctx, d, p, { w = 4, color = '#111' } = {}) { if (p <= 0) return; let L = lens.get(d); if (L == null) { const e = document.createElementNS('http://www.w3.org/2000/svg', 'path'); e.setAttribute('d', d); L = e.getTotalLength(); lens.set(d, L); } ctx.save(); ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineCap = ctx.lineJoin = 'round'; ctx.setLineDash([L * clamp(p), L * 2]); ctx.stroke(new Path2D(d)); ctx.restore(); }

// ---------- text
// Names are quoted here: canvas silently ignores the WHOLE font when an unquoted name holds a digit ("Baloo 2").
const quoted = f => f.split(',').map(s => s.trim()).map(s => /^(serif|sans-serif|monospace|cursive|system-ui)$|^["']/.test(s) ? s : `"${s}"`).join(', ');
export const font = (ctx, size, { weight = 700, family = 'Inter, system-ui', track = 0, italic = false, stretch } = {}) => { ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${quoted(family)}`; ctx.letterSpacing = `${track * size}px`; ctx.textBaseline = 'alphabetic'; if (stretch) ctx.fontStretch = stretch; };
/** measured words of a line, so late words never push earlier ones */
export function wordsOf(ctx, line, x, y, align = 'left') { const sp = ctx.measureText(' ').width, ws = line.split(' ').map(w => ({ w, width: ctx.measureText(w).width })), W = ws.reduce((a, b) => a + b.width, 0) + sp * (ws.length - 1); let cx = align === 'center' ? x - W / 2 : align === 'right' ? x - W : x; return ws.map(o => { const r = { ...o, x: cx, y }; cx += o.width + sp; return r; }); }
export function lettersOf(ctx, s, x, y, align = 'left') { const W = ctx.measureText(s).width, x0 = align === 'center' ? x - W / 2 : x; return [...s].map((c, i) => ({ w: c, x: x0 + ctx.measureText(s.slice(0, i)).width, y, width: ctx.measureText(c).width })); }
/** words rise from behind a mask, one after the other. colors: {word: color} */
export function riseWords(ctx, t, line, x, y, { size, t0 = 0, stagger = .07, dur = .55, color = '#111', colors = {}, align = 'left', out, ...f } = {}) {
  font(ctx, size, f); wordsOf(ctx, line, x, y, align).forEach((o, i) => { const p = seg(t, t0 + i * stagger, t0 + i * stagger + dur), q = out == null ? 0 : seg(t, out + i * .02, out + i * .02 + .25, ease.in); if (p <= 0 || q >= 1) return;
    ctx.save(); ctx.beginPath(); ctx.rect(o.x - size * .1, y - size * 1.02, o.width + size * .2, size * 1.32); ctx.clip(); ctx.fillStyle = colors[o.w] ?? color; ctx.fillText(o.w, o.x, y + (1 - p) * size * 1.15 - q * size * 1.25); ctx.restore(); });
}

// ---------- finish
/** film grain; new pattern every drawing */
export function grain(ctx, t, a = .06, fps = 12) {
  const f = Math.floor(t * fps) % 8, c = baked('grain' + f, 512, 512, g => { const d = g.createImageData(512, 512), r = rng(f + 3); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = r() * 255; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); });
  ctx.save(); ctx.globalAlpha = a; ctx.globalCompositeOperation = 'overlay'; for (let x = 0; x < ctx.W; x += 512) for (let y = 0; y < ctx.H; y += 512) ctx.drawImage(c, x, y); ctx.restore();
}
export function vignette(ctx, a = .25, c = '#000000') { const { W, H } = ctx, g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .4, W / 2, H / 2, Math.hypot(W, H) * .56); g.addColorStop(0, alpha(c, 0)); g.addColorStop(1, alpha(c, a)); ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore(); }
/** paper: fibres and stains, multiply over a flat colour */
export function paper(ctx, color = '#f3ecdc', a = .5) { bg(ctx, color); const c = baked('paper', 960, 540, g => { const d = g.createImageData(960, 540), r = rng(9); for (let y = 0; y < 540; y++) for (let x = 0; x < 960; x++) { const n = 228 + fbm(x / 90, y / 90, 3, 4) * 26 + (r() - .5) * 22 + noise(x / 2, y / 14, 7) * 7, i = (y * 960 + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = n; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); }); ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = a; blit(ctx, c); ctx.restore(); }
