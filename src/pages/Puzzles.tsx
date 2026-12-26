import { useEffect, useState } from 'react'
import { ArrowCounterClockwise, BookOpen, ClockCounterClockwise, Crosshair, Lightning, MapTrifold, Path, Skull, Target } from '@phosphor-icons/react'
import { call } from '../lib/api'
import { THEMES, THEME_NAME, MOTIF_THEME } from '../lib/content'
import type { Stats } from '../lib/api'
import { fail, go, useStore, type PuzzleMode } from '../lib/store'
import { Rating, Seg } from '../ui/bits'

export const solve = (mode: PuzzleMode) => go({ page: 'solve', mode, key: Date.now() })
/** Themes that hurt you, from puzzle results and from mistakes found in your games. */
const PHASES = ['opening', 'middlegame', 'endgame']
export function weakThemes(s: Stats): string[] {
  const score = new Map<string, number>()
  for (const t of s.themes) if (THEME_NAME[t.theme] && !PHASES.includes(t.theme) && t.n >= 3 && t.edge < 0) score.set(t.theme, -t.edge * 10)
  for (const e of s.errors) { const t = e.motif && MOTIF_THEME[e.motif]; if (t) score.set(t, (score.get(t) ?? 0) + e.n * 0.6) }
  return [...score].sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, 4)
}
export const LEVELS: [number, string][] = [[-400, 'Easy'], [-150, 'Lighter'], [0, 'My level'], [200, 'Harder'], [450, 'Brutal']]

export function Puzzles() {
  const stats = useStore((s) => s.stats)!
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [level, setLevel] = useState(0)
  useEffect(() => { call('themes').then(setCounts).catch(fail) }, [])
  const due = (k: string) => stats.due.find((d) => d.kind === k) ?? { due: 0, total: 0 }
  const weak = weakThemes(stats)
  const best = (m: string) => stats.scores.find((s) => s.mode === m)?.best
  const perf = (t: string) => stats.themes.find((x) => x.theme === t)
  return (
    <div className="page scroll">
      <div className="wrap">
        <header className="head"><h1>Puzzles</h1><div className="big-r"><span>Puzzle rating</span><b><Rating {...stats.puzzle} /></b></div></header>
        <div className="modes">
          <button className="mode main" onClick={() => solve({ kind: 'train', theme: 'all', offset: level })}><Target size={30} weight="duotone" /><b>Train</b><span>{counts.all ? `${counts.all.toLocaleString('en-GB')} puzzles` : 'Endless puzzles'}, always matched to your rating.</span></button>
          <button className="mode path" onClick={() => go({ page: 'path' })}><MapTrifold size={30} weight="duotone" /><b>Puzzle path</b><span>Twelve worlds to climb, one short level at a time.</span></button>
          <button className="mode" onClick={() => solve({ kind: 'weak' })}><Crosshair size={26} weight="duotone" /><b>Weak spots</b><span>{weak.length ? weak.slice(0, 2).map((w) => THEME_NAME[w]).join(' and ') : 'Finds what you miss, then drills it.'}</span></button>
          <button className="mode" disabled={!due('mistake').total} onClick={() => solve({ kind: 'mistakes' })}><Path size={26} weight="duotone" /><b>Your own mistakes</b><span>{due('mistake').total ? `${due('mistake').due} ready from your games` : 'Review a game to fill this.'}</span></button>
          <button className="mode" disabled={!due('puzzle').due} onClick={() => solve({ kind: 'review' })}><ArrowCounterClockwise size={26} weight="duotone" /><b>Failed puzzles</b><span>{due('puzzle').due ? `${due('puzzle').due} due again today` : due('puzzle').total ? 'Nothing due right now.' : 'Missed puzzles return here.'}</span></button>
          <button className="mode" onClick={() => solve({ kind: 'rush', seconds: 180 })}><Lightning size={26} weight="duotone" /><b>Rush</b><span>Three minutes, three strikes.{best('rush180') ? ` Best: ${best('rush180')}` : ''}</span></button>
          <button className="mode" onClick={() => solve({ kind: 'rush', seconds: 0 })}><Skull size={26} weight="duotone" /><b>Survival</b><span>No clock, three strikes.{best('rush0') ? ` Best: ${best('rush0')}` : ''}</span></button>
          <button className="mode" onClick={() => go({ page: 'popenings' })}><BookOpen size={26} weight="duotone" /><b>By opening</b><span>Tactics from the openings you play.</span></button>
          <button className="mode" onClick={() => go({ page: 'history' })}><ClockCounterClockwise size={26} weight="duotone" /><b>History</b><span>Browse and retry every puzzle you have done.</span></button>
        </div>
        <div className="bar-row"><h2>By theme</h2><Seg label="Difficulty" value={level} onChange={setLevel} options={LEVELS} /></div>
        {THEMES.map((g) => (
          <section key={g.group} className="tgroup"><h3>{g.group}</h3><div className="themes">
            {g.items.map(([k, n, t]) => { const p = perf(k); return (
              <button key={k} className="theme" onClick={() => solve({ kind: 'train', theme: k, offset: level })}>
                <b>{n}</b><span>{t}</span><em>{p ? `${Math.round((p.solved / p.n) * 100)}% of ${p.n} solved` : counts[k] ? `${counts[k].toLocaleString('en-GB')} puzzles` : ''}</em>
              </button>) })}
          </div></section>
        ))}
      </div>
    </div>
  )
}
