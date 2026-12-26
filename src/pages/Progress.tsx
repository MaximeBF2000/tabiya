import { MOTIF_NAME, MOTIF_THEME, THEME_NAME } from '../lib/content'
import { useStore } from '../lib/store'
import { Activity, Bar, LineChart } from '../ui/charts'
import { Rating } from '../ui/bits'
import { solve } from './Puzzles'

export function Progress() {
  const s = useStore((x) => x.stats)!
  const themes = s.themes.filter((t) => THEME_NAME[t.theme] && t.n >= 3).sort((a, b) => a.edge - b.edge)
  const maxErr = Math.max(1, ...s.errors.map((e) => e.n))
  const hist = (k: string) => s.history.filter((h) => h.kind === k).map((h) => ({ t: h.ts, v: h.value }))
  const puzzles = s.days.reduce((a, d) => a + d.puzzles, 0), solved = s.days.reduce((a, d) => a + d.solved, 0), games = s.days.reduce((a, d) => a + d.games, 0)
  const totalPh = s.phases.reduce((a, p) => a + p.n, 0)
  return (
    <div className="page scroll"><div className="wrap">
      <header className="head"><h1>Progress</h1></header>
      <div className="tiles">
        <div><span>Playing</span><b><Rating {...s.play} /></b><em>{s.play.n} rated games</em></div><div><span>Puzzles</span><b><Rating {...s.puzzle} /></b><em>{puzzles.toLocaleString('en-GB')} attempted</em></div>
        <div><span>Solved</span><b>{puzzles ? `${Math.round((solved / puzzles) * 100)}%` : '–'}</b><em>of all puzzles</em></div><div><span>Games</span><b>{games}</b><em>finished</em></div><div><span>Streak</span><b>{s.streak}</b><em>{s.streak === 1 ? 'day' : 'days'}</em></div>
      </div>
      <div className="grid2">
        <section className="card"><h3>Rating</h3><LineChart series={[{ name: 'Puzzles', color: 'var(--s1)', points: hist('puzzle') }, { name: 'Playing', color: 'var(--s2)', points: hist('play') }]} /></section>
        <section className="card"><h3>Game accuracy</h3><LineChart unit="%" series={[{ name: 'Accuracy', color: 'var(--s1)', points: s.accuracy.map((a) => ({ t: a.ts, v: a.value })) }]} /></section>
        <section className="card"><h3>What costs you games</h3>{s.errors.length ? <div className="rows">{s.errors.slice(0, 7).map((e) => { const th = e.motif ? MOTIF_THEME[e.motif] : undefined; return <div key={e.motif}><span>{MOTIF_NAME[e.motif ?? 'quiet'] ?? e.motif}</span><Bar value={e.n / maxErr} label={`${e.n} times`} /><b>{e.n}</b>{th ? <button className="link" onClick={() => solve({ kind: 'train', theme: th, offset: 0 })}>Train</button> : <i />}</div> })}</div> : <p className="dim">Review a few games and patterns in your mistakes appear here.</p>}
          {totalPh > 0 && <p className="dim phases">By phase: {['opening', 'middlegame', 'endgame'].map((p) => `${p} ${Math.round(((s.phases.find((x) => x.phase === p)?.n ?? 0) / totalPh) * 100)}%`).join(' · ')}</p>}</section>
        <section className="card"><h3>Puzzle themes, weakest first</h3>{themes.length ? <div className="rows">{themes.slice(0, 8).map((t) => <div key={t.theme}><span>{THEME_NAME[t.theme]}</span><Bar value={t.solved / t.n} /><b>{Math.round((t.solved / t.n) * 100)}%</b><button className="link" onClick={() => solve({ kind: 'train', theme: t.theme, offset: 0 })}>Train</button></div>)}</div> : <p className="dim">Solve a few puzzles in each theme to compare them.</p>}</section>
        <section className="card"><h3>Your openings</h3>{s.openings.length ? <table className="tbl"><thead><tr><th>Opening</th><th>Games</th><th>Won</th><th>Accuracy</th></tr></thead><tbody>{s.openings.map((o) => <tr key={o.name}><td>{o.name}</td><td>{o.n}</td><td>{o.wins}</td><td>{o.accuracy ? `${o.accuracy.toFixed(0)}%` : '–'}</td></tr>)}</tbody></table> : <p className="dim">Finished games are grouped by opening here.</p>}</section>
        <section className="card"><h3>Training days</h3><Activity days={s.days} today={s.today} /></section>
      </div>
    </div></div>
  )
}
