import { useEffect, useState } from 'react'
import { ArrowRight } from '@phosphor-icons/react'
import { call, type TutorReport, type TutorRow } from '../lib/api'
import { OPENINGS } from '../lib/content'
import { fail, go, useStore } from '../lib/store'
import { Spinner } from '../ui/bits'
import { ImportGames } from '../ui/ImportGames'
import { solve } from './Puzzles'

interface Info { name: string; what: string; unit: string; low?: boolean; weak: string; act: string; go: () => void }
const INFO: Record<string, Info> = {
  accuracy: { name: 'Overall accuracy', what: 'How close your moves are to the best ones', unit: '%', weak: 'Your moves lose a little more than those of your peers all through the game.', act: 'Replay your mistakes', go: () => solve({ kind: 'mistakes' }) },
  opening: { name: 'Opening', what: 'Accuracy in the first ten moves', unit: '%', weak: 'You come out of the opening worse than you should.', act: 'Study openings', go: () => go({ page: 'openings' }) },
  middlegame: { name: 'Middlegame', what: 'Accuracy after the opening, before the endgame', unit: '%', weak: 'You lose ground when the position gets complicated.', act: 'Middlegame puzzles', go: () => solve({ kind: 'train', theme: 'middlegame', offset: 0 }) },
  endgame: { name: 'Endgame', what: 'Accuracy once few pieces are left', unit: '%', weak: 'You give away more than your peers when few pieces are left.', act: 'Practise endgames', go: () => go({ page: 'endgames' }) },
  awareness: { name: 'Punishing mistakes', what: 'How often you answer an opponent’s serious mistake correctly', unit: '%', weak: 'Your opponents blunder and you let them off too often.', act: 'Train what you miss', go: () => solve({ kind: 'weak' }) },
  blunders: { name: 'Blunders', what: 'Serious mistakes for every 40 moves you make', unit: '', low: true, weak: 'You blunder more often than your peers.', act: 'Hanging piece puzzles', go: () => solve({ kind: 'train', theme: 'hangingPiece', offset: 0 }) },
  conversion: { name: 'Finishing won games', what: 'Points scored in games where you were clearly winning', unit: '%', weak: 'You reach winning positions but do not always win them.', act: 'Endgame puzzles', go: () => solve({ kind: 'train', theme: 'endgame', offset: 0 }) },
  resourcefulness: { name: 'Saving lost games', what: 'Points scored in games where you were clearly losing', unit: '%', weak: 'Once you are losing you rarely get back into the game.', act: 'Defensive puzzles', go: () => solve({ kind: 'train', theme: 'defensiveMove', offset: 0 }) },
  clock: { name: 'Time in hand', what: 'Clock left after your 15th move', unit: '%', weak: 'You use up your time early.', act: 'Play with a clock', go: () => go({ page: 'play' }) },
  pressure: { name: 'Under time pressure', what: 'Accuracy with less than a tenth of your time left', unit: '%', weak: 'Your moves get much worse when the clock runs low.', act: 'Play Rush', go: () => solve({ kind: 'rush', seconds: 180 }) },
}
/** Better, worse or no clear difference, allowing for how few games there are. */
function verdict(r: TutorRow) {
  const gap = (r.mine - r.peer) * (INFO[r.key].low ? -1 : 1), se = r.sd / Math.sqrt(r.n) || 1
  const sure = Math.abs(gap) / se, size = gap / (r.sd || 1)
  if (r.n < 5) return { v: 0, size, text: 'Too few games' }
  if (sure < 1.3 || Math.abs(size) < 0.12) return { v: 0, size, text: 'About the same' }
  return size > 0 ? { v: 1, size, text: size > 0.6 ? 'Much better' : 'Better' } : { v: -1, size, text: size < -0.6 ? 'Much weaker' : 'Weaker' }
}
const num = (r: TutorRow, x: number) => (INFO[r.key].unit ? `${x.toFixed(r.key === 'accuracy' || r.key === 'opening' || r.key === 'middlegame' || r.key === 'endgame' || r.key === 'pressure' ? 1 : 0)}%` : x.toFixed(1))

export function Tutor() {
  const [t, setT] = useState<TutorReport | null>(null)
  const [elo, setElo] = useState<number | null>(null)
  const [imp, setImp] = useState(false)
  const { batch, stats } = useStore()
  useEffect(() => { let on = true; call<TutorReport>('tutor', { elo }).then((r) => on && setT(r)).catch(fail); return () => { on = false } }, [elo, stats])
  if (!t) return <div className="page center"><Spinner /></div>
  const enough = t.games >= 5 && t.metrics.length > 0
  const rows = t.metrics.map((r) => ({ r, ...verdict(r) }))
  const weak = rows.filter((x) => x.v < 0).sort((a, b) => a.size - b.size), strong = rows.filter((x) => x.v > 0).sort((a, b) => b.size - a.size)
  const ops = t.openings.filter((o) => o.peerAcc !== null)
  // Opening results swing a lot, so only clear gaps over several games become advice.
  const badOp = ops.filter((o) => o.n >= 5 && (o.acc - o.peerAcc!) / ((o.peerSd || 8) / Math.sqrt(o.n)) < -1.5).sort((a, b) => a.acc - a.peerAcc! - (b.acc - b.peerAcc!))[0]
  const todo = weak.filter((x) => x.r.key !== 'accuracy' || weak.length === 1).slice(0, badOp ? 2 : 3)
  const lesson = badOp && OPENINGS.find((o) => badOp.name.startsWith(o.name.split(':')[0]) && o.side === (badOp.white ? 'white' : 'black'))
  return (
    <div className="page scroll"><div className="wrap">
      <header className="head"><div><h1>Tutor</h1><p className="dim">{enough ? `Your last ${t.games} ${t.online ? 'online' : 'rated'} games against what players of the same rating do.` : 'Compares your games with players of your rating and tells you what to work on.'}</p></div>
        {enough && <label className="row dim">Compare with <select aria-label="Rating to compare with" value={elo ?? Math.round(t.level / 100) * 100} onChange={(e) => setElo(+e.target.value)}>{Array.from({ length: 22 }, (_, i) => 600 + i * 100).map((v) => <option key={v} value={v}>{v}{v === Math.round(t.guess / 100) * 100 ? ' (you)' : ''}</option>)}</select></label>}</header>
      {batch && <p className="note row-note"><Spinner /> Reviewing your imported games: {batch.done} of {batch.total}. This page updates as they finish.</p>}
      {!enough ? <div className="blank"><h2>The Tutor needs at least five games</h2><p className="dim">Import games from Lichess or Chess.com, or play rated games here and review them. {t.games > 0 ? `You have ${t.games} so far.` : ''}</p><button className="btn primary" onClick={() => setImp(true)}>Import games</button></div> : <>
        <h2>What to work on</h2>
        <div className="advice">
          {todo.map(({ r }) => { const i = INFO[r.key]; return <button key={r.key} onClick={i.go}><b>{i.name}</b><p>{i.weak} {num(r, r.mine)} against {num(r, r.peer)}.</p><em>{i.act}<ArrowRight weight="bold" /></em></button> })}
          {badOp && <button onClick={() => (lesson ? go({ page: 'openings', id: lesson.id }) : solve({ kind: 'train', theme: 'all', offset: 0, opening: badOp.name }))}><b>{badOp.name} as {badOp.white ? 'White' : 'Black'}</b><p>{badOp.acc.toFixed(0)}% accuracy over {badOp.n} games, while your peers reach {badOp.peerAcc!.toFixed(0)}% in it.</p><em>{lesson ? 'Learn the lines' : 'Puzzles from it'}<ArrowRight weight="bold" /></em></button>}
          {!todo.length && !badOp && <div className="note good"><b>No clear weakness</b>You match or beat your peers everywhere. Compare yourself with a higher rating to see what comes next.</div>}
        </div>
        {strong.length > 0 && <p className="strong-line"><b>Your strengths:</b> {strong.slice(0, 3).map((x) => INFO[x.r.key].name.toLowerCase()).join(', ')}.</p>}
        <div className="bar-row"><h2>The full picture</h2><span className="legend2"><i className="you" />You<i className="peer" />Players rated {Math.round(t.level / 50) * 50}</span></div>
        <div className="card tut">{rows.map(({ r, v, size, text }) => { const i = INFO[r.key]; return (
          <div key={r.key} className="tr">
            <div><b>{i.name}</b><span className="dim">{i.what}</span></div>
            <div className="track" title={`You ${num(r, r.mine)}, peers ${num(r, r.peer)}, over ${r.n} games`}><i className="mid" /><i className={`you ${v > 0 ? 'up' : v < 0 ? 'down' : ''}`} style={{ left: `${50 + Math.max(-1, Math.min(1, size / 1.2)) * 46}%` }} /></div>
            <div className="nums"><b>{num(r, r.mine)}</b><span className="dim">peers {num(r, r.peer)}</span></div>
            <div className={`vd ${v > 0 ? 'up' : v < 0 ? 'down' : 'dim'}`}>{text}{r.like && r.n >= 10 ? <span className="dim">like a {r.like}</span> : null}</div>
          </div>) })}</div>
        {ops.length > 0 && <><div className="bar-row"><h2>Your openings</h2></div>
          <div className="card"><table className="tbl optbl"><thead><tr><th>Opening</th><th>Games</th><th>Your accuracy</th><th>Peers</th><th>Your score</th><th>Peers</th></tr></thead><tbody>
            {ops.slice(0, 10).map((o) => { const d = o.acc - o.peerAcc!; return <tr key={`${o.white}${o.name}`}><td><b>{o.name}</b> <span className="dim">as {o.white ? 'White' : 'Black'}</span></td><td>{o.n}</td><td className={d > 3 ? 'up' : d < -3 ? 'down' : ''}>{o.acc.toFixed(0)}%</td><td className="dim">{o.peerAcc!.toFixed(0)}%</td><td>{o.score.toFixed(0)}%</td><td className="dim">{o.peerScore !== null ? `${o.peerScore.toFixed(0)}%` : '–'}</td></tr> })}
          </tbody></table></div></>}
        <p className="dim small basis">Peer figures were measured from {t.peers.toLocaleString('en-GB')} player results in computer-analysed Lichess games from November 2026, blitz and slower.{t.converted ? ' Your Chess.com rating was converted to the Lichess scale with a survey of players who use both sites, so change the comparison if it looks off.' : ''} “About the same” means the gap could be chance with this many games.{!t.online ? ' These are games against bots, so read the comparison loosely until you import games against people.' : ''}</p>
        <div className="row"><button className="btn" onClick={() => setImp(true)}>Import more games</button></div>
      </>}
      {imp && <ImportGames onClose={() => setImp(false)} onDone={() => {}} />}
    </div></div>
  )
}
