// Tabiya launch film. One idea: you lose a queen, you see why, and your pawn walks the e-file until it earns a new one.
// Three layers: petrol backdrop -> the app, warped onto the square that is open -> the Blender board (blender/frames), whose square is a hole.
const F = 'Schibsted Grotesk', CREAM = '#f6ecd6', ORANGE = '#ff6a35', DEEP = '#10272f', PETROL = '#1d4450', SLAB = '#17353f';
const TILE = { e3: '#4b909f', e4: '#e4e4da', e5: '#4b909f', e6: '#e4e4da', e7: '#4b909f' };
const APP = { e3: 'coach', e4: 'bots', e5: 'review', e6: 'puzzle', e7: 'tutor' };
// film time -> time in each capture, so the moves land on the music (120 BPM)
const MAP = {
  coach: [[8, .3], [10, .33], [10.5, .84], [11, 1.34], [11.5, 1.62], [14, 4.2], [15.5, 6.0], [16.75, 7.72], [17.4, 8.68], [19, 10.2]],
  bots: [[18.9, 0], [20, .35], [23, 3.4], [24, 3.65]],
  review: [[23.9, 1.7], [25, 1.72], [26, 1.98], [26.5, 2.68], [27, 3.38], [27.5, 4.08], [28, 4.78], [30, 6.5]],
  puzzle: [[29.9, .42], [31, .45], [31.5, .94], [33, 2.41], [35, 4.4]],
  tutor: [[34.9, .2], [36, .5], [38, 1.8], [39, 2.7], [40, 3.5]],
};
// the camera inside the app: [film time, zoom, focus x, focus y] in the app's own pixels (1280 x 720)
const CAM = {
  coach: [[10.05, 1, 640, 360], [10.7, 1.24, 770, 350], [11.45, 1.24, 770, 350], [12.1, 2.25, 1082, 250], [13.9, 2.32, 1082, 256], [14.65, 1.66, 560, 498], [17.2, 1.72, 552, 500], [18, 1, 640, 360]],
  bots: [[20.05, 1, 640, 360], [20.8, 1.5, 560, 330], [22.3, 1.58, 560, 400], [23, 1, 640, 360]],
  review: [[25.05, 1, 640, 360], [25.8, 1.24, 772, 268], [28.2, 1.3, 772, 262], [29, 1, 640, 360]],
  puzzle: [[31.05, 1, 640, 360], [31.7, 1.24, 772, 268], [33.3, 1.26, 772, 262], [34, 1, 640, 360]],
  tutor: [[36.05, 1, 640, 360], [36.7, 1.25, 738, 290], [38.2, 1.27, 738, 320], [39, 1, 640, 360]],
};
// captions on the slab: [in, out, text, words in orange]
const CAPS = [
  [11.6, 14.05, 'It stops you before the blunder.', ['before']], [14.55, 17.4, 'Then it acts out why.', ['why.']],
  [20.35, 22.45, '14 opponents, from 300 to 3200.', ['300', '3200.']], [25.35, 28.45, 'Every game, explained move by move.', ['explained']],
  [31.35, 33.45, '668,570 puzzles, all offline.', ['668,570']], [36.35, 38.45, 'Know what to fix first.', ['first.']],
];
const line = (ks, t) => { if (t <= ks[0][0]) return ks[0][1]; for (let i = 1; i < ks.length; i++) if (t < ks[i][0]) { const [a, x] = ks[i - 1], [b, y] = ks[i]; return x + (y - x) * (t - a) / (b - a); } return ks[ks.length - 1][1]; };
let FT, T, icon, foot; const mem = new Map(), has = f => (f >= 0 && f <= 300) || (f >= 540 && f <= 600) || (f >= 690 && f <= 750) || (f >= 870 && f <= 930) || (f >= 1020 && f <= 1080) || (f >= 1170 && f <= 1380);
const frame = f => { if (!mem.has(f)) { mem.set(f, fetch(`/blender/frames/${String(f).padStart(4, '0')}.png`).then(r => r.blob()).then(createImageBitmap)); if (mem.size > 6) { const k = mem.keys().next().value; mem.get(k).then(b => b.close()); mem.delete(k); } } return mem.get(f); };
const img = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
// unit square -> four corners (TL, TR, BR, BL)
function homography([a, b, c, d]) {
  const x1 = b[0] - c[0], x2 = d[0] - c[0], x3 = a[0] - b[0] + c[0] - d[0], y1 = b[1] - c[1], y2 = d[1] - c[1], y3 = a[1] - b[1] + c[1] - d[1], D = x1 * y2 - x2 * y1, g = (x3 * y2 - x2 * y3) / D, h = (x1 * y3 - x3 * y1) / D;
  const A = b[0] - a[0] + g * b[0], B = d[0] - a[0] + h * d[0], E = b[1] - a[1] + g * b[1], G = d[1] - a[1] + h * d[1]; return (u, v) => { const w = g * u + h * v + 1; return [(A * u + B * v + a[0]) / w, (E * u + G * v + a[1]) / w]; };
}
function warp(ctx, im, q, n = 14) { // im is square; every cell is two affine triangles, grown a little so no seam shows
  const H = homography(q), S = im.width;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const P = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([x, y]) => [x / n, y / n]), Q = P.map(p => H(...p));
    if (Math.max(...Q.map(p => p[0])) < -20 || Math.min(...Q.map(p => p[0])) > 1940 || Math.max(...Q.map(p => p[1])) < -20 || Math.min(...Q.map(p => p[1])) > 1100) continue;
    for (const [k0, k1, k2] of [[0, 1, 2], [0, 2, 3]]) {
      const [p0, p1, p2] = [P[k0], P[k1], P[k2]].map(p => [p[0] * S, p[1] * S]), [q0, q1, q2] = [Q[k0], Q[k1], Q[k2]], cx = (q0[0] + q1[0] + q2[0]) / 3, cy = (q0[1] + q1[1] + q2[1]) / 3, D = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
      const m = z => { const a = q1[z] - q0[z], b = q2[z] - q0[z], x = (a * (p2[1] - p0[1]) - b * (p1[1] - p0[1])) / D, y = (b * (p1[0] - p0[0]) - a * (p2[0] - p0[0])) / D; return [x, y, q0[z] - x * p0[0] - y * p0[1]]; }, [a, c, e] = m(0), [b, d, f] = m(1);
      ctx.save(); ctx.beginPath(); for (const p of [q0, q1, q2]) { const L = Math.hypot(p[0] - cx, p[1] - cy) || 1; ctx.lineTo(p[0] + (p[0] - cx) / L * 1.2, p[1] + (p[1] - cy) / L * 1.2); } ctx.clip(); ctx.transform(a, b, c, d, e, f); ctx.drawImage(im, 0, 0); ctx.restore();
    }
  }
}
const shutter = t => Math.floor(t * 30 + 1e-4);
export default { width: 1920, height: 1080, fps: 30, duration: 46, fonts: [{ family: F, src: '/assets/schibsted-grotesk-latin-wght-normal.woff2', weight: '400 900' }],
  async setup(K) { ({ footage: foot } = await import('/footage.js')); T = await (await fetch('/blender/track.json')).json(); FT = {}; for (const n of new Set(Object.values(APP))) FT[n] = await foot('/captures/' + n); icon = await img('/assets/icon.svg'); },
  async render(t, c, K) {
    const { seg, ease } = K, f = shutter(t), is3d = has(f) && !(t >= 10 && t < 18) && !(t >= 20 && t < 23) && !(t >= 25 && t < 29) && !(t >= 31 && t < 34) && !(t >= 36 && t < 39);
    const Txt = (s, x, y, o) => K.riseWords(c, t, s, x, y, { family: F, weight: 750, track: -.032, color: CREAM, stagger: .06, dur: .5, ...o });
    if (!is3d) { // ---------- inside the app
      const n = t < 18 ? 'coach' : t < 23 ? 'bots' : t < 29 ? 'review' : t < 34 ? 'puzzle' : 'tutor', cam = CAM[n], z = Math.exp(K.keys(t, cam.map(k => [k[0], Math.log(k[1]), ease.inOut]))), fx = K.keys(t, cam.map(k => [k[0], k[2], ease.inOut])), fy = K.keys(t, cam.map(k => [k[0], k[3], ease.inOut]));
      const mine = CAPS.filter(k => k[0] >= cam[0][0] && k[0] < cam[cam.length - 1][0]), a = mine[0][0] - .15, b = mine[mine.length - 1][1], up = seg(t, a, a + .5) * (1 - seg(t, b + .14, b + .5, ease.inOut)), h = 1080 - 196 * up;
      await FT[n].draw(c, line(MAP[n], t), { x: 0, y: 0, w: 1920, h, r: 0, focus: { x: fx, y: fy }, zoom: z, cursor: n === 'bots' || n === 'tutor' ? 0 : 1.9 * Math.min(1.5, z), shade: 0, border: null, ripple: ORANGE });
      if (up > 0) { c.fillStyle = SLAB; c.fillRect(0, h, 1920, 200); c.fillStyle = ORANGE; c.fillRect(0, h, 1920 * seg(t, a + .1, b, ease.linear), 6);
        for (const [i, o, s, hot] of mine) if (t > i - .1 && t < o + .4) Txt(s, 960, h + 128, { size: 92, align: 'center', t0: i, out: o, colors: Object.fromEntries(hot.map(w => [w, ORANGE])) }); }
      return;
    }
    // ---------- the board
    const g = c.createRadialGradient(1000, 380, 60, 1000, 460, 1250); g.addColorStop(0, '#3b7383'); g.addColorStop(.5, '#234f5d'); g.addColorStop(1, DEEP); c.fillStyle = g; c.fillRect(0, 0, 1920, 1080);
    const q = T[f];
    if (q) {
      const s = q[0], n = APP[s], u = (t - [18, 23, 29, 34, 39].find((x, i, A) => t < (A[i + 1] ?? 99))), first = t < 10, end = !first && u < .97, on = first ? seg(t, 8.05, 8.6, ease.sine) : end ? 1 - seg(u, .55, .92, ease.sine) : seg(u, 1.0, 1.45, ease.sine);
      const tex = document.createElement('canvas'); tex.width = tex.height = 1920; const x = tex.getContext('2d'); x.fillStyle = '#e9eeee'; x.fillRect(0, 0, 1920, 1920); x.fillStyle = '#dde6e5'; x.fillRect(0, 0, 276, 1920); if (n !== 'tutor') { x.fillStyle = '#ffffff'; x.fillRect(1328, 0, 592, 1920); }
      await FT[n].draw(x, line(MAP[n], t), { x: 0, y: 420, w: 1920, h: 1080, r: 0, cursor: n === 'bots' || n === 'tutor' ? 0 : 1.9, shade: 0, border: null, ripple: ORANGE });
      if (on < 1) { x.globalAlpha = 1 - on; x.fillStyle = TILE[s]; x.fillRect(0, 0, 1920, 1920); }
      const pad = q.slice(1), mx = pad.reduce((a, p) => a + p[0], 0) / 4, my = pad.reduce((a, p) => a + p[1], 0) / 4; warp(c, tex, pad.map(p => [mx + (p[0] - mx) * 1.006, my + (p[1] - my) * 1.006]));
    }
    const slide = 330 * seg(t, 41.5, 42.5, ease.inOut), im = await frame(Math.min(1380, f)); { const z = 1 + .06 * seg(t, 41.5, 47.5, x => x); c.drawImage(im, slide - 960 * (z - 1), -760 * (z - 1), 1920 * z, 1080 * z); }
    const veil = (a, x0, x1) => { if (a <= 0) return; const v = c.createLinearGradient(x0, 0, x1, 0); v.addColorStop(0, K.alpha(DEEP, (t > 41 ? 1 : .96) * a)); v.addColorStop(.26, K.alpha(DEEP, (t > 41 ? 1 : .94) * a)); v.addColorStop(.55, K.alpha(DEEP, .82 * a)); v.addColorStop(1, K.alpha(DEEP, 0)); c.fillStyle = v; c.fillRect(0, 0, x1, 1080); };
    if (t < 6) { // act 1
      const v = c.createLinearGradient(0, 0, 0, 330); v.addColorStop(0, K.alpha(DEEP, .75)); v.addColorStop(1, K.alpha(DEEP, 0)); c.fillStyle = v; c.fillRect(0, 0, 1920, 330);
      Txt('Free bishop!', 1810, 176, { size: 128, align: 'right', t0: .95, out: 2.55 }); Txt('Not free.', 1810, 176, { size: 128, align: 'right', t0: 3.0, out: 4.45, colors: { 'free.': ORANGE } }); Txt('There goes your queen.', 1810, 176, { size: 128, align: 'right', t0: 5.0 });
    } else if (t < 10) {
      veil(1 - seg(t, 8.75, 9.15, ease.sine), 0, 1330);
      Txt('An engine says', 120, 480, { size: 116, t0: 6.05, out: 7.4 }); Txt('“blunder.”', 120, 616, { size: 116, t0: 6.3, out: 7.45, color: CREAM });
      Txt('Tabiya shows', 120, 480, { size: 116, t0: 7.55, out: 8.7 }); Txt('you why.', 120, 616, { size: 116, t0: 7.75, out: 8.75, color: ORANGE });
    } else if (t > 41.4) {
      veil(seg(t, 41.5, 42.3, ease.sine), 0, 1330); const p = K.spring(t - 42, { freq: 2.2, zeta: .72 });
      if (p > 0) K.at(c, 194, 282, { s: Math.max(.01, p) }, () => c.drawImage(icon, -86, -86, 172, 172));
      Txt('Tabiya', 104, 560, { size: 220, weight: 800, t0: 42.2, track: -.05 }); Txt('See why. Play better.', 116, 684, { size: 70, weight: 650, t0: 42.6 });
      Txt('Free and offline, on your Mac.', 116, 772, { size: 44, weight: 500, t0: 43.1, color: '#b9cdd0', track: -.01 }); Txt('github.com/MaximeBF2000/tabiya', 116, 872, { size: 44, weight: 650, t0: 43.5, color: ORANGE, track: -.01 });
    }
    if (t < .35) { c.fillStyle = K.alpha(DEEP, 1 - seg(t, 0, .35, ease.sine)); c.fillRect(0, 0, 1920, 1080); }
    K.grain(c, t, .025);
  } };
