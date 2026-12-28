import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ChatCircleDots, GraduationCap, ListNumbers, Robot, Target, MagnifyingGlass } from '@phosphor-icons/react'
import { call, on, type GameRow, type MoveClass, type Point, type Review as R } from '../lib/api'
import { evalText, other, play, steps, toPgn, turn, winPct } from '../lib/chess'
import { CLASSES } from '../lib/content'
import { fail, go, refresh } from '../lib/store'
import { moveSound, sound } from '../lib/sound'
import { Board, type Arrow } from '../ui/Board'
import { Avatar, ClassBadge, CopyButton, EvalBar, MeAvatar, MoveList, NavBar, Spinner, WhyCard } from '../ui/bits'
import { CoachChat } from '../ui/Coach'
import { EvalGraph } from '../ui/charts'
import { botOf, SITE } from './Games'
import { AutoPlay } from '../ui/AutoPlay'
import { Practice } from '../ui/Practice'

const BAD: MoveClass[] = ['mistake', 'miss', 'blunder']
export function Review({ id }: { id: number }) {
  const [g, setG] = useState<GameRow | null>(null)
  const [rev, setRev] = useState<R | null>(null)
  const [prog, setProg] = useState(0)
  const [ply, setPly] = useState(0)
  const [flip, setFlip] = useState(false)
  const [tab, setTab] = useState<'coach' | 'moves' | 'ask'>('coach')
  const [hover, setHover] = useState<Point | null>(null)
  const [showBest, setShowBest] = useState(true)
  const [prac, setPrac] = useState(false)
  const [retry, setRetry] = useState<{ at: number; state: 'try' | 'wrong' | 'right' } | null>(null)

  useEffect(() => {
    let live = true
    const off = on('review', (e) => live && e.id === id && setProg(e.done / e.total))
    ;(async () => {
      try {
        const row = await call<GameRow>('game', { id }); if (!live) return
        setG(row)
        let r = row.review
        if (!r && row.moves) { r = await call<R>('review', { id, startFen: row.startFen, moves: row.moves.split(' '), hero: row.color, depth: 16 }); refresh() }
        if (live) setRev(r)
      } catch (e) { fail(e) }
    })()
    return () => { live = false; off() }
  }, [id])

  const start = g?.startFen ?? ''
  const moves = useMemo(() => (g ? steps(g.startFen, g.moves ? g.moves.split(' ') : []) : []), [g])
  if (!g) return <div className="page center"><Spinner /></div>
  const me = g.color, orientation = flip ? other(me) : me
  const bot = botOf(g)
  const fenAt = (n: number) => (n ? moves[n - 1].fen : start)
  const p = rev && ply ? rev.plies[ply - 1] : null
  const isMine = (i: number) => turn(fenAt(i)) === me
  const errors = rev?.plies.map((x, i) => (BAD.includes(x.class) && isMine(i) ? i : -1)).filter((i) => i >= 0) ?? []
  const nextErr = errors.find((i) => i >= ply)

  const onRetry = async (uci: string) => {
    if (!retry || !rev) return
    const x = rev.plies[retry.at]; const s = play(fenAt(retry.at), uci); if (!s) return
    let ok = s.uci === x.best
    if (!ok) { try { const f = await call('coach_move', { fen: fenAt(retry.at), uci: s.uci, hero: me }); ok = f.loss < 3 } catch (e) { fail(e) } }
    sound(ok ? 'good' : 'bad'); moveSound(s.san)
    setRetry({ ...retry, state: ok ? 'right' : 'wrong' })
  }
  const startRetry = () => { const i = nextErr ?? errors[0]; if (i === undefined) return; setPly(i); setRetry({ at: i, state: 'try' }); setTab('coach') }

  const arrows: Arrow[] = []
  if (hover?.squares.length) { if (hover.squares.length === 2) arrows.push({ from: hover.squares[0], to: hover.squares[1], brush: hover.kind === 'better' ? 'best' : 'threat' }); else hover.squares.forEach((s) => arrows.push({ from: s, brush: 'hint' })) }
  else if (retry?.state === 'right') { const b = rev!.plies[retry.at].best; arrows.push({ from: b.slice(0, 2), to: b.slice(2, 4) }) }
  else if (!retry && p && showBest && p.best && p.best !== p.uci && p.class !== 'book') arrows.push({ from: p.best.slice(0, 2), to: p.best.slice(2, 4) })

  const counts = (w: boolean) => { const c: Partial<Record<MoveClass, number>> = {}; rev?.plies.forEach((x, i) => { if ((turn(fenAt(i)) === 'white') === w) c[x.class] = (c[x.class] ?? 0) + 1 }); return c }
  const cw = counts(true), cb = counts(false)
  const acc = (c: 'white' | 'black') => rev && (c === 'white' ? rev.white : rev.black)

  return (
    <div className="page table">
      <div className="stage">
        <div className="strip">{orientation === me ? <Avatar bot={bot} size={34} /> : <MeAvatar size={34} />}<span className="nm">{orientation === me ? bot.name : 'You'}</span>{rev && <span className="acc">{acc(other(orientation))!.toFixed(0)}% accuracy</span>}</div>
        <div className="boardrow">
          <EvalBar line={rev ? (ply ? rev.plies[ply - 1].eval : rev.start) : null} orientation={orientation} />
          <Board fen={fenAt(ply)} orientation={orientation} lastMove={ply ? moves[ply - 1].uci : null} movable={retry && retry.state !== 'right' ? me : null} onMove={onRetry} arrows={arrows} badge={!retry && p ? { square: p.uci.slice(2, 4), cls: p.class } : null} />
        </div>
        <div className="strip">{orientation === me ? <MeAvatar size={34} /> : <Avatar bot={bot} size={34} />}<span className="nm">{orientation === me ? 'You' : bot.name}</span>{rev && <span className="acc">{acc(orientation)!.toFixed(0)}% accuracy</span>}</div>
      </div>
      <aside className="panel">
        <div className="ptop"><button className="icon" title="All games" onClick={() => go({ page: 'games' })}><ArrowLeft weight="bold" /></button><div className="ttl"><b>{g.opening ?? 'Game review'}</b><span className="dim">{g.source ? `${SITE[g.source]} · ` : ''}{g.result} · {g.termination ?? 'Unfinished'}</span></div></div>
        {!rev ? <div className="pbody center stack">{moves.length ? <><div className="meter"><i style={{ width: `${prog * 100}%` }} /></div><p className="dim">Checking {moves.length} moves with Stockfish</p></> : <p className="dim">This game has no moves to review.</p>}</div> : <>
          <EvalGraph wins={[winPct(rev.start), ...rev.plies.map((x) => winPct(x.eval))]} classes={rev.plies.map((x) => x.class)} labels={rev.plies.map((x) => `${x.san}  ${evalText(x.eval)}`)} ply={ply} onPly={(n) => { setRetry(null); setPly(n) }} />
          <div className="tabs">
            <button className={tab === 'coach' ? 'on' : ''} onClick={() => setTab('coach')}><GraduationCap />Coach</button>
            <button className={tab === 'moves' ? 'on' : ''} onClick={() => setTab('moves')}><ListNumbers />Moves</button>
            <button className={tab === 'ask' ? 'on' : ''} onClick={() => setTab('ask')}><ChatCircleDots />Ask</button>
          </div>
          <div className="pbody">
            {tab === 'moves' && <MoveList start={start} moves={moves} ply={ply} onPly={(n) => { setRetry(null); setPly(n) }} classes={rev.plies.map((x) => x.class)} />}
            {tab === 'ask' && <CoachChat fen={fenAt(ply)} start={start} moves={moves.slice(0, ply).map((m) => m.uci)} hero={me} played={ply ? { fen: fenAt(ply - 1), uci: moves[ply - 1].uci, why: rev.plies[ply - 1].why } : null} suggestions={ply ? ['Explain this move', 'What should I learn from this?', 'What is the plan now?'] : ['What is the plan in this opening?']} />}
            {tab === 'coach' && <div className="scroll pad stack">
              {retry ? (
                <div className="now">
                  <h3>{retry.state === 'right' ? 'That is the move' : retry.state === 'wrong' ? 'Not quite, look again' : 'Find a better move'}</h3>
                  {retry.state === 'right' ? <WhyCard why={{ ...rev.plies[retry.at].why, headline: `${rev.plies[retry.at].bestSan} was the move to play.`, points: rev.plies[retry.at].why.points.filter((x) => x.kind === 'better') }} showLine={false} /> : <p>You played <b>{rev.plies[retry.at].san}</b> here. {me === 'white' ? 'White' : 'Black'} to move.</p>}
                  <div className="row"><button className="btn" onClick={() => { setPly(retry.at + 1); setRetry(null) }}>{retry.state === 'right' ? 'Back to review' : 'Show the answer'}</button>
                    {retry.state === 'right' && errors.some((i) => i > retry.at) && <button className="btn primary" onClick={() => { const i = errors.find((x) => x > retry.at)!; setPly(i); setRetry({ at: i, state: 'try' }) }}>Next mistake</button>}</div>
                </div>
              ) : p ? <WhyCard why={p.why} cls={p.class} fen={p.fen} onHover={setHover} /> : (
                <>
                  <div className="summary">
                    <div className="acc2"><div><b>{rev[me].toFixed(1)}</b><span>Your accuracy</span></div><div><b>{rev[other(me)].toFixed(1)}</b><span>{bot.name}</span></div></div>
                    <table><thead><tr><th /><th>You</th><th>{bot.name}</th></tr></thead><tbody>
                      {(['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'] as MoveClass[]).filter((k) => cw[k] || cb[k]).map((k) => { const [a, b] = me === 'white' ? [cw, cb] : [cb, cw]; return <tr key={k}><td><ClassBadge cls={k} size={18} />{CLASSES[k].label}</td><td>{a[k] ?? 0}</td><td>{b[k] ?? 0}</td></tr> })}
                    </tbody></table>
                  </div>
                  <p className="dim">{errors.length ? `${errors.length} moment${errors.length > 1 ? 's' : ''} cost you the most. Step through the game or fix them right now.` : 'No serious mistakes. Step through to see what you did well.'}</p>
                </>
              )}
            </div>}
          </div>
          <NavBar ply={ply} total={moves.length} onPly={(n) => { setRetry(null); if (n === ply + 1) moveSound(moves[n - 1].san); setPly(n) }} onFlip={() => setFlip(!flip)}>
            <AutoPlay plies={rev.plies} ply={ply} mine={isMine} disabled={!!retry} onPly={(n) => { if (n) moveSound(moves[n - 1].san); setTab((t) => (t === 'ask' ? 'coach' : t)); setPly(n) }} />
            <button className="icon" title="Play on from this position" onClick={() => setPrac(true)}><Robot weight="bold" /></button>
            <button className="icon" title="Open in analysis" onClick={() => go({ page: 'analysis', fen: start, moves: moves.slice(0, ply || undefined).map((m) => m.uci), orientation, key: Date.now() })}><MagnifyingGlass weight="bold" /></button>
            <label className="best-t"><input type="checkbox" checked={showBest} onChange={(e) => setShowBest(e.target.checked)} />Best</label>
          </NavBar>
          <div className="foot row">
            {errors.length > 0 ? <button className="btn primary grow" onClick={startRetry}><Target />Retry mistakes</button> : <span className="grow" />}
            {nextErr !== undefined && !retry && <button className="btn" onClick={() => setPly(nextErr + 1)}>Next mistake</button>}
            <CopyButton label="PGN" text={() => toPgn({ Event: g.source ? SITE[g.source] : 'Tabiya training', White: g.white, Black: g.black, Result: g.result, Date: new Date(g.ts * 1000).toISOString().slice(0, 10).replace(/-/g, '.') }, start, moves)} />
          </div>
        </>}
      </aside>
      {prac && <Practice fen={fenAt(ply)} side={me} back={{ page: 'review', id }} onClose={() => setPrac(false)} />}
    </div>
  )
}
