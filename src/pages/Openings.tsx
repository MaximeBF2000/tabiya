import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Barbell, BookOpen, Books, Check, Robot } from '@phosphor-icons/react'
import { call } from '../lib/api'
import { fromSans, play, START, turn } from '../lib/chess'
import { BOTS, OPENINGS, type Opening } from '../lib/content'
import { fail, go, refresh, useStore } from '../lib/store'
import { moveSound, sound } from '../lib/sound'
import { Board, type Arrow } from '../ui/Board'
import { MoveList, NavBar, Seg } from '../ui/bits'
import { suggested } from './Play'

const key = (o: Opening, i: number) => `${o.id}/${i}`
export function Openings({ id }: { id?: string }) {
  const [side, setSide] = useState<'all' | 'white' | 'black'>('all')
  const [cards, setCards] = useState<Record<string, { reps: number; due: number }>>({})
  const load = () => call<any[]>('cards', { kind: 'opening', due: false, limit: 500 }).then((c) => setCards(Object.fromEntries(c.map((x) => [x.key, x])))).catch(fail)
  useEffect(() => { load() }, [])
  const o = OPENINGS.find((x) => x.id === id)
  if (o) return <Trainer key={o.id} o={o} cards={cards} reload={load} />
  const now = Date.now() / 1000
  return (
    <div className="page scroll"><div className="wrap">
      <header className="head"><div><h1>Openings</h1><p className="dim">Learn the ideas, then recall the moves from memory. Lines come back just before you forget them.</p></div><div className="row"><button className="btn" onClick={() => go({ page: 'analysis', tab: 'explorer', key: Date.now() })}><Books />Opening explorer</button><Seg label="Side" value={side} onChange={setSide} options={[['all', 'All'], ['white', 'White'], ['black', 'Black']]} /></div></header>
      <div className="ops">
        {OPENINGS.filter((x) => side === 'all' || x.side === side).map((x) => {
          const known = x.lines.filter((_, i) => (cards[key(x, i)]?.reps ?? 0) > 0).length, due = x.lines.filter((_, i) => cards[key(x, i)] && cards[key(x, i)].due <= now).length
          const f = fromSans(START, x.lines[0].moves.split(' ').slice(0, x.side === 'white' ? 5 : 6)); const l = f[f.length - 1]
          return <button key={x.id} className="op" onClick={() => go({ page: 'openings', id: x.id })}><div className="mini"><Board fen={l.fen} orientation={x.side} lastMove={l.uci} /></div><div><b>{x.name}</b><span className="dim">{x.side === 'white' ? 'White' : 'Black'} · {x.level}</span><p>{x.summary}</p><em>{due ? `${due} to repeat` : `${known} of ${x.lines.length} lines learned`}</em></div></button>
        })}
      </div>
    </div></div>
  )
}

function Trainer({ o, cards, reload }: { o: Opening; cards: Record<string, { reps: number; due: number }>; reload: () => void }) {
  const [li, setLi] = useState(0)
  const [mode, setMode] = useState<'learn' | 'drill'>('learn')
  const [ply, setPly] = useState(0)
  const [wrong, setWrong] = useState(0)
  const [slip, setSlip] = useState(false)
  const [done, setDone] = useState<number | null>(null)
  const stats = useStore((s) => s.stats)!
  const line = o.lines[li]
  const moves = useMemo(() => fromSans(START, line.moves.split(' ')), [line])
  const errs = useRef(0)
  const fen = ply ? moves[ply - 1].fen : START
  const mine = turn(fen) === o.side && ply < moves.length
  const reset = (m = mode, l = li) => { setMode(m); setLi(l); setPly(0); setWrong(0); setSlip(false); setDone(null); errs.current = 0 }

  useEffect(() => {
    if (ply >= moves.length || turn(fen) === o.side) return
    const t = setTimeout(() => { moveSound(moves[ply].san); setPly(ply + 1) }, ply ? 500 : 350)
    return () => clearTimeout(t)
  }, [ply, moves, mode, li]) // eslint-disable-line
  useEffect(() => {
    if (ply < moves.length || done !== null) return
    ;(async () => {
      sound('good')
      if (mode === 'learn') { setDone(0); return }
      await call('card_add', { kind: 'opening', key: key(o, li), data: { o: o.id, i: li } })
      const r = await call('card_grade', { kind: 'opening', key: key(o, li), ok: errs.current <= 1 })
      setDone(errs.current <= 1 ? Math.max(1, Math.round(r?.days ?? 1)) : -1); reload(); refresh()
    })().catch(fail)
  }, [ply]) // eslint-disable-line
  const onMove = (uci: string) => {
    const s = play(fen, uci); if (!s) return
    if (s.uci === moves[ply].uci) { moveSound(s.san); setPly(ply + 1); setWrong(0); setSlip(false) }
    else { sound('bad'); if (!wrong) errs.current++; setWrong(wrong + 1); setSlip(true) }
  }
  const reveal = mode === 'learn' || wrong >= 2
  const u = mine ? moves[ply].uci : null
  const arrows: Arrow[] = u && reveal ? [{ from: u.slice(0, 2), to: u.slice(2, 4) }] : []
  const note = line.notes[String(ply + 1)], prev = [ply, ply - 1].map((n) => line.notes[String(n)] && { san: moves[n - 1].san, t: line.notes[String(n)] }).find(Boolean)
  const vs = suggested(stats.play.r)
  return (
    <div className="page table">
      <div className="stage solo"><div className="boardrow"><Board key={`${li}${mode}`} fen={fen} orientation={o.side} lastMove={ply ? moves[ply - 1].uci : null} movable={mine ? o.side : null} onMove={onMove} arrows={arrows} /></div></div>
      <aside className="panel">
        <div className="ptop"><button className="icon" title="All openings" onClick={() => go({ page: 'openings' })}><ArrowLeft weight="bold" /></button><div className="ttl"><b>{o.name}</b><span className="dim">{o.eco} · play {o.side}</span></div></div>
        <div className="pbody scroll pad stack">
          <div className="lines">{o.lines.map((l, i) => <button key={l.name} className={i === li ? 'on' : ''} onClick={() => reset(mode, i)}><span>{l.name}</span>{(cards[key(o, i)]?.reps ?? 0) > 0 && <Check weight="bold" />}</button>)}</div>
          <Seg label="Mode" value={mode} onChange={(m) => reset(m)} options={[['learn', <><BookOpen />Learn</>], ['drill', <><Barbell />Recall</>]]} />
          {done !== null ? <div className="note good"><b>{mode === 'learn' ? 'Line complete' : done < 0 ? 'Worth another go' : 'Remembered'}</b>{mode === 'learn' ? 'Now play it from memory.' : done < 0 ? 'More than one slip. It will come back in ten minutes.' : `See you again in ${done} day${done > 1 ? 's' : ''}.`}</div>
            : mine ? <div className="now"><h3>{slip ? 'Not in this line' : mode === 'learn' ? `Play ${moves[ply].san}` : 'Your move'}</h3><p>{reveal ? note : slip ? 'Try once more. The next miss shows you the move.' : 'What comes next?'}</p></div>
            : <div className="now"><h3>{o.side === 'white' ? 'Black' : 'White'} replies</h3></div>}
          {prev && done === null && <p className="dim"><b>{prev.san}</b> {prev.t}</p>}
          <div className="note"><b>Plans to remember</b><ul>{o.plans.map((p) => <li key={p}>{p}</li>)}</ul></div>
          <MoveList start={START} moves={mode === 'learn' ? moves.slice(0, ply) : moves.slice(0, ply)} ply={ply} />
        </div>
        <NavBar ply={ply} total={ply} onPly={(n) => { if (mode === 'learn') setPly(n) }} />
        <div className="foot row">
          {done !== null && <button className="btn primary grow" onClick={() => mode === 'learn' ? reset('drill') : reset('drill', done < 0 ? li : (li + 1) % o.lines.length)}>{mode === 'learn' ? 'Recall it' : done < 0 ? 'Try again' : 'Next line'}</button>}
          <button className={`btn ${done === null ? 'grow' : ''}`} onClick={() => go({ page: 'game', key: Date.now(), config: { bot: BOTS.find((b) => b.id === vs.id)!, color: o.side, base: 0, inc: 0, assist: 'coach', moves: moves.slice(0, Math.min(moves.length, 8)).map((m) => m.uci) } })}><Robot />Play it against {vs.name}</button>
        </div>
      </aside>
    </div>
  )
}
