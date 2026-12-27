// Real screenshots of the app for the README (docs/screenshots) and the landing page.
// Needs `npx vite` (1420) and the development bridge (1421) with the fictional player from product-video/seed.mjs.
//   node marketing/screenshots.mjs [name ...]
import { createRequire } from 'node:module'; import path from 'node:path';
const here = import.meta.dirname, { chromium } = createRequire(path.join(here, 'product-video/package.json'))('playwright');
const out = path.join(here, '../docs/screenshots'), FEN = 'r2qk2r/ppp2ppp/5n2/3p4/1b1n2b1/1QNP2P1/PP1BPPBP/R3K1NR w KQkq - 7 10';
const boris = { id: 'boris', name: 'Boris', elo: 1700, style: 'classic', piece: 'rook', hue: 20, tagline: '', about: '', tip: '', book: [] };
const sq = async (p, s) => { const b = await p.locator('.cg-wrap').boundingBox(); await p.mouse.click(b.x + (s.charCodeAt(0) - 96.5) * b.width / 8, b.y + (8.5 - +s[1]) * b.height / 8); await p.waitForTimeout(160); };
const blunder = async p => { await p.waitForTimeout(5000); await sq(p, 'b3'); await sq(p, 'b4'); await p.waitForSelector('text=Show the fork'); await p.mouse.move(640, 5); await p.waitForTimeout(600); };
const game = { page: 'game', key: 1, config: { bot: boris, color: 'white', base: 0, inc: 0, assist: 'coach', startFen: FEN } };
const SHOTS = {
  home: [{ page: 'home' }], play: [{ page: 'play' }], puzzles: [{ page: 'puzzles' }], openings: [{ page: 'openings' }], endgames: [{ page: 'endgames' }], masters: [{ page: 'masters' }], progress: [{ page: 'progress' }],
  warning: [game, blunder],
  fork: [game, async p => { await blunder(p); await p.click('text=Show the fork'); await p.mouse.move(640, 5); await p.waitForTimeout(2500); }],
  review: [{ page: 'review', id: 12 }, async p => { await p.evaluate(() => document.querySelector('.btn.auto').parentElement.querySelectorAll('button')[3].click()); for (let i = 0; i < 2; i++) { await p.waitForTimeout(120); await p.evaluate(() => document.querySelector('.btn.auto').parentElement.querySelectorAll('button')[1].click()); } await p.waitForTimeout(500); }],
  puzzle: [{ page: 'solve', key: 1, mode: { kind: 'list', ids: ['OHZj8'], title: 'Smothered mate' } }, async p => { await p.waitForTimeout(900); await sq(p, 'f7'); await sq(p, 'g8'); await p.waitForTimeout(1200); await sq(p, 'g5'); await sq(p, 'f7'); await p.waitForSelector('text=Solved'); await p.mouse.move(640, 5); await p.waitForTimeout(900); }],
  tutor: [{ page: 'tutor' }, async p => { await p.waitForSelector('.tut'); await p.selectOption('select', '2300'); await p.waitForTimeout(500); }],
  dark: [{ page: 'home' }, null, 'dark'],
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS), b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--mute-audio'] });
const one = async n => {
  const [route, act, scheme = 'light'] = SHOTS[n], cx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: scheme }), p = await cx.newPage(); p.on('pageerror', e => console.log(n, e.message));
  await p.goto('http://localhost:1420/'); await p.waitForSelector('.side'); await p.evaluate(async r => (await import('/src/lib/store.ts')).go(r), route); await p.waitForTimeout(1500); if (act) await act(p); await p.screenshot({ path: `${out}/${n}.png` }); await cx.close(); console.log(n);
};
const q = [...names]; await Promise.all([0, 1, 2].map(async () => { while (q.length) await one(q.shift()); })); await b.close();
