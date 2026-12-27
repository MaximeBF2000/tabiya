// Fills an EMPTY copy of Tabiya (bridge on 1421 with its own TABIYA_DATA) with a fictional player's month:
// real games between the app's bots, reviewed by the app itself, and puzzle attempts. Usage: node seed.mjs <tabiya.sqlite>
import { Chess } from 'chessops/chess'; import { makeFen } from 'chessops/fen'; import { parseUci } from 'chessops/util'; import { readFileSync, writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
const BOTS = JSON.parse(readFileSync(new URL('../../src/data/bots.json', import.meta.url)));
const call = async (cmd, args = {}) => { const j = await (await fetch('http://localhost:1421/call', { method: 'POST', body: JSON.stringify({ cmd, args }) })).json(); if ('err' in j) throw new Error(cmd + ': ' + j.err); return j.ok; };
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', db = process.argv[2];
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
if ((await call('games', {})).length) throw new Error('This database already has games: use an empty one.');
await call('seed_rating', { rating: 1130 });
const plan = ['greta', 'oskar', 'oskar', 'greta', 'ines', 'oskar', 'ines', 'milo', 'ines', 'rafa', 'oskar', 'ines', 'rafa', 'ines', 'rafa', 'rafa', 'ines', 'rafa', 'wren', 'rafa', 'ines', 'rafa'];
const ts = [], now = Math.floor(Date.now() / 1000), N = plan.length;
for (let i = 0; i < N; i++) {
  const b = BOTS.find(x => x.id === plan[i]) ?? BOTS.find(x => x.name.toLowerCase() === plan[i]), me = i % 2 ? 'black' : 'white', p = Chess.default(), mv = [], seen = new Map(); let res = null, why = null;
  const mine = { elo: 1150 + i * 9, style: i % 3 ? 'balanced' : 'attacker', book: [] };
  while (mv.length < 150) {
    const bot = p.turn === me ? mine : { elo: b.elo, style: b.style, book: b.book }, u = (await call('bot_move', { startFen: START, moves: mv, bot }))?.uci; if (!u) break;
    p.play(parseUci(u)); mv.push(u); const k = makeFen(p.toSetup()).split(' ').slice(0, 4).join(' '); seen.set(k, (seen.get(k) ?? 0) + 1);
    if (p.isCheckmate()) { res = p.turn === 'white' ? '0-1' : '1-0'; why = 'Checkmate'; break; } if (p.isStalemate()) { res = '1/2-1/2'; why = 'Stalemate'; break; }
    if (p.isInsufficientMaterial()) { res = '1/2-1/2'; why = 'Not enough material'; break; } if (seen.get(k) >= 3) { res = '1/2-1/2'; why = 'Threefold repetition'; break; }
  }
  if (!res) { const l = (await call('eval', { fen: makeFen(p.toSetup()) }))[0], w = (l.mate ? Math.sign(l.mate) * 999 : l.cp); if (Math.abs(w) > 250) { res = w > 0 ? '1-0' : '0-1'; why = 'Resignation'; } else { res = '1/2-1/2'; why = 'Draw agreed'; } }
  const op = await call('opening_name', { startFen: START, moves: mv }), score = res === '1/2-1/2' ? .5 : (res === '1-0') === (me === 'white') ? 1 : 0;
  const r = await call('game_save', { id: null, white: me === 'white' ? 'You' : b.name, black: me === 'black' ? 'You' : b.name, color: me, bot: b.id, botElo: b.elo, style: b.style, result: res, termination: why, startFen: START, moves: mv.join(' '), rated: true, opening: op?.name, eco: op?.eco, tc: JSON.stringify({ base: 600, inc: 0, assist: 'none' }), score });
  await call('review_game', { id: r.id }); ts.push([r.id, now - Math.round((N - i) * 1.05 * 86400) + Math.floor(rnd() * 9000)]); console.log(i, b.name, me, res, why, mv.length, op?.name, r.rating?.after);
}
const at = [];
for (let d = 22; d >= 0; d--) { const n = d ? 9 + Math.floor(rnd() * 9) : 9; for (let k = 0; k < n; k++) {
  const p = await call('puzzle_next', { theme: 'all' }), solved = rnd() < (/fork|pin/.test(p.themes.join()) ? .52 : .74);
  await call('puzzle_attempt', { id: p.id, puzzle: p.id, rating: p.rating, themes: p.themes.join(' '), solved, rated: true, ms: 9000 + Math.floor(rnd() * 30000), mode: 'train' }); at.push(now - d * 86400 - 3600 - (n - k) * 40); } }
let q = 'BEGIN;'; ts.forEach(([id, t]) => q += `UPDATE game SET ts=${t},updated=${t} WHERE id=${id};`); at.forEach((t, i) => q += `UPDATE attempt SET ts=${t} WHERE id=${i + 1};`);
ts.forEach(([, t], i) => q += `UPDATE rating SET ts=${t} WHERE rowid=(SELECT rowid FROM rating WHERE kind='play' ORDER BY rowid LIMIT 1 OFFSET ${i});`); at.forEach((t, i) => q += `UPDATE rating SET ts=${t} WHERE rowid=(SELECT rowid FROM rating WHERE kind='puzzle' ORDER BY rowid LIMIT 1 OFFSET ${i});`);
execFileSync('sqlite3', [db, q + 'COMMIT;']); console.log(JSON.stringify(await call('stats', { tz: 3600 })).slice(0, 1500));
