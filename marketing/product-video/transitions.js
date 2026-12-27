// Transitions between two full-frame layers. Call: T.whip(ctx, A, B, p, opts) with p in 0..1 LINEAR (each one eases itself).
// A and B are canvases from K.layer(ctx, 'a', draw). Put this file next to your scene.
import { clamp, lerp, seg, ease, hash, noise, box, circle, blit, at, alpha, bg, fill, zoomLerp, layer, rng, trace, TAU } from 'kit';
const V = { lin: x => x };

/** straight cut at the middle: the honest default. Put p=.5 on the beat */
export const cut = (c, A, B, p) => blit(c, p < .5 ? A : B);

/** whip pan: both shots ride one strip, smeared by real speed. dir: [1,0] left, [0,1] up. 8-12 frames */
export function whip(c, A, B, p, { dir = [1, 0], n = 28 } = {}) {
  const e = x => ease.inOut(x), q = e(p), v = Math.abs(e(clamp(p + .035)) - e(clamp(p - .035))), [dx, dy] = dir;
  const strip = o => { blit(c, A, -dx * o * c.W, -dy * o * c.H); blit(c, B, dx * (1 - o) * c.W, dy * (1 - o) * c.H); };
  strip(q); if (v > .02) for (let i = 1; i < n; i++) { c.globalAlpha = 1 / (i + 1); strip(clamp(q + (i / n - .5) * v)); } c.globalAlpha = 1;
}
/** push into a point of A until it fills the frame, then B is already there, still moving in the same direction, and settles. at: [x,y] = the thing clicked or named */
export function zoomThrough(c, A, B, p, { at: [x, y] = [c.W / 2, c.H / 2], z = 14 } = {}) {
  const q = ease.inOut(p), za = zoomLerp(1, z, q), zb = zoomLerp(1.9, 1, seg(p, .4, 1, ease.out)), cx = lerp(x, c.W / 2, q), cy = lerp(y, c.H / 2, q);
  const put = (img, k, ox, oy, a) => { c.save(); c.globalAlpha = a; c.translate(cx, cy); c.scale(k, k); c.translate(-ox, -oy); blit(c, img); c.restore(); };
  for (let i = 0; i < 6; i++) put(A, za * (1 + i * .02 * Math.sin(Math.PI * p)), x, y, 1 / (i + 1));
  const b = seg(p, .4, .56, ease.sine); if (b > 0) { c.save(); c.globalAlpha = b; c.translate(c.W / 2, c.H / 2); c.scale(zb, zb); c.translate(-c.W / 2, -c.H / 2); blit(c, B); c.restore(); }
}
/** a coloured shape grows from a point, covers the frame, then opens on B. The recurring brand dot is the best shape */
export function dotWipe(c, A, B, p, { at: [x, y] = [c.W / 2, c.H / 2], color = '#ff4d3a', hold = 0 } = {}) {
  const R = Math.hypot(Math.max(x, c.W - x), Math.max(y, c.H - y)) + 4, m = .5 + hold / 2; blit(c, p < .5 ? A : B);
  if (p < .5) { circle(c, x, y, R * ease.in(p / .5)); fill(c, color); } else { const r = R * ease.out(clamp((p - m) / (1 - m))); c.beginPath(); c.rect(0, 0, c.W, c.H); c.arc(x, y, r, 0, TAU, true); fill(c, color); }
}
/** B appears inside a growing shape. shape: 'circle' or any (ctx, r) path centred on 0,0 */
export function iris(c, A, B, p, { at: [x, y] = [c.W / 2, c.H / 2], shape = 'circle', rot = 0 } = {}) {
  blit(c, A); const R = Math.hypot(Math.max(x, c.W - x), Math.max(y, c.H - y)) * 1.05, r = R * ease.inOut(p); c.save(); c.translate(x, y); c.rotate(rot * p); c.beginPath(); shape === 'circle' ? c.arc(0, 0, r, 0, TAU) : shape(c, r * 1.6); c.rotate(-rot * p); c.translate(-x, -y); c.clip(); blit(c, B); c.restore();
}
/** coloured bars sweep across, staggered: graphic, poster-like */
export function bars(c, A, B, p, { n = 5, colors = ['#111111'], vertical = false, stagger = .06 } = {}) {
  blit(c, A); const L = vertical ? c.H : c.W, S = (vertical ? c.W : c.H) / n;
  for (let i = 0; i < n; i++) { const d = i * stagger, k = 1 - (n - 1) * stagger, q = clamp((p - d) / k), a = ease.inOut(clamp(q * 1.35)) * L, b = ease.inOut(clamp(q * 1.35 - .35)) * L;
    c.save(); c.beginPath(); vertical ? c.rect(i * S, 0, S + 1, b) : c.rect(0, i * S, b, S + 1); c.clip(); blit(c, B); c.restore(); c.fillStyle = colors[i % colors.length]; vertical ? c.fillRect(i * S, b, S + 1, a - b) : c.fillRect(b, i * S, a - b, S + 1); }
}
/** one rounded rectangle becomes another: button -> screen, card -> phone. Content cross-changes while it is small in motion.
    from/to: {x,y,w,h,r,color}; inside(ctx, which, alpha) draws each state's content in the live rectangle's coordinates */
export function morphBox(c, p, from, to, inside) {
  const q = ease.inOut(p), k = f => lerp(from[f], to[f], q), x = k('x'), y = k('y'), w = k('w'), h = k('h'), A = rgbMix(from.color, to.color, q); box(c, x, y, w, h, k('r')); fill(c, A);
  if (inside) { c.save(); box(c, x, y, w, h, k('r')); c.clip(); const oa = 1 - seg(p, 0, .35, V.lin), ob = seg(p, .6, 1, V.lin);
    if (oa > 0) { c.save(); c.translate(x + w / 2, y + h / 2); c.scale(h / from.h, h / from.h); c.translate(-from.w / 2, -from.h / 2); c.globalAlpha = oa; inside(c, 0); c.restore(); }
    if (ob > 0) { c.save(); c.translate(x, y); c.scale(w / to.w, w / to.w); c.globalAlpha = ob; inside(c, 1); c.restore(); } c.restore(); }
  return { x, y, w, h };
}
const rgbMix = (a, b, p) => { const h = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), A = h(a), B = h(b); return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], p))).join(',')})`; };
/** many pieces collapse into one mark, or burst out of it. Draw each piece yourself: draw(ctx, i, {x,y,s,r,p}) */
export function gather(c, p, items, { to = [c.W / 2, c.H / 2], spin = 1.4, stagger = .25 } = {}, draw) {
  items.forEach((it, i) => { const q = ease.inOut(clamp((p - hash(i, 3) * stagger) / (1 - stagger))), dx = it.x - to[0], dy = it.y - to[1], R = Math.hypot(dx, dy) * (1 - q), a = Math.atan2(dy, dx) + spin * q; draw(c, i, { x: to[0] + Math.cos(a) * R, y: to[1] + Math.sin(a) * R, s: lerp(1, .12, q), r: spin * q * (hash(i, 8) - .5), p: q }); });
}
/** signal breaks for 5-8 frames: slices slide, channels split, blocks flash */
export function glitch(c, A, B, p, { seed = 1, fps = 24, dur = .3 } = {}) {
  const f = Math.floor(p * dur * fps), I = Math.sin(Math.PI * p), src = hash(f, seed) < p ? B : A; blit(c, src);
  const X = layer(c, 'gl', g => { blit(g, src); g.globalCompositeOperation = 'multiply'; bg(g, '#ff0040'); }), Y = layer(c, 'gl2', g => { blit(g, src); g.globalCompositeOperation = 'multiply'; bg(g, '#00ffd0'); });
  c.save(); bg(c, '#000000'); c.globalCompositeOperation = 'lighter'; blit(c, X, -22 * I, 0); blit(c, Y, 22 * I, 0); c.restore();
  const s = c.canvas.width / c.W; for (let i = 0; i < 16; i++) { if (hash(i + f * 31, seed) > I * .8) continue; const y = hash(i + f * 17, 2) * c.H, h = 8 + hash(i + f * 7, 3) * 90, o = (hash(i + f * 3, 4) - .5) * 420 * I, im = hash(i + f, 5) < .5 ? A : B; c.drawImage(im, 0, y * s, im.width, h * s, o, y, c.W, h); }
}
/** torn paper sheet pulled across. Pairs with paper and collage looks; quantise p on twos */
export function tear(c, A, B, p, { color = '#fbf6ea', seed = 5 } = {}) {
  blit(c, A); const q = ease.inOut(p), x0 = lerp(-160, c.W + 160, q), e = (o, s) => { const P = [[-400, -40]]; for (let y = -40; y <= c.H + 40; y += 14) P.push([x0 + o + noise(y / 60, 0, s) * 46 + (hash(y, s) - .5) * 16, y]); P.push([-400, c.H + 40]); return P; };
  c.save(); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 30; c.shadowOffsetX = 12; trace(c, e(26, seed + 1), true); fill(c, color); c.restore(); c.save(); trace(c, e(0, seed), true); c.clip(); blit(c, B); c.restore();
}
/** ink or paint spreads through noise: painterly dissolve with a wet edge. Bakes a threshold map once */
const maps = new Map();
export function inkBleed(c, A, B, p, { edge = '#1b2440', seed = 2, cells = 5 } = {}) {
  let m = maps.get(seed); if (!m) { m = new Float32Array(480 * 270); let lo = 9, hi = -9; for (let y = 0; y < 270; y++) for (let x = 0; x < 480; x++) { const v = noise(x / 480 * cells * 1.7, y / 270 * cells, seed) + .5 * noise(x / 40, y / 40, seed + 1) + .22 * noise(x / 12, y / 12, seed + 2); m[y * 480 + x] = v; lo = Math.min(lo, v); hi = Math.max(hi, v); } for (let i = 0; i < m.length; i++) m[i] = (m[i] - lo) / (hi - lo); maps.set(seed, m); }
  const mk = (o, soft) => { const k = document.createElement('canvas'); k.width = 480; k.height = 270; const g = k.getContext('2d'), d = g.createImageData(480, 270), th = lerp(-.12, 1.12, ease.sine(p)) + o; for (let i = 0; i < m.length; i++) d.data[i * 4 + 3] = 255 * clamp((th - m[i]) / soft + .5); g.putImageData(d, 0, 0); return k; };
  blit(c, A); const wet = mk(.05, .05), inn = mk(0, .02); blit(c, layer(c, 'ink', g => { blit(g, wet); g.globalCompositeOperation = 'source-in'; bg(g, edge); })); blit(c, layer(c, 'ink2', g => { blit(g, inn); g.globalCompositeOperation = 'source-in'; blit(g, B); }));
}
/** crossfade, only for time passing or a dream; under .5 s it reads as a slide deck */
export function dissolve(c, A, B, p) { blit(c, A); c.globalAlpha = ease.sine(p); blit(c, B); c.globalAlpha = 1; }
/** dip to a colour: end of chapter (black), memory or impact (white) */
export function dip(c, A, B, p, { color = '#000000' } = {}) { blit(c, p < .5 ? A : B); c.fillStyle = alpha(color, 1 - Math.abs(p - .5) * 2.4); c.fillRect(0, 0, c.W, c.H); }
/** hit frame: white for 1-2 frames then a fast decay. At most 3 per film, never more than 3 flashes in a second */
export function flash(c, A, B, p, { color = '#ffffff' } = {}) { blit(c, p < .15 ? A : B); if (p >= .15) { c.fillStyle = alpha(color, (1 - (p - .15) / .85) ** 2.2); c.fillRect(0, 0, c.W, c.H); } }
/** page turns around the left spine */
export function page(c, A, B, p, { back = '#efe6d2' } = {}) {
  const q = ease.sine(p), th = q * Math.PI / 2, w = Math.cos(th) * c.W; blit(c, B); c.fillStyle = `rgba(0,0,0,${.45 * (1 - q)})`; c.fillRect(0, 0, c.W, c.H); if (w <= 0) return;
  const N = 48, s = c.canvas.width / c.W; for (let i = 0; i < N; i++) { const u0 = i / N, u1 = (i + 1) / N, lift = Math.sin(th) * .16, X = u => w * u, k = u => 1 + lift * u * u * 1.2, h = c.H * k((u0 + u1) / 2); c.drawImage(A, u0 * A.width, 0, A.width / N, A.height, X(u0), (c.H - h) / 2, X(u1) - X(u0) + 1, h); }
  const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(0,0,0,.35)'); g.addColorStop(.25, 'rgba(0,0,0,0)'); g.addColorStop(.8, `rgba(255,255,255,${.25 * Math.sin(th)})`); g.addColorStop(1, `rgba(0,0,0,${.3 * Math.sin(th)})`); c.fillStyle = g; c.fillRect(0, 0, w, c.H);
}
/** resolution collapses then rebuilds: retro games */
export function pixelate(c, A, B, p, { max = 60 } = {}) { const q = 1 - Math.abs(p - .5) * 2, n = Math.max(1, Math.round(lerp(1, max, ease.sine(q)) / 6) * 6), im = p < .5 ? A : B, k = document.createElement('canvas'); k.width = Math.ceil(c.W / n); k.height = Math.ceil(c.H / n); const g = k.getContext('2d'); g.imageSmoothingEnabled = true; g.drawImage(im, 0, 0, k.width, k.height); c.save(); c.imageSmoothingEnabled = false; c.drawImage(k, 0, 0, k.width * n, k.height * n); c.restore(); }
