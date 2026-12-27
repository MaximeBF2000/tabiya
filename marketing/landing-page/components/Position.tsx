'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DATA from '@/lib/moves.json';

/* A real position where 37 of White's 39 moves are blunders. Every answer below is the app's own, worked out in advance for each move (tools/moves.mjs). */
type Step = { san: string; uci: string; board: string; check?: string };
type Demo = { at: number; marks: string[][]; start: string; line: Step[]; label: string };
type Reply = { san: string; board: string; cls: string; headline: string; points: { text: string; kind: string; demo?: Demo }[] };
type P = { id: number; k: string; s: string };
const MOVES = DATA.moves as unknown as Record<string, Reply>, NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const read = (b: string) => { const o: Record<string, string> = {}; b.split('/').forEach((row, r) => { let f = 0; for (const c of row) if (/\d/.test(c)) f += +c; else o['abcdefgh'[f++] + (8 - r)] = c; }); return o; };
const first = () => Object.entries(read(DATA.board)).map(([s, k], id) => ({ id, k, s }));
/** Same pieces, new squares: what stands still keeps its element, so only the moved piece slides. */
const settle = (now: P[], board: string) => {
  const want = read(board), out: P[] = [], left: P[] = [];
  for (const p of now) if (want[p.s] === p.k) { out.push(p); delete want[p.s]; } else left.push(p);
  for (const [s, k] of Object.entries(want)) { const i = left.findIndex(p => p.k === k); if (i >= 0) out.push({ ...left.splice(i, 1)[0], s }); else out.push({ id: Math.max(...now.map(p => p.id), ...out.map(p => p.id)) + 1, k, s }); }
  return out.sort((a, b) => a.id - b.id);
};
const xy = (s: string) => [s.charCodeAt(0) - 97, 8 - +s[1]], at = (s: string) => { const [x, y] = xy(s); return { transform: `translate(${x * 100}%, ${y * 100}%)` }; };
const good = (r: Reply) => r.cls === 'best' || r.cls === 'excellent';

export function Position() {
  const [men, setMen] = useState<P[]>(first), [from, setFrom] = useState<string | null>(null), [played, setPlayed] = useState<string | null>(null), [demo, setDemo] = useState<{ d: Demo; n: number } | null>(null), [tries, setTries] = useState(0);
  const board = useRef<HTMLDivElement>(null), drag = useRef<{ el: HTMLElement; s: string; x: number; y: number; moved: boolean } | null>(null), skip = useRef(false);
  const reply = played ? MOVES[played] : null;
  const targets = useMemo(() => from ? Object.keys(MOVES).filter(u => u.startsWith(from)).map(u => u.slice(2, 4)) : [], [from]);
  const can = !played && !demo;
  const show = useCallback((b: string) => setMen(m => settle(m, b)), []);
  const play = useCallback((uci: string) => { if (!MOVES[uci]) return; setFrom(null); setPlayed(uci); setTries(t => t + 1); show(MOVES[uci].board); }, [show]);
  const reset = () => { setDemo(null); setPlayed(null); setFrom(null); show(DATA.board); };
  // the demonstration: one move, a pause, a longer one on the move that matters
  useEffect(() => {
    if (!demo) return; const { d, n } = demo;
    show(n ? d.line[n - 1].board : d.start);
    const t = setTimeout(() => { if (n >= d.line.length) { setDemo(null); if (played) show(MOVES[played].board); } else setDemo({ d, n: n + 1 }); }, n >= d.line.length ? 2600 : n === d.at && d.marks.length ? 1900 : n ? 1000 : 700);
    return () => clearTimeout(t);
  }, [demo, played, show]);

  const under = (e: React.PointerEvent) => { const r = board.current!.getBoundingClientRect(), f = Math.floor((e.clientX - r.left) / r.width * 8), k = Math.floor((e.clientY - r.top) / r.height * 8); return f < 0 || f > 7 || k < 0 || k > 7 ? null : 'abcdefgh'[f] + (8 - k); };
  const down = (e: React.PointerEvent<HTMLButtonElement>, s: string) => { if (e.button) return; drag.current = { el: e.currentTarget, s, x: e.clientX, y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => { const d = drag.current; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.moved && Math.hypot(dx, dy) < 6) return; if (!d.moved) { d.moved = true; setFrom(d.s); d.el.classList.add('held'); } (d.el.firstElementChild as HTMLElement).style.transform = `translate(${dx}px, ${dy}px) scale(1.12)`; };
  const up = (e: React.PointerEvent) => { const d = drag.current; drag.current = null; if (!d?.moved) return; (d.el.firstElementChild as HTMLElement).style.transform = ''; d.el.classList.remove('held'); skip.current = true; setTimeout(() => { skip.current = false; }, 50); const t = e.type === 'pointerup' ? under(e) : null; if (t && MOVES[d.s + t]) play(d.s + t); };
  const step = demo && demo.n ? demo.d.line[demo.n - 1] : null, last = demo ? step?.uci : played, marks = demo ? (demo.n === demo.d.at ? demo.d.marks : []) : [];
  const mid = (s: string) => { const [x, y] = xy(s); return [x + .5, y + .5]; };

  return (
    <div className="position">
      <div className={`board ${demo ? 'acting' : ''}`} ref={board} role="group" aria-label="Chess position, White to move. Choose a piece, then a square.">
        {last && [last.slice(0, 2), last.slice(2, 4)].map(s => <i key={s} className="sq last" style={at(s)} />)}
        {from && <i className="sq from" style={at(from)} />}
        {step?.check && <i className="sq check" style={at(step.check)} />}
        {men.map(p => {
          const w = p.k === p.k.toUpperCase(), img = <img src={`/pieces/${w ? 'w' : 'b'}${p.k.toUpperCase()}.svg`} width={45} height={45} alt="" draggable={false} />, mine = w && can && Object.keys(MOVES).some(u => u.startsWith(p.s));
          return mine
            ? <button key={p.id} type="button" className={`man mine ${!from && !tries && p.s === 'b3' ? 'nudge' : ''}`} style={at(p.s)} aria-pressed={from === p.s} aria-label={`Your ${NAME[p.k.toLowerCase()]} on ${p.s}`} onPointerDown={e => down(e, p.s)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={() => { if (!skip.current) setFrom(f => f === p.s ? null : p.s); }}>{img}</button>
            : <span key={p.id} className="man" style={at(p.s)}>{img}</span>;
        })}
        {can && targets.map(t => { const hit = men.find(p => p.s === t); return <button key={t} type="button" className={`man to ${hit ? 'take' : ''}`} style={at(t)} aria-label={hit ? `Take the ${NAME[hit.k.toLowerCase()]} on ${t}` : `Move to ${t}`} onClick={() => play(from + t)} />; })}
        <svg viewBox="0 0 8 8" aria-hidden="true"><defs><marker id="tip" viewBox="0 0 4 4" refX="2.2" refY="2" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0 0 4 2 0 4z" fill="#b3262b" /></marker></defs>
          {marks.map(([a, b]) => { const [x1, y1] = mid(a), [x2, y2] = mid(b), l = Math.hypot(x2 - x1, y2 - y1); return <line key={a + b} x1={x1} y1={y1} x2={x2 - (x2 - x1) / l * .16} y2={y2 - (y2 - y1) / l * .16} markerEnd="url(#tip)" />; })}</svg>
        {reply && !demo && <span className={`badge ${good(reply) ? 'ok' : ''}`} style={at(played!.slice(2, 4))} aria-hidden="true"><b>{good(reply) ? '★' : '??'}</b></span>}
      </div>
      <div className={`says ${reply ? good(reply) ? 'ok' : 'bad' : ''}`} aria-live="polite">
        {!reply ? <><h2>Your move.</h2><p>You’re White, and there’s a bishop on b4 that nobody seems to be guarding. {tries ? 'Try something else.' : 'Tap a piece or drag it.'}</p><p className="odds">Careful: 37 of your 39 moves here are blunders.</p>{!tries && <button type="button" className="back" onClick={() => play('b3b4')}>Take the bishop</button>}</>
          : <><h2>{good(reply) ? reply.headline : 'Hold on. Are you sure?'}</h2>
            <ul>{reply.points.filter(p => p.kind !== 'better').slice(0, 2).map(p => <li key={p.text}>{p.text}{p.demo && (demo?.d === p.demo ? <span className="reel"><button type="button" onClick={() => { setDemo(null); show(reply.board); }}>Stop</button>{p.demo.line.map((m, i) => <em key={i} className={i + 1 === demo.n ? 'on' : i < demo.n ? 'past' : ''}>{m.san}</em>)}</span> : <button type="button" className="show" onClick={() => setDemo({ d: p.demo!, n: 0 })}><svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg>{p.demo.label}</button>)}</li>)}</ul>
            <button type="button" className={good(reply) ? 'back quiet' : 'back'} onClick={reset}>{good(reply) ? 'Set it up again' : 'Take it back'}</button>
            {good(reply) && <p className="odds">One of the only two good moves, found in {tries === 1 ? 'one try' : `${tries} tries`}.</p>}</>}
      </div>
    </div>
  );
}
