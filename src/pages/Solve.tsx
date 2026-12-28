import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Eye, Fire, Lightbulb, MagnifyingGlass, Robot, X } from '@phosphor-icons/react'
import { call, type Point, type Demo, type Feedback, type Puzzle, type Why } from '../lib/api'
import { other, play, pos, turn, type Step } from '../lib/chess'
import { THEME_NAME } from '../lib/content'
import { fail, go, refresh, useStore, type PuzzleMode } from '../lib/store'
import { moveSound, sound } from '../lib/sound'
import { Board, type Arrow } from '../ui/Board'
import { NavBar, Points, Rating, Spinner } from '../ui/bits'
import { level, LEVELS_PER, pathKey, starsFor, WORLDS } from '../lib/path'
import { Practice } from '../ui/Practice'
import { Stars } from './PathMap'
import { CoachChat } from '../ui/Coach'
import { weakThemes } from './Puzzles'

interface Item extends Puzzle { setup: boolean; card?: { kind: string; key: string }; playedSan?: string; why?: Why }
type Phase = 'load' | 'intro' | 'solve' | 'reply' | 'wrong' | 'done' | 'shown' | 'over' | 'empty'
const CORE = ['fork', 'pin', 'hangingPiece', 'mateIn2', 'discoveredAttack', 'skewer', 'deflection', 'backRankMate', 'trappedPiece', 'defensiveMove']

export function Solve({ mode }: { mode: PuzzleMode }) {
  const stats = useStore((s) => s.stats)!
  const rush = mode.kind === 'rush'
  const lv = mode.kind === 'path' ? level(mode.world, mode.level) : null
  const [item, setItem] = useState<Item | null>(null)
  // Every move on the board so far. `ply` is the one being looked at, so earlier moves can be replayed.
  const [line, setLine] = useState<Step[]>([])
  const [ply, setPly] = useState(0)
  const [i, setI] = useState(0)
  const [phase, setPhase] = useState<Phase>('load')
  const [hint, setHint] = useState(0)
  const [rating, setRating] = useState<{ after: number; delta: number } | null>(null)
  const [run, setRun] = useState({ streak: 0, solved: 0, total: 0, strikes: 0 })
  const [expl, setExpl] = useState<{ san: string; uci: string; points: Point[] }[] | null>(null)
  const [ask, setAsk] = useState(false)
  const [hover, setHover] = useState<Point | null>(null)
  const [left, setLeft] = useState(rush ? (mode as any).seconds : 0)
  const [score, setScore] = useState<{ best: number; record: boolean } | null>(null)
  const [msg, setMsg] = useState('')
  const [why, setWhy] = useState<{ title: string; points: Point[] } | null>(null)
  const [prac, setPrac] = useState(false)
  const misses = useRef(0)
  const queue = useRef<Item[] | null>(null)
  const failed = useRef(false), hinted = useRef(false), t0 = useRef(0), tok = useRef(0)
  const runRef = useRef(run); runRef.current = run
  const phaseRef = useRef(phase); phaseRef.current = phase

  const put = useCallback((l: Step[]) => { setLine(l); setPly(l.length) }, [])
  const at = (n: number) => (n ? line[n - 1].fen : item?.fen ?? '')
  const live = ply === line.length
  const fen = at(line.length), shown = at(ply)
  const me = item ? (item.setup ? other(turn(item.fen)) : turn(item.fen)) : 'white'

  const next = useCallback(async () => {
    const t = ++tok.current
    setPhase('load'); setExpl(null); setRating(null); setHint(0); setAsk(false); setHover(null); setWhy(null); failed.current = false; hinted.current = false
    try {
      let p: Item
      if (lv && runRef.current.total >= lv.count) return over()
      if (mode.kind === 'mistakes' || mode.kind === 'review') {
        if (!queue.current) {
          const kind = mode.kind === 'mistakes' ? 'mistake' : 'puzzle'
          const cards = await call<any[]>('cards', { kind, due: true, limit: 40 })
          queue.current = await Promise.all(cards.map(async (c): Promise<Item> => kind === 'mistake'
            ? { id: c.key, fen: c.data.fen, moves: [c.data.best], rating: 0, themes: [], opening: null, setup: false, playedSan: c.data.playedSan, why: c.data.why, card: { kind, key: c.key } }
            : { ...(await call<Puzzle>('puzzle', { id: c.key })), setup: true, card: { kind, key: c.key } }))
        }
        const q = queue.current.shift(); if (!q) { setPhase('empty'); refresh(); return }
        p = q
      } else if (mode.kind === 'list') {
        queue.current ??= await Promise.all(mode.ids.map(async (id): Promise<Item> => ({ ...(await call<Puzzle>('puzzle', { id })), setup: true })))
        const q = queue.current.shift(); if (!q) { setPhase('empty'); refresh(); return }
        p = q
      } else if (lv) {
        p = { ...(await call<Puzzle>('puzzle_next', { theme: lv.theme, rating: lv.rating, spread: 50 })), setup: true }
      } else {
        const n = runRef.current.solved
        const weak = mode.kind === 'weak' ? weakThemes(useStore.getState().stats!) : []
        const pool = weak.length >= 2 ? weak : [...weak, ...CORE]
        const args = rush ? { theme: 'all', rating: 500 + n * 45 + Math.max(0, n - 20) * 20, spread: 40 } : mode.kind === 'weak' ? { theme: pool[Math.floor(Math.random() * Math.min(pool.length, 6))] } : { theme: (mode as any).theme, offset: (mode as any).offset, spread: 70, opening: (mode as any).opening, side: (mode as any).side }
        p = { ...(await call<Puzzle>('puzzle_next', args)), setup: true }
      }
      if (t !== tok.current) return
      setItem(p); put([]); setI(0)
      if (p.setup) {
        setPhase('intro')
        setTimeout(() => { if (t !== tok.current) return; const s = play(p.fen, p.moves[0])!; put([s]); setI(1); moveSound(s.san); setPhase('solve'); t0.current = performance.now() }, rush ? 250 : 550)
      } else { setPhase('solve'); t0.current = performance.now() }
    } catch (e) { if (t === tok.current) { setMsg(String(e)); setPhase('empty') } }
  }, []) // eslint-disable-line
  useEffect(() => { next(); return () => { tok.current++; refresh() } }, [next])

  const over = useCallback(async () => {
    tok.current++; setPhase('over'); sound('end')
    if (mode.kind === 'path') {
      const n = starsFor(misses.current, lv!.count)
      if (n) try { const d = (await call('kv_get', { key: 'path' })) ?? {}, k = pathKey(mode.world, mode.level); await call('kv_set', { key: 'path', value: { ...d, [k]: Math.max(d[k] ?? 0, n) } }) } catch (e) { fail(e) }
      return
    }
    try { setScore(await call('score', { mode: `rush${(mode as any).seconds}`, value: runRef.current.solved })) } catch (e) { fail(e) }
  }, []) // eslint-disable-line
  useEffect(() => {
    if (!rush || !(mode as any).seconds) return
    const h = setInterval(() => { if (phaseRef.current === 'over') return; setLeft((l: number) => { if (l <= 1) { clearInterval(h); over(); return 0 } return l - 1 }) }, 1000)
    return () => clearInterval(h)
  }, [over]) // eslint-disable-line

  const record = async (solved: boolean) => {
    if (!item) return
    if (item.card) { await call('card_grade', { ...item.card, ok: solved && !hinted.current }); if (item.card.kind === 'mistake') return }
    const r = await call('puzzle_attempt', { id: item.id, rating: item.rating, themes: item.themes.join(' '), solved, ms: Math.round(performance.now() - t0.current), mode: mode.kind === 'review' ? 'review' : mode.kind, rated: (mode.kind === 'train' || mode.kind === 'weak') && !(solved && hinted.current) })
    if (r) { setRating(r); useStore.setState((s) => ({ stats: s.stats && { ...s.stats, puzzle: { ...s.stats.puzzle, r: r.after } } })) }
  }
  const explain = (p: Item) => { if (!rush) call('coach_line', { fen: p.setup ? play(p.fen, p.moves[0])!.fen : p.fen, moves: p.setup ? p.moves.slice(1) : p.moves, hero: me }).then(setExpl).catch(fail) }

  /** Why the tried move fails, without giving the solution away. */
  const explainWrong = async (p: Item, from: string, s: Step) => {
    const t = tok.current
    try {
      const f = await call<Feedback>('coach_move', { fen: from, uci: s.uci, hero: me })
      if (t !== tok.current || p !== item) return
      const reply = play(s.fen, f.eval.pv[0] ?? ''), poor = f.loss >= 5
      const points = poor ? f.why.points.filter((x) => x.kind !== 'better') : []
      const demo: Demo = { label: 'Show what happens', fen: from, moves: [s.uci, ...f.eval.pv.slice(0, 3)], at: 1, marks: [] }
      if (!points.length) points.push({ kind: 'reply', text: reply ? `Your opponent answers ${reply.san}${poor ? ', and the chance is gone.' : ' and stays in the game.'}` : 'It ends the game without a win.', squares: [], demo })
      else if (!points.some((x) => x.demo)) points[0] = { ...points[0], demo }
      setWhy({ title: poor ? `Why ${s.san} fails` : `${s.san} is playable, but something much stronger is there`, points })
    } catch (e) { fail(e) }
  }
  const onMove = async (uci: string) => {
    if (!item || phase !== 'solve') return
    const s = play(fen, uci); if (!s) return
    const now = [...line, s]
    put(now); moveSound(s.san)
    const want = item.moves[i]
    let ok = s.uci === want || pos(s.fen).isCheckmate()
    if (!ok && item.card?.kind === 'mistake') { try { ok = (await call('coach_move', { fen, uci: s.uci, hero: me })).loss < 3 } catch (e) { fail(e) } }
    if (!ok) {
      sound('bad'); setPhase('wrong')
      if (!failed.current) {
        failed.current = true; misses.current++; record(false).catch(fail)
        const r = { streak: 0, solved: runRef.current.solved, total: runRef.current.total + 1, strikes: runRef.current.strikes + 1 }; setRun(r); runRef.current = r
        if (rush) { const t = tok.current; setTimeout(() => { if (t !== tok.current) return; if (r.strikes >= 3) over(); else next() }, 700); return }
      }
      explainWrong(item, fen, s)
      return
    }
    if (i + 1 >= item.moves.length || pos(s.fen).isCheckmate()) {
      setPhase('done')
      if (!failed.current) { sound('good'); record(true).catch(fail); const r = { ...runRef.current, streak: runRef.current.streak + 1, solved: runRef.current.solved + 1, total: runRef.current.total + 1 }; setRun(r); runRef.current = r }
      if (rush) { const t = tok.current; setTimeout(() => t === tok.current && next(), 350) } else explain(item)
      return
    }
    setPhase('reply')
    const t = tok.current
    setTimeout(() => { if (t !== tok.current) return; const r = play(s.fen, item.moves[i + 1])!; put([...now, r]); setI(i + 2); moveSound(r.san); setHint(0); setPhase('solve') }, 380)
  }
  const solved = () => { const l: Step[] = []; for (let k = 0; k < i; k++) l.push(play(l.length ? l[k - 1].fen : item!.fen, item!.moves[k])!); return l }
  const again = () => { put(solved()); setWhy(null); setPhase('solve') }
  const show = async () => {
    if (!failed.current) { failed.current = true; misses.current++; record(false).catch(fail); const r = { ...runRef.current, streak: 0, total: runRef.current.total + 1 }; setRun(r); runRef.current = r }
    const t = tok.current; let l = solved(); put(l); setWhy(null); setPhase('shown'); explain(item!)
    for (let k = i; k < item!.moves.length; k++) { await new Promise((r) => setTimeout(r, 650)); if (t !== tok.current) return; const s = play(l.length ? l[l.length - 1].fen : item!.fen, item!.moves[k])!; l = [...l, s]; put(l); moveSound(s.san) }
  }
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input')) return; if ((e.key === 'Enter' || e.key === ' ') && ['done', 'shown'].includes(phaseRef.current) && !rush) { e.preventDefault(); next() } }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [next, rush])

  const arrows: Arrow[] = []
  if (item && phase === 'solve' && live && hint) { const u = item.moves[i]; arrows.push(hint === 1 ? { from: u.slice(0, 2), brush: 'hint' } : { from: u.slice(0, 2), to: u.slice(2, 4) }) }
  if (hover) hover.squares.forEach((s) => arrows.push({ from: s, brush: 'hint' }))
  const title = lv && mode.kind === 'path' ? `${WORLDS[mode.world].name}: ${lv.name}` : mode.kind === 'list' ? mode.title : mode.kind === 'train' ? mode.opening ?? THEME_NAME[mode.theme] ?? 'Mixed puzzles' : mode.kind === 'weak' ? 'Weak spots' : mode.kind === 'review' ? 'Failed puzzles' : mode.kind === 'mistakes' ? 'Your own mistakes' : (mode as any).seconds ? 'Rush' : 'Survival'
  const finished = phase === 'done' || phase === 'shown'

  const home = () => go({ page: mode.kind === 'path' ? 'path' : mode.kind === 'list' ? 'history' : mode.kind === 'train' && mode.opening ? 'popenings' : 'puzzles' })
  if (phase === 'over' && lv && mode.kind === 'path') {
    const n = starsFor(misses.current, lv.count), last = mode.level === LEVELS_PER - 1
    const nx = last ? { world: mode.world + 1, level: 0 } : { world: mode.world, level: mode.level + 1 }
    const more = n > 0 && nx.world < WORLDS.length
    return (
      <div className="page center"><div className="result"><Stars n={n} size={54} /><h2>{n === 3 ? 'Perfect' : n ? (last ? `${WORLDS[mode.world].name} is done` : 'Level complete') : 'So close'}</h2>
        <p className="dim">{misses.current ? `${misses.current} of ${lv.count} missed.` : `All ${lv.count} solved first time.`} {n === 3 ? '' : n ? 'Come back any time for three stars.' : 'Miss at most half of them to pass.'}</p>
        <div className="row center"><button className="btn" onClick={home}>Map</button><button className={`btn ${more ? '' : 'primary'}`} onClick={() => go({ page: 'solve', mode, key: Date.now() })}>Play again</button>{more && <button className="btn primary" onClick={() => go({ page: 'solve', mode: { kind: 'path', ...nx }, key: Date.now() })}>Next level</button>}</div></div></div>)
  }
  if (phase === 'over') return (
    <div className="page center"><div className="result"><h1 className="huge">{run.solved}</h1><h2>{score?.record ? 'New personal best' : run.solved ? 'Good run' : 'Warm-up done'}</h2><p className="dim">{run.solved === 1 ? '1 puzzle' : `${run.solved} puzzles`} solved{score ? ` · best ${score.best}` : ''}</p><div className="row center"><button className="btn" onClick={() => go({ page: 'puzzles' })}>All puzzles</button><button className="btn primary" onClick={() => go({ page: 'solve', mode, key: Date.now() })}>Go again</button></div></div></div>)
  if (phase === 'empty') return (
    <div className="page center"><div className="result"><h2>{msg ? 'No puzzle found' : 'All caught up'}</h2><p className="dim">{msg || (run.total ? `You went through ${run.total}. ${mode.kind === 'list' ? '' : 'They come back when it is time to see them again.'}` : 'Nothing is due right now.')}</p><button className="btn primary" onClick={home}>Back</button></div></div>)
  return (
    <div className="page table">
      <div className="stage solo"><div className="boardrow">{shown ? <Board fen={shown} orientation={me} lastMove={ply ? line[ply - 1].uci : null} movable={phase === 'solve' && live ? me : null} onMove={onMove} arrows={arrows} /> : <div className="board ph" />}</div></div>
      <aside className="panel">
        <div className="ptop"><button className="icon" title="Back" onClick={home}><ArrowLeft weight="bold" /></button><div className="ttl"><b>{title}</b><span className="dim">{rush ? 'Three strikes and you are out' : lv ? `Puzzle ${Math.min(lv.count, run.total + (finished || phase === 'wrong' || failed.current ? 0 : 1))} of ${lv.count}` : mode.kind === 'list' ? 'Unrated practice' : mode.kind === 'mistakes' ? 'From your reviewed games' : <>Your rating <Rating r={rating?.after ?? stats.puzzle.r} rd={stats.puzzle.rd} /></>}</span></div></div>
        <div className="pbody">{ask && item ? <CoachChat fen={shown} start={item.fen} moves={line.slice(0, ply).map((m) => m.uci)} hero={me} context={`This is a tactics puzzle. Starting position FEN: ${item.fen}. The solution is ${expl?.map((x) => x.san).join(' ')}. Findings: ${expl?.flatMap((x) => x.points.map((p) => `${x.san}: ${p.text}`)).join(' ')}`} suggestions={['Why does this work?', 'How do I spot this next time?']} /> : (
          <div className="scroll pad stack">
            <div className={`turn ${phase}`}>
              {phase === 'load' || phase === 'intro' ? <Spinner /> : phase === 'wrong' ? <X size={24} weight="bold" /> : finished && phase === 'done' ? <Check size={24} weight="bold" /> : <span className={`side ${me}`} />}
              <div><b>{phase === 'wrong' ? 'That is not it' : phase === 'done' ? (failed.current ? 'Got there' : hinted.current ? 'Solved with a hint' : 'Solved') : phase === 'shown' ? 'The solution' : phase === 'reply' ? 'Right. Keep going' : `${me === 'white' ? 'White' : 'Black'} to move`}</b>
                <span>{phase === 'wrong' ? 'What does your opponent do next?' : finished ? (rating ? `${rating.delta >= 0 ? '+' : '−'}${Math.abs(rating.delta)} rating` : hinted.current ? 'Rating unchanged' : 'Press Enter for the next one') : item?.card?.kind === 'mistake' ? `You played ${item.playedSan} in your game. Find something better.` : 'Find the best move'}</span></div>
            </div>
            {phase === 'wrong' && !rush && (why ? <div className="refute"><h3>{why.title}</h3><Points points={why.points} onHover={setHover} /></div> : <p className="dim"><Spinner /> Working out why</p>)}
            {lv && <div className="pips">{Array.from({ length: lv.count }, (_, k) => <i key={k} className={k < run.total ? 'on' : ''} />)}</div>}
            {rush && <div className="rush"><div><b>{run.solved}</b><span>solved</span></div>{(mode as any).seconds > 0 && <div><b className={left < 20 ? 'low' : ''}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b><span>left</span></div>}<div className="strikes">{[0, 1, 2].map((k) => <X key={k} size={24} weight="bold" className={k < run.strikes ? 'on' : ''} />)}</div></div>}
            {!rush && !lv && run.total > 0 && <div className="session"><span><Fire weight="fill" />{run.streak} in a row</span><span>{run.solved} of {run.total} solved</span></div>}
            {finished && !rush && expl && <div className="sol"><h3>Why it works</h3>{expl.filter((x) => x.points.length).map((x, k) => <div key={k} className="solm"><b>{x.san}</b><Points points={x.points.slice(0, 2)} onHover={setHover} /></div>)}</div>}
            {finished && item && item.themes.length > 0 && <div className="chips wrap still">{item.themes.filter((t) => THEME_NAME[t]).map((t) => <button key={t} title="Train this theme" onClick={() => go({ page: 'solve', mode: { kind: 'train', theme: t, offset: 0 }, key: Date.now() })}>{THEME_NAME[t]}</button>)}<span className="dim">Puzzle rating {item.rating}</span></div>}
          </div>)}
        </div>
        <NavBar ply={ply} total={line.length} onPly={setPly}>{!live && <button className="btn sm" onClick={() => setPly(line.length)}>Back to the puzzle</button>}</NavBar>
        {!rush && <div className="foot row">
          {finished ? <>
            <button className="btn" onClick={() => setAsk(!ask)}>{ask ? 'Solution' : 'Ask the coach'}</button>
            <button className="btn" title="Play it out against the engine" onClick={() => setPrac(true)}><Robot /></button>
            <button className="btn" title="Open in analysis" onClick={() => go({ page: 'analysis', fen: item!.setup ? play(item!.fen, item!.moves[0])!.fen : item!.fen, orientation: me, key: Date.now() })}><MagnifyingGlass /></button>
            <button className="btn primary grow" onClick={next}>{lv && run.total >= lv.count ? 'Finish' : 'Next'}<ArrowRight weight="bold" /></button></>
          : phase === 'wrong' ? <><button className="btn" onClick={show}><Eye />Solution</button><button className="btn primary grow" onClick={again}>Try again</button></>
          : <><button className="btn grow" disabled={phase !== 'solve' || hint > 1} onClick={() => { hinted.current = true; setHint(hint + 1) }}><Lightbulb />{hint ? 'Show the move' : 'Hint'}</button><button className="btn" disabled={phase !== 'solve'} onClick={show}><Eye />Solution</button></>}
        </div>}
      </aside>
      {prac && <Practice fen={shown} side={me} back={{ page: 'solve', mode, key: Date.now() }} onClose={() => setPrac(false)} />}
    </div>
  )
}
