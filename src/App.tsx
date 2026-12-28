import { keys, mod } from './lib/os'
import { digitKey } from './lib/keymove'
import { useEffect, useState } from 'react'
import { BookOpen, ChartLineUp, ClockCounterClockwise, CrownSimple, GearSix, House, MagnifyingGlass, PuzzlePiece, Sword, X } from '@phosphor-icons/react'
import { call } from './lib/api'
import { fail, go, refresh, useStore, type Route } from './lib/store'
import { PieceImg, Spinner } from './ui/bits'
import { GraduationCap } from '@phosphor-icons/react'
import { Masters } from './pages/Masters'
import { PathMap } from './pages/PathMap'
import { History, PuzzleOpenings } from './pages/PuzzleLibrary'
import { Tutor } from './pages/Tutor'
import { Analysis } from './pages/Analysis'
import { Endgames } from './pages/Endgames'
import { Game } from './pages/Game'
import { Games } from './pages/Games'
import { Home } from './pages/Home'
import { Openings } from './pages/Openings'
import { Play } from './pages/Play'
import { Progress } from './pages/Progress'
import { Puzzles } from './pages/Puzzles'
import { Review } from './pages/Review'
import { SettingsPage } from './pages/Settings'
import { Setup } from './pages/Setup'
import { Solve } from './pages/Solve'

const NAV: [string, typeof House, () => Route, string[]][] = [
  ['Home', House, () => ({ page: 'home' }), ['home']], ['Play', Sword, () => ({ page: 'play' }), ['play', 'game', 'masters']], ['Puzzles', PuzzlePiece, () => ({ page: 'puzzles' }), ['puzzles', 'solve', 'path', 'popenings', 'history']],
  ['Openings', BookOpen, () => ({ page: 'openings' }), ['openings']], ['Endgames', CrownSimple, () => ({ page: 'endgames' }), ['endgames']], ['Analysis', MagnifyingGlass, () => ({ page: 'analysis', key: Date.now() }), ['analysis']],
  ['Tutor', GraduationCap, () => ({ page: 'tutor' }), ['tutor']], ['Games', ClockCounterClockwise, () => ({ page: 'games' }), ['games', 'review']], ['Progress', ChartLineUp, () => ({ page: 'progress' }), ['progress']],
]
const START_LEVELS: [string, string, number, string][] = [['New to chess', 'I know how the pieces move', 450, 'pawn'], ['Casual', 'I play now and then', 850, 'knight'], ['Club player', 'I know basic tactics and openings', 1350, 'rook'], ['Experienced', 'I compete or play a lot online', 1800, 'queen']]

export default function App() {
  const { route: r, settings, ready, setup, stats, error, init, toast, set, batch } = useStore()
  const [sys, setSys] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => { init(); const m = matchMedia('(prefers-color-scheme: dark)'); const h = () => setSys(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h) }, [init])
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && sys)
  useEffect(() => {
    const d = document.documentElement
    d.dataset.theme = dark ? 'dark' : 'light'; d.dataset.board = settings.board
    for (const c of ['w', 'b']) for (const p of 'KQRBNP') {
      const src = `/pieces/${settings.pieces}/${c}${p}.svg`
      d.style.setProperty(`--p-${c}${p}`, `url(${src})`)
      new Image().src = src // ready before the first board shows
    }
  }, [dark, settings.board, settings.pieces])
  useEffect(() => { if (error) { const t = setTimeout(() => toast(null), 7000); return () => clearTimeout(t) } }, [error, toast])
  useEffect(() => { const h = (e: KeyboardEvent) => { if (!mod(e)) return; if (e.key === ',') { e.preventDefault(); go({ page: 'settings' }) } const n = +digitKey(e); if (n >= 1 && n <= NAV.length) { e.preventDefault(); go(NAV[n - 1][2]()) } }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [])

  if (!ready) return <div className="page center"><Spinner /></div>
  if (setup) return <Setup first={setup} onReady={init} />
  if (!stats) return <div className="page center"><div className="result"><h2>Tabiya could not start</h2><p>{error ?? 'The training data did not load.'}</p><button className="btn primary" onClick={init}>Try again</button></div></div>
  if (!settings.onboarded) return (
    <div className="onboard" data-tauri-drag-region>
      <div className="ob-in"><h1>How well do you play?</h1><p className="dim">This sets your first opponents and puzzles. Your rating adjusts quickly after that.</p>
        <div className="ob">{START_LEVELS.map(([t, d, n, p]) => <button key={t} onClick={() => call('seed_rating', { rating: n }).then(refresh).then(() => set({ onboarded: true })).catch(fail)}><PieceImg color="white" role={p} /><b>{t}</b><span>{d}</span></button>)}</div></div>
    </div>)
  return (
    <div className="app">
      <nav className="side">
        <div className="drag" data-tauri-drag-region />
        {NAV.map(([n, I, to, on], i) => { const a = on.includes(r.page); return <button key={n} className={a ? 'on' : ''} aria-current={a ? 'page' : undefined} title={`${n} (${keys(`${i + 1}`)})`} onClick={() => go(to())}><I size={20} weight={a ? 'fill' : 'regular'} /><span>{n}</span></button> })}
        <span className="grow" data-tauri-drag-region />
        {batch && <button className="batching" title="Reviewing imported games" onClick={() => go({ page: 'games' })}><Spinner /><span>{batch.done}/{batch.total} reviewed</span></button>}
        <button className={r.page === 'settings' ? 'on' : ''} title={`Settings (${keys(',')})`} onClick={() => go({ page: 'settings' })}><GearSix size={20} weight={r.page === 'settings' ? 'fill' : 'regular'} /><span>Settings</span></button>
      </nav>
      <main>
        <div className="drag" data-tauri-drag-region />
        {r.page === 'home' && <Home />}
        {r.page === 'play' && <Play key={r.bot} bot={r.bot} />}
        {r.page === 'game' && <Game key={r.key} config={r.config} />}
        {r.page === 'review' && <Review key={r.id} id={r.id} />}
        {r.page === 'puzzles' && <Puzzles />}
        {r.page === 'solve' && <Solve key={r.key} mode={r.mode} />}
        {r.page === 'openings' && <Openings id={r.id} />}
        {r.page === 'endgames' && <Endgames />}
        {r.page === 'analysis' && <Analysis key={r.key} fen={r.fen} moves={r.moves} orientation={r.orientation} tab={r.tab} />}
        {r.page === 'path' && <PathMap />}
        {r.page === 'popenings' && <PuzzleOpenings />}
        {r.page === 'history' && <History />}
        {r.page === 'masters' && <Masters />}
        {r.page === 'tutor' && <Tutor />}
        {r.page === 'games' && <Games />}
        {r.page === 'progress' && <Progress />}
        {r.page === 'settings' && <SettingsPage />}
      </main>
      {error && <div className="toast" role="alert">{error}<button className="icon" title="Dismiss" onClick={() => toast(null)}><X /></button></div>}
    </div>
  )
}
