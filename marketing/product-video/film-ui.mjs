// Films the real app (Vite front end + the Rust bridge on 1421, with the fictional player from seed.mjs).
//   node film-ui.mjs coach bots review path puzzle tutor
import { record } from './capture.mjs';
const URL_ = 'http://localhost:1420/', call = (cmd, args = {}) => fetch('http://localhost:1421/call', { method: 'POST', body: JSON.stringify({ cmd, args }) }).then(r => r.json()).then(r => { if (r.err ?? r.error) throw new Error(JSON.stringify(r)); return r.ok; });
const FEN = 'r2qk2r/ppp2ppp/5n2/3p4/1b1n2b1/1QNP2P1/PP1BPPBP/R3K1NR w KQkq - 7 10';
const st = (await call('kv_get', { key: 'settings' })) ?? {};
await call('kv_set', { key: 'settings', value: { ...st, onboarded: true, sound: false, theme: 'system', auto: { pause: .7, stops: [], both: false } } });
// A player rated 1741 in puzzles has walked the first worlds of the path.
const stars = {}; for (let w = 0; w < 8; w++) for (let l = 0; l < 8; l++) if (w < 7 || l < 4) stars[`${w}-${l}`] = (w * 5 + l * 3) % 7 === 0 ? 2 : (w + l) % 9 === 4 ? 2 : 3;
await call('kv_set', { key: 'path', value: stars });
const go = (page, route) => page.evaluate(async r => (await import('/src/lib/store.ts')).go(r), route);
const sq = async (rec, s) => { const b = await rec.box('.cg-wrap'); return { x: b.x + (s.charCodeAt(0) - 96.5) * b.w / 8, y: b.y + (8.5 - +s[1]) * b.h / 8 }; };
const base = { url: URL_, width: 1280, height: 720, dpr: 2.5, quality: 92 };
const open = (route, ready, extra) => async page => { await page.waitForSelector('.side'); await go(page, route); await page.waitForSelector(ready); if (extra) await extra(page); await page.waitForTimeout(900); };
const bot = { id: 'boris', name: 'Boris', elo: 1700, style: 'classic', piece: 'rook', hue: 20, tagline: '', about: '', tip: '', book: [] };
const CLIPS = {
  coach: { prepare: open({ page: 'game', key: 1, config: { bot, color: 'white', base: 0, inc: 0, assist: 'coach', startFen: FEN } }, '.cg-wrap piece', async p => p.waitForTimeout(6000)), script: async (rec) => {
    await rec.wait(300); await rec.click(await sq(rec, 'b3'), { ms: 420, settle: 60 }); await rec.click(await sq(rec, 'b4'), { ms: 300, settle: 30 });
    await rec.until('text=Show the fork', { hold: 260 }); await rec.mark('warn', '.panel'); await rec.wait(1900); await rec.click('text=Show the fork', { ms: 520, settle: 200 }); await rec.mark('demo'); await rec.wait(6800); } },
  bots: { prepare: open({ page: 'play' }, 'text=Pip'), script: async rec => { await rec.wait(300); await rec.move({ x: 700, y: 420 }, { ms: 300 }); await rec.scroll(620, { ms: 2200 }); await rec.wait(900); } },
  review: { prepare: open({ page: 'review', id: 12 }, '.panel .tabs', async p => { await p.evaluate(() => { const b = document.querySelector('.btn.auto').parentElement.querySelectorAll('button'); b[3].click(); }); await p.waitForTimeout(200); for (let i = 0; i < 6; i++) { await p.evaluate(() => document.querySelector('.btn.auto').parentElement.querySelectorAll('button')[1].click()); await p.waitForTimeout(80); } }), script: async rec => { await rec.wait(100); await rec.click('.btn.auto', { ms: 260, settle: 60 }); await rec.wait(6500); } },
  puzzle: { prepare: open({ page: 'solve', key: 1, mode: { kind: 'list', ids: ['OHZj8'], title: 'Smothered mate' } }, '.cg-wrap piece', async p => p.waitForTimeout(1200)), script: async rec => {
    await rec.wait(200); await rec.click(await sq(rec, 'f7'), { ms: 260, settle: 30 }); await rec.click(await sq(rec, 'g8'), { ms: 200, settle: 500 }); await rec.wait(250);
    await rec.click(await sq(rec, 'g5'), { ms: 220, settle: 30 }); await rec.click(await sq(rec, 'f7'), { ms: 200, settle: 30 }); await rec.mark('mate'); await rec.wait(2200); } },
  path: { prepare: open({ page: 'path' }, 'text=Pawn Meadow', async p => p.evaluate(() => { const w = document.querySelector('.world'); w.parentElement.scrollTop = 0; })), script: async rec => { await rec.wait(150); await rec.scroll(1500, { ms: 1900 }); await rec.wait(300); } },
  tutor: { prepare: open({ page: 'tutor' }, '.tut', async p => { await p.selectOption('select', '2300'); await p.waitForTimeout(700); }), script: async rec => { await rec.wait(500); await rec.move('.advice button', { ms: 500 }); await rec.wait(700); await rec.scroll(420, { ms: 1200 }); await rec.wait(700); } },
};
for (const n of process.argv.slice(2)) { const c = CLIPS[n]; await record({ ...base, ...c, out: 'captures/' + n }); }
