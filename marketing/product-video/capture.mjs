// Film a real web UI (site, Electron/Tauri front end, extension page) frame by frame in headless Chrome.
// The page's clock is stepped, so the capture is perfectly smooth however slow the machine is. Nothing appears on the user's screen.
//   import { record } from './capture.mjs';
//   await record({ url, out: 'captures/search', width: 1440, height: 900, dpr: 2, fps: 30, dark: false,
//     init: () => { window.__TAURI_INTERNALS__ = ... },          // runs in the page before the app (mocks)
//     prepare: async page => {},                                 // real time, not filmed: routes, login, waiting for data
//     script: async (rec, page) => { await rec.click('text=New'); await rec.type('Hello'); await rec.wait(600); await rec.mark('saved', '.toast'); } });
// Writes out/00000.jpg..., out/meta.json (cursor per frame, events with time and element box, in CSS px) and out.mp4.
// The cursor is NOT burnt in: footage.js draws it large and crisp. Real async work (fetch, workers, wasm) runs in real time: await rec.until(...) for it.
import { chromium } from 'playwright'; import { mkdir, rm, writeFile } from 'node:fs/promises'; import { spawnSync } from 'node:child_process'; import { join, resolve } from 'node:path';
import { setPriority } from 'node:os'; try { setPriority(15); } catch { }
export async function record({ url, out, width = 1440, height = 900, dpr = 2, fps = 30, dark = false, locale = 'en-US', time = '2026-12-01T10:00:00', init, prepare, script, quality = 95, transparent = false, context = {}, launch = {} }) {
  out = resolve(out); await rm(join(out, 'meta.json'), { force: true }); await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  const o = { headless: true, args: ['--force-color-profile=srgb', '--mute-audio', '--hide-scrollbars'], ...launch };
  const br = await chromium.launch({ ...o, channel: 'chrome' }).catch(() => chromium.launch(o));
  const errors = []; let page;
  try {
    const cx = await br.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, colorScheme: dark ? 'dark' : 'light', locale, ...context });
    page = await cx.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: new Date(time) }); if (init) await page.addInitScript(init);
    if (url) await page.goto(url, { waitUntil: 'load' }); if (prepare) await prepare(page, cx);
    await page.evaluate(() => document.fonts.ready); await page.addStyleTag({ content: '*{caret-animation:manual!important}' }).catch(() => {});
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50));
    const step = 1000 / fps, ext = transparent ? 'png' : 'jpg', cursor = [], events = []; let n = 0, pos = { x: width * .62, y: height * .7 }, down = 0;
    // CSS and Web Animations follow the real clock: hold them and set their time by hand.
    const sync = dt => page.evaluate(dt => { const m = window.__anim ??= new WeakMap(); for (const a of document.getAnimations()) { if (a.playState === 'finished' || a.playState === 'idle') continue; let c = m.get(a); if (c == null) { c = Number(a.currentTime) || 0; if (c > 60) c = 0; a.pause(); } else c += dt; m.set(a, c); const end = a.effect?.getComputedTiming().endTime ?? Infinity; try { if (c >= end) a.finish(); else a.currentTime = c; } catch { } } }, dt).catch(() => {});
    const frame = async () => { await page.clock.runFor(step); await sync(step); await page.screenshot({ path: join(out, String(n).padStart(5, '0') + '.' + ext), ...(transparent ? { omitBackground: true } : { type: 'jpeg', quality }), animations: 'allow', caret: 'initial' }); cursor.push([+pos.x.toFixed(1), +pos.y.toFixed(1), down]); n++; };
    const loc = s => typeof s === 'string' ? page.locator(s).first() : s, log = (type, d = {}) => events.push({ t: +(n / fps).toFixed(3), type, x: +pos.x.toFixed(1), y: +pos.y.toFixed(1), ...d });
    const box = async s => { const b = await loc(s).boundingBox(); return b && { x: b.x, y: b.y, w: b.width, h: b.height }; };
    const point = async s => { if (s && typeof s.x === 'number') return s; const b = await box(s); if (!b) throw new Error('not visible: ' + s); return { x: b.x + b.w / 2, y: b.y + b.h / 2, box: b }; };
    const rec = {
      page, fps, get time() { return n / fps; }, box,
      wait: async ms => { for (let i = Math.max(1, Math.round(ms / step)); i--;) await frame(); },
      // Freeze film time while real work finishes; hold = film that many ms of the waiting state first.
      until: async (cond, { hold = 0, timeout = 30000 } = {}) => { if (hold) await rec.wait(hold); const end = Date.now() + timeout; for (;;) { if (typeof cond === 'function' ? await page.evaluate(cond) : await loc(cond).isVisible()) return; if (Date.now() > end) throw new Error('until: timeout ' + cond); await page.clock.runFor(16); await new Promise(r => setTimeout(r, 30)); } },
      move: async (to, { ms, bend = .12 } = {}) => { const p = await point(to), a = { ...pos }, dx = p.x - a.x, dy = p.y - a.y, d = Math.hypot(dx, dy); if (d < 1) return p; const N = Math.max(3, Math.round((ms ?? 260 + 22 * Math.sqrt(d)) / step)); for (let i = 1; i <= N; i++) { const u = i / N, e = u * u * u * (10 - 15 * u + 6 * u * u), k = Math.sin(Math.PI * e) * bend; pos = { x: a.x + dx * e - dy * k, y: a.y + dy * e + dx * k }; await page.mouse.move(pos.x, pos.y); await frame(); } return p; },
      click: async (to, { ms, settle = 260, button = 'left', count = 1 } = {}) => { const p = to ? await rec.move(to, { ms }) : pos; await rec.wait(70); log('click', { box: p.box }); down = 1; for (let i = 0; i < count; i++) { await page.mouse.down({ button, clickCount: i + 1 }); if (i === count - 1) await rec.wait(80); await page.mouse.up({ button, clickCount: i + 1 }); } down = 0; await rec.wait(settle); },
      type: async (text, { cps = 16, into } = {}) => { if (into) await rec.click(into); log('type', { text, box: await page.evaluate(() => { const r = document.activeElement?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height }; }) }); const s = [...text]; let due = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '\n') await page.keyboard.press('Enter'); else await page.keyboard.type(s[i]); events.push({ t: +(n / fps).toFixed(3), type: 'key', k: s[i] }); due += (1000 / cps) * (.7 + .6 * ((Math.imul(i + 7, 2654435761) >>> 0) / 4294967296)) * (s[i] === ' ' ? 1.25 : 1); while (due >= step) { await frame(); due -= step; } } await frame(); },
      key: async (k, { settle = 200 } = {}) => { log('key', { k }); await page.keyboard.press(k); await rec.wait(settle); },
      scroll: async (dy, { ms = 900, at } = {}) => { if (at) await rec.move(at); const N = Math.round(ms / step); let s = 0; log('scroll', { dy }); for (let i = 1; i <= N; i++) { const u = i / N, e = u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2, v = dy * e; await page.mouse.wheel(0, v - s); s = v; await frame(); } },
      drag: async (from, to, { ms = 900 } = {}) => { await rec.move(from); await rec.wait(100); log('grab'); down = 1; await page.mouse.down(); await rec.wait(80); await rec.move(to, { ms }); await rec.wait(80); await page.mouse.up(); down = 0; log('drop'); await rec.wait(200); },
      mark: async (name, s) => { log('mark', { name, box: s ? await box(s) : undefined }); },
      frame,
    };
    await rec.wait(step); await script(rec, page);
    await writeFile(join(out, 'meta.json'), JSON.stringify({ fps, width, height, dpr, ext, frames: n, duration: n / fps, cursor, events, errors }));
    if (!transparent) spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(fps), '-i', join(out, '%05d.' + ext), '-vf', 'crop=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-threads', '4', '-crf', '14', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out + '.mp4'], { stdio: 'inherit' });
    console.log(`${out}: ${n} frames, ${(n / fps).toFixed(1)} s` + (errors.length ? `, PAGE ERRORS: ${[...new Set(errors)].slice(0, 5).join(' | ')}` : ''));
    return { frames: n, events, errors };
  } finally { await br.close(); }
}
