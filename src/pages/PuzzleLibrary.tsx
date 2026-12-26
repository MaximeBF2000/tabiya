import { useEffect, useState } from 'react'
import { ArrowLeft, Check, X } from '@phosphor-icons/react'
import { call, type Puzzle } from '../lib/api'
import { other, play, turn } from '../lib/chess'
import { THEME_NAME } from '../lib/content'
import { fail, go, useStore } from '../lib/store'
import { ago, Seg, Spinner } from '../ui/bits'
import { Board } from '../ui/Board'
import { LEVELS, solve } from './Puzzles'

const Back = ({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) => (
  <header className="head"><div className="row top"><button className="icon" title="Back to puzzles" onClick={() => go({ page: 'puzzles' })}><ArrowLeft weight="bold" /></button><div><h1>{title}</h1><p className="dim">{text}</p></div></div>{children}</header>)

interface Row { solved: boolean; ts: number; tries: number; ok: number; ms: number; puzzle: Puzzle }
export function History() {
  const [filter, setFilter] = useState<'all' | 'failed' | 'solved'>('all')
  const [theme, setTheme] = useState('all')
  const [d, setD] = useState<{ total: number; rows: Row[] } | null>(null)
  const themes = useStore((s) => s.stats!.themes)
  const load = (offset = 0) => call<{ total: number; rows: Row[] }>('puzzle_history', { filter, theme, offset, limit: 24 })
  useEffect(() => { let on = true; setD(null); load().then((r) => on && setD(r)).catch(fail); return () => { on = false } }, [filter, theme]) // eslint-disable-line
  const mine = themes.filter((t) => THEME_NAME[t.theme]).sort((a, b) => b.n - a.n)
  return (
    <div className="page scroll"><div className="wrap">
      <Back title="Puzzle history" text="Every puzzle you have tried. Click one to solve it again; retries never change your rating." />
      <div className="row filters"><Seg label="Result" value={filter} onChange={setFilter} options={[['all', 'All'], ['failed', 'Missed'], ['solved', 'Solved']]} />
        <select aria-label="Theme" value={theme} onChange={(e) => setTheme(e.target.value)}><option value="all">All themes</option>{mine.map((t) => <option key={t.theme} value={t.theme}>{THEME_NAME[t.theme]} ({t.n})</option>)}</select>
        <span className="grow" />{d && d.rows.length > 1 && <button className="btn primary" onClick={() => solve({ kind: 'list', ids: d.rows.map((r) => r.puzzle.id), title: 'From your history' })}>Retry these {d.rows.length}</button>}</div>
      {!d ? <Spinner /> : !d.rows.length ? <div className="blank"><h2>Nothing here yet</h2><p className="dim">{filter === 'all' && theme === 'all' ? 'Solve a few puzzles and they will show up here.' : 'No puzzle matches these filters.'}</p></div> : <>
        <div className="hist">{d.rows.map((r) => {
          const s = play(r.puzzle.fen, r.puzzle.moves[0])!
          return <button key={r.puzzle.id} className="hcard" onClick={() => solve({ kind: 'list', ids: [r.puzzle.id], title: 'From your history' })}>
            <div className="mini hm"><Board fen={s.fen} orientation={other(turn(r.puzzle.fen))} lastMove={s.uci} /></div>
            <span className="row"><b className={r.solved ? 'up' : 'down'}>{r.solved ? <Check weight="bold" /> : <X weight="bold" />}{r.solved ? 'Solved' : 'Missed'}</b><span className="grow" /><span className="dim">{r.puzzle.rating}</span></span>
            <span className="dim">{r.puzzle.themes.map((t) => THEME_NAME[t]).filter((t) => t && !['Opening', 'Middlegame', 'Endgame'].includes(t)).slice(0, 2).join(', ') || 'Mixed'}</span>
            <span className="dim">{ago(r.ts)}{r.tries > 1 ? ` · ${r.ok} of ${r.tries} tries` : ''}</span>
          </button>
        })}</div>
        <div className="row center more"><span className="dim">{d.rows.length} of {d.total}</span>{d.rows.length < d.total && <button className="btn" onClick={() => load(d.rows.length).then((r) => setD({ total: r.total, rows: [...d.rows, ...r.rows] })).catch(fail)}>Show more</button>}</div>
      </>}
    </div></div>
  )
}

interface Op { key: string; name: string; n: number; games: number; white: number; wins: number; draws: number }
export function PuzzleOpenings() {
  const [ops, setOps] = useState<Op[] | null>(null)
  const [side, setSide] = useState<'both' | 'white' | 'black'>('both')
  const [level, setLevel] = useState(0)
  const [q, setQ] = useState('')
  useEffect(() => { call<Op[]>('puzzle_openings').then(setOps).catch(fail) }, [])
  const hit = ops?.filter((o) => o.name.toLowerCase().includes(q.toLowerCase())) ?? []
  const mine = hit.filter((o) => o.games), rest = hit.filter((o) => !o.games)
  const card = (o: Op) => <button key={o.key} className="theme" onClick={() => solve({ kind: 'train', theme: 'all', offset: level, opening: o.name, side: side === 'both' ? undefined : side })}><b>{o.name}</b>{o.games > 0 && <span>{o.games} game{o.games > 1 ? 's' : ''}, {Math.round(((o.wins + o.draws / 2) / o.games) * 100)}% score</span>}<em>{o.n.toLocaleString('en-GB')} puzzles</em></button>
  return (
    <div className="page scroll"><div className="wrap">
      <Back title="Puzzles by opening" text="Tactics that really happened in each opening, so you know what to look for in your own games." />
      <div className="row filters"><input placeholder="Search openings" aria-label="Search openings" value={q} onChange={(e) => setQ(e.target.value)} /><Seg label="Solve as" value={side} onChange={setSide} options={[['both', 'Both sides'], ['white', 'White'], ['black', 'Black']]} /><Seg label="Difficulty" value={level} onChange={setLevel} options={LEVELS} /></div>
      {!ops ? <Spinner /> : <>
        {mine.length > 0 && <section className="tgroup"><h3>Openings you play</h3><div className="themes">{mine.map(card)}</div></section>}
        <section className="tgroup"><h3>{mine.length ? 'All others' : 'All openings'}</h3><div className="themes">{rest.map(card)}</div>{!hit.length && <p className="dim">No opening matches “{q}”.</p>}</section>
      </>}
    </div></div>
  )
}
