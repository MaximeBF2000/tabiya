// Asks Tabiya's own coach about every legal move of the position in the hero, and writes lib/moves.json.
// Needs the app's development bridge on port 1421 (see the repo README) and the app's node_modules (chessops).
//   node tools/moves.mjs
import { createRequire } from 'node:module'; import { writeFileSync } from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const here = import.meta.dirname, req = createRequire(path.join(here, '../../../package.json')), from = m => import(pathToFileURL(req.resolve(m)));
const { Chess } = await from('chessops/chess'), { parseFen, makeFen } = await from('chessops/fen'), { makeSan } = await from('chessops/san'), { parseUci, makeUci, makeSquare } = await from('chessops/util');
const FEN = 'r2qk2r/ppp2ppp/5n2/3p4/1b1n2b1/1QNP2P1/PP1BPPBP/R3K1NR w KQkq - 7 10';
const call = (cmd, args) => fetch('http://localhost:1421/call', { method: 'POST', body: JSON.stringify({ cmd, args }) }).then(r => r.json()).then(r => { if (!('ok' in r)) throw new Error(JSON.stringify(r)); return r.ok; });
const at = fen => Chess.fromSetup(parseFen(fen).unwrap()).unwrap(), board = fen => fen.split(' ')[0];
const walk = (fen, moves) => { const p = at(fen); return moves.map(u => { const m = parseUci(u), san = makeSan(p, m); p.play(m); return { san, uci: u, board: board(makeFen(p.toSetup())), check: p.isCheck() ? makeSquare(p.board.kingOf(p.turn)) : undefined }; }); };
const p = at(FEN), out = {};
for (const [s, to] of p.allDests()) for (const t of to) {
  let m = { from: s, to: t }; if (p.board.get(s).role === 'king' && p.board.get(t)?.color === 'white') m = { from: s, to: s + (t > s ? 2 : -2) }; // castling: name the square the king lands on
  const uci = makeUci(m), f = await call('coach_move', { fen: FEN, uci, hero: 'white' });
  out[uci] = { san: walk(FEN, [uci])[0].san, board: walk(FEN, [uci])[0].board, cls: f.class, headline: f.why.headline, points: f.why.points.map(x => ({ text: x.text, kind: x.kind, ...(x.demo ? { demo: { at: x.demo.at, marks: x.demo.marks, start: board(x.demo.fen), line: walk(x.demo.fen, x.demo.moves), label: x.demo.label } } : {}) })) };
}
writeFileSync(path.join(here, '../lib/moves.json'), JSON.stringify({ board: board(FEN), moves: out }));
console.log(Object.keys(out).length, 'moves'); for (const [k, v] of Object.entries(out)) console.log(k, v.cls, '|', v.headline, '|', v.points.map(q => q.text + (q.demo ? ' [demo ' + q.kind + ' ' + q.demo.label + ']' : '')).join(' / '));
