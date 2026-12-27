#!/usr/bin/env node
// Render a scene module to MP4 (or stills) with headless Chromium + ffmpeg.
//   node render.mjs scene.js out.mp4 [--scale 1] [--from 0 --to 5] [--blur 8] [--workers 2] [--audio mix.wav] [--crf 16]
//   node render.mjs scene.js --stills 0.5,1.2,3 [--scale .5]     -> stills/<t>.jpg
//   node render.mjs scene.js --serve [--port 4600]               -> live preview with a scrubber
import { chromium } from 'playwright'; import { createServer } from 'node:http'; import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process'; import { join, extname, resolve, relative, dirname, sep } from 'node:path'; import { fileURLToPath } from 'node:url'; import { existsSync } from 'node:fs';
import { setPriority } from 'node:os'; try { setPriority(15); } catch { } // stay out of the way of the person using the computer
const HERE = dirname(fileURLToPath(import.meta.url)), a = process.argv.slice(2), o = {}, pos = [];
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) o[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; else pos.push(a[i]);
if (!pos[0]) { console.error('usage: node render.mjs scene.js out.mp4'); process.exit(1); }
const scene = resolve(pos[0]), root = dirname(scene), T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' };
// Files next to the scene win over the starter's own (kit.js, node_modules).
const srv = createServer(async (q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1); for (const b of [root, HERE]) { const f = join(b, p); if (!f.startsWith(b + sep) || !existsSync(f)) continue; try { const d = await readFile(f); r.writeHead(200, { 'content-type': T[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); return r.end(d); } catch { } } r.writeHead(404); r.end(); });
await new Promise(r => srv.listen(o.serve ? Number(o.port ?? 4600) : 0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/host.html?scene=/${relative(root, scene)}&scale=${o.scale ?? 1}`;
if (o.serve) console.log('Preview: ' + base);
else {
  const opt = { args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--force-color-profile=srgb'] };
  // Installed Chrome first (no download); otherwise Playwright's own Chromium: npx playwright install chromium
  const br = await chromium.launch({ ...opt, channel: 'chrome' }).catch(() => chromium.launch(opt));
  const open = async () => { const p = await br.newPage(); p.on('pageerror', e => { console.error('PAGE ERROR', e.message); process.exitCode = 1; }); p.on('console', m => m.type() === 'error' && console.error('console:', m.text())); await p.goto(base + '&render=1'); await p.waitForFunction('window.ready', null, { timeout: 60000 }); return p; };
  const p0 = await open(), M = await p0.evaluate('window.meta');
  if (o.stills) { const dir = resolve(typeof o.out === 'string' ? o.out : 'stills'); await mkdir(dir, { recursive: true }); for (const t of String(o.stills).split(',').map(Number)) { const f = join(dir, t.toFixed(2).padStart(6, '0') + '.jpg'); await writeFile(f, Buffer.from(await p0.evaluate(t => window.shot(t), t), 'base64')); console.log(f); } }
  else {
    const n = Number(o.blur ?? 1), f0 = Math.round(Number(o.from ?? 0) * M.fps), f1 = Math.round(Math.min(Number(o.to ?? M.duration), M.duration) * M.fps), total = (f1 - f0) * n, ts = i => ((f0 + Math.floor(i / n)) + (n > 1 ? (i % n) / n * .5 : 0)) / M.fps; // 180 degree shutter
    const vf = n > 1 ? [`tmix=frames=${n}`, `select='eq(mod(n,${n}),${n - 1})'`, `setpts=N/${M.fps}/TB`] : [], au = o.audio ? ['-i', o.audio, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '256k', '-shortest'] : [];
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(M.fps * n), '-i', '-', ...au, '-vf', [...vf, 'scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p'].join(','), '-r', String(M.fps), '-c:v', 'libx264', '-threads', '4', '-crf', String(o.crf ?? 16), '-preset', 'medium', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', resolve(pos[1] ?? 'out.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
    const pages = [p0, ...await Promise.all(Array.from({ length: Math.min(Math.min(Number(o.workers ?? 2), Number(process.env.VIDEO_MAX_WORKERS ?? 2)), total) - 1 }, open))], buf = new Map(); let next = 0, w = 0, t0 = Date.now(), wake = [];
    const work = async p => { while (next < total) { const i = next++; while (i - w > 16) await new Promise(r => wake.push(r)); buf.set(i, Buffer.from(await p.evaluate(t => window.shot(t), ts(i)), 'base64')); while (buf.has(w)) { const b = buf.get(w); buf.delete(w); w++; if (!ff.stdin.write(b)) await new Promise(r => ff.stdin.once('drain', r)); } wake.splice(0).forEach(r => r()); } };
    await Promise.all(pages.map(work)); ff.stdin.end(); const code = await new Promise(r => ff.on('close', r)); if (code) process.exitCode = code; console.log(`${(f1 - f0)} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${pos[1] ?? 'out.mp4'}`);
  }
  await br.close(); srv.close();
}
