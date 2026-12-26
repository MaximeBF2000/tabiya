import { useEffect, useState } from 'react'
import { Check, Fire, Play as PlayIcon } from '@phosphor-icons/react'
import { call, type GameRow } from '../lib/api'
import { ENDGAMES, OPENINGS, STYLES, THEME_NAME } from '../lib/content'
import { fail, go, useStore } from '../lib/store'
import { Avatar, Rating } from '../ui/bits'
import { startEndgame } from './Endgames'
import { GameItem, openGame, botOf } from './Games'
import { suggested } from './Play'
import { solve, weakThemes } from './Puzzles'

export function Home() {
  const s = useStore((x) => x.stats)!, goal = useStore((x) => x.settings.dailyPuzzles)
  const [games, setGames] = useState<GameRow[]>([])
  const [eg, setEg] = useState<Record<string, number>>({})
  useEffect(() => { call<GameRow[]>('games', { limit: 60 }).then(setGames).catch(fail); call('kv_get', { key: 'endgames' }).then((d) => setEg(d ?? {})).catch(fail) }, [])
  const day = s.days.find((d) => d.day === s.today)
  const done = day?.puzzles ?? 0
  const due = (k: string) => s.due.find((d) => d.kind === k)?.due ?? 0
  const bot = suggested(s.play.r), weak = weakThemes(s), open = games.find((g) => g.result === '*' && g.moves)
  const nextEg = ENDGAMES.filter((e) => !eg[e.id]).sort((a, b) => a.level - b.level)[0]
  const wd = (new Date().getDay() + 6) % 7
  const week = Array.from({ length: 7 }, (_, i) => ({ d: s.today - wd + i, l: 'MTWTFSS'[i] }))
  const rv = due('mistake') || due('puzzle')
  const plan = [
    { ok: done >= goal, t: done >= goal ? `${done} puzzles solved today` : `Solve ${goal - done} ${done ? 'more ' : ''}puzzles`, d: weak.length ? `Leaning on ${weak.slice(0, 2).map((w) => THEME_NAME[w].toLowerCase()).join(' and ')}` : 'Matched to your rating', go: () => solve(weak.length ? { kind: 'weak' } : { kind: 'train', theme: 'all', offset: 0 }), p: Math.min(1, done / goal) },
    { ok: (day?.games ?? 0) > 0, t: `Play ${bot.name}`, d: `${bot.elo}, ${STYLES[bot.style].name.toLowerCase()} style. ${bot.tagline}`, go: () => go({ page: 'play', bot: bot.id }), p: day?.games ? 1 : 0 },
    rv ? { ok: false, t: `Revisit ${Math.min(rv, 20)} mistake${rv > 1 ? 's' : ''}`, d: due('mistake') ? 'Positions from your own games' : 'Puzzles you missed before', go: () => solve({ kind: due('mistake') ? 'mistakes' : 'review' }), p: 0 }
      : due('opening') ? { ok: false, t: `Repeat ${due('opening')} opening line${due('opening') > 1 ? 's' : ''}`, d: 'Due for a refresh', go: () => go({ page: 'openings' }), p: 0 }
        : nextEg ? { ok: false, t: `Learn: ${nextEg.name}`, d: nextEg.idea, go: () => startEndgame(nextEg), p: 0 } : { ok: false, t: `Study the ${OPENINGS[0].name}`, d: OPENINGS[0].summary, go: () => go({ page: 'openings', id: OPENINGS[0].id }), p: 0 },
  ]
  return (
    <div className="page scroll"><div className="wrap home">
      <div className="hero">
        <div><h1>{plan[0].ok && plan[1].ok ? 'Done for today. Anything more is a bonus.' : done || day?.games ? 'Good start. Keep it going.' : "Today's training"}</h1>
          <div className="week">{week.map((w, i) => { const on = s.days.some((d) => d.day === w.d); return <span key={i} className={`${on ? 'on' : ''} ${w.d === s.today ? 'today' : ''}`}><i>{on && <Check weight="bold" />}</i>{w.l}</span> })}<span className="streak"><Fire weight="fill" />{s.streak} day{s.streak === 1 ? '' : 's'}</span></div></div>
        <div className="ratings"><div><span>Playing</span><b><Rating {...s.play} /></b></div><div><span>Puzzles</span><b><Rating {...s.puzzle} /></b></div></div>
      </div>
      {open && <button className="resume" onClick={() => openGame(open)}><Avatar bot={botOf(open)} size={44} /><span><b>Continue against {botOf(open).name}</b><span>Move {Math.floor(open.moves.split(' ').length / 2) + 1}{open.opening ? `, ${open.opening}` : ''}</span></span><PlayIcon size={22} weight="fill" /></button>}
      <div className="plan">{plan.map((p, i) => <button key={i} className={`task ${p.ok ? 'ok' : ''}`} onClick={p.go}><span className="ring" style={{ ['--p' as any]: p.p }}>{p.ok && <Check weight="bold" />}</span><span className="task-t"><b>{p.t}</b><span>{p.d}</span></span><em>{p.ok ? 'More' : 'Start'}</em></button>)}</div>
      <div className="bar-row"><h2>Recent games</h2>{games.length > 0 && <button className="link" onClick={() => go({ page: 'games' })}>All games</button>}</div>
      {games.length ? <div className="list">{games.slice(0, 5).map((g) => <GameItem key={g.id} g={g} />)}</div> : <p className="dim">Your games will show up here, each with a move-by-move review.</p>}
    </div></div>
  )
}
