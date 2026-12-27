// Play a capture made by capture.mjs inside a scene. Frame-accurate, works with --blur and parallel workers.
//   setup:  F = await footage('/captures/search')          render: await F.draw(ctx, clipTime, { x, y, w, r: 18, focus, zoom, cursor: 1.6 });
import * as K from './kit.js';
export async function footage(dir, { cache = 8 } = {}) {
  const M = await (await fetch(dir + '/meta.json')).json(), mem = new Map(), pad = i => String(i).padStart(5, '0');
  const get = i => { i = K.clamp(i, 0, M.frames - 1); if (!mem.has(i)) { mem.set(i, fetch(`${dir}/${pad(i)}.${M.ext}`).then(r => r.blob()).then(createImageBitmap)); if (mem.size > cache) { const k = mem.keys().next().value; mem.get(k).then(b => b.close()); mem.delete(k); } } return mem.get(i); };
  const at = t => K.clamp(Math.floor(t * M.fps + 1e-6), 0, M.frames - 1), W = M.width, H = M.height;
  const cur = t => { const f = K.clamp(t * M.fps, 0, M.frames - 1), i = Math.floor(f), a = M.cursor[i], b = M.cursor[Math.min(i + 1, M.frames - 1)], p = f - i; return { x: K.lerp(a[0], b[0], p), y: K.lerp(a[1], b[1], p), down: a[2] }; };
  const F = { meta: M, duration: M.duration, events: M.events, get: t => get(at(t)), cursor: cur,
    mark: (name, n = 0) => M.events.filter(e => e.name === name)[n], clicks: M.events.filter(e => e.type === 'click'),
    // Which part of the UI is visible. focus {x,y} in CSS px, zoom 1 = whole window. Never shows outside the capture.
    view({ focus, zoom = 1, aspect = W / H } = {}) { let vw = W / zoom, vh = vw / aspect; if (vh > H) { vh = H; vw = vh * aspect; } const f = focus ?? { x: W / 2, y: H / 2 }; return { x: K.clamp(f.x - vw / 2, 0, W - vw), y: K.clamp(f.y - vh / 2, 0, H - vh), w: vw, h: vh }; },
    async draw(ctx, t, { x, y, w, h, r = 16, focus, zoom = 1, cursor = 1.5, shade = .35, ripple = '#ffffff', border = 'rgba(0,0,0,.12)', overlay } = {}) {
      h ??= w * H / W; const v = F.view({ focus, zoom, aspect: w / h }), im = await F.get(t), d = M.dpr, s = w / v.w;
      if (shade) { ctx.save(); K.shadow(ctx, 70, shade, 34); K.box(ctx, x, y, w, h, r); K.fill(ctx, '#101010'); ctx.restore(); }
      ctx.save(); K.box(ctx, x, y, w, h, r); ctx.clip(); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(im, v.x * d, v.y * d, v.w * d, v.h * d, x, y, w, h);
      ctx.translate(x, y); ctx.scale(s, s); ctx.translate(-v.x, -v.y); if (overlay) overlay(ctx, s);           // overlay draws in the app's own CSS px
      if (cursor) { const c = cur(t); for (const e of F.clicks) { const p = (t - e.t) / .45; if (p > 0 && p < 1) { K.circle(ctx, e.x, e.y, (6 + 26 * K.ease.out(p)) * cursor / s); ctx.strokeStyle = K.alpha(ripple, (1 - p) * .9); ctx.lineWidth = 3 * (1 - p) * cursor / s; ctx.stroke(); } } pointer(ctx, c.x, c.y, cursor / s * (c.down ? .86 : 1)); }
      ctx.restore(); if (border) { K.box(ctx, x + .5, y + .5, w - 1, h - 1, r); ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke(); }
      return { view: v, scale: s, toScreen: p => ({ x: x + (p.x - v.x) * s, y: y + (p.y - v.y) * s, w: p.w && p.w * s, h: p.h && p.h * s }) };
    } };
  return F;
}
// macOS-like arrow, tip at x,y
export function pointer(ctx, x, y, s = 1) { ctx.save(); ctx.translate(x, y); ctx.scale(s, s); const p = new Path2D('M0 0V22.5L5.4 17.6 9 26 12.9 24.3 9.4 16.2H16.6Z'); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 5 * ctx.getTransform().a; ctx.shadowOffsetY = 2 * ctx.getTransform().a; ctx.lineJoin = 'round'; ctx.lineWidth = 2.6; ctx.strokeStyle = '#fff'; ctx.stroke(p); ctx.shadowColor = 'transparent'; ctx.fillStyle = '#0b0b0c'; ctx.fill(p); ctx.restore(); }
