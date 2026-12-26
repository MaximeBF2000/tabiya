import { useEffect, useState } from 'react'
import { DownloadSimple, Trash } from '@phosphor-icons/react'
import { call, type GameRow } from '../lib/api'
import { botById, STYLES } from '../lib/content'
import { fail, go, refresh, useStore } from '../lib/store'
import { ago, Avatar, Modal, Seg, Spinner } from '../ui/bits'
import { ImportGames } from '../ui/ImportGames'
import { customBot } from './Play'

export const SITE = { lichess: 'Lichess', chesscom: 'Chess.com' }
/** Who you played: a bot here, or a person online. */
export const botOf = (g: GameRow) => {
  if (g.source) return { ...customBot(g.oppElo ?? 1500, 'balanced'), name: g.color === 'white' ? g.black : g.white, elo: g.oppElo ?? 0, hue: 205 }
  const b = botById(g.bot); return b ? { ...b, elo: g.botElo ?? b.elo } : customBot(g.botElo ?? 1500, g.style && STYLES[g.style] ? g.style : 'balanced')
}
export function outcome(g: GameRow): ['Won' | 'Lost' | 'Draw' | 'In progress', string] {
  if (g.result === '*') return ['In progress', 'open']
  if (g.result === '1/2-1/2') return ['Draw', 'draw']
  return (g.result === '1-0') === (g.color === 'white') ? ['Won', 'win'] : ['Lost', 'loss']
}
export function openGame(g: GameRow) {
  if (g.result !== '*') return go({ page: 'review', id: g.id })
  let t: any = {}; try { t = JSON.parse(g.tc ?? '{}') } catch { /* older row */ }
  go({ page: 'game', key: Date.now(), config: { bot: botOf(g), color: g.color, base: t.base ?? 0, inc: t.inc ?? 0, assist: t.assist ?? 'coach', startFen: g.startFen, moves: g.moves ? g.moves.split(' ') : [], goal: t.goal, coach: g.bot === 'coach', endgame: t.endgame, resume: g.id, level: t.level, clocks: t.base ? { white: t.white, black: t.black } : undefined } })
}
export function GameItem({ g, onDelete }: { g: GameRow; onDelete?: () => void }) {
  const b = botOf(g), [t, c] = outcome(g)
  return (
    <div className="game-row">
      <button className="gr" onClick={() => openGame(g)}>
        <Avatar bot={b} size={38} /><span className="gr-t"><b>{b.name} <em>{b.elo || ''}</em></b><span className="dim">{g.source ? `${SITE[g.source]} · ` : ''}{g.opening ?? (g.startFen.startsWith('rnbqkbnr/pppppppp') ? 'Uncommon opening' : 'Custom position')}</span></span>
        <span className={`res ${c}`}>{t}</span><span className="num">{g.accuracy != null ? `${g.accuracy.toFixed(0)}%` : <span className="dim">{g.result === '*' ? 'Continue' : g.source && g.moves.length <= 20 ? 'Too short' : 'Not reviewed'}</span>}</span><span className="dim when">{ago(g.ts)}</span>
      </button>
      {onDelete && <button className="icon" title="Delete game" onClick={onDelete}><Trash /></button>}
    </div>
  )
}
export function Games() {
  const [rows, setRows] = useState<GameRow[] | null>(null)
  const [del, setDel] = useState<GameRow | null>(null)
  const load = () => call<GameRow[]>('games', { limit: 1000 }).then(setRows).catch(fail)
  const { batch, startBatch, stopBatch, stats } = useStore()
  const [show, setShow] = useState<'all' | 'here' | 'online'>('all')
  const [imp, setImp] = useState(false)
  const [n, setN] = useState(80)
  useEffect(() => { load() }, [stats]) // eslint-disable-line
  const waiting = rows?.filter((g) => g.source && !g.reviewed && g.moves.length > 20).length ?? 0
  const list = rows?.filter((g) => show === 'all' || (show === 'online') === !!g.source) ?? []
  return (
    <div className="page scroll"><div className="wrap">
      <header className="head"><h1>Games</h1><div className="row">{rows?.some((g) => g.source) && <Seg label="Show" value={show} onChange={(v) => { setShow(v); setN(80) }} options={[['all', 'All'], ['here', 'Played here'], ['online', 'Online']]} />}<button className="btn primary" onClick={() => setImp(true)}><DownloadSimple weight="bold" />Import games</button></div></header>
      {batch ? <div className="note batch"><Spinner /><span>Reviewing your imported games: {batch.done} of {batch.total}. You can keep using the app.</span><button className="btn sm" onClick={stopBatch}>Stop</button></div>
        : waiting > 0 && <div className="note batch"><span>{waiting} imported game{waiting > 1 ? 's are' : ' is'} waiting for a review.</span><button className="btn sm" onClick={startBatch}>Review now</button></div>}
      {rows && !rows.length && <div className="blank"><h2>No games yet</h2><p className="dim">Play a game here, or import your games from Lichess or Chess.com. Each one gets a full review.</p><button className="btn primary" onClick={() => go({ page: 'play' })}>Play a game</button></div>}
      <div className="list">{list.slice(0, n).map((g) => <GameItem key={g.id} g={g} onDelete={() => setDel(g)} />)}</div>
      {list.length > n && <div className="row center more"><button className="btn" onClick={() => setN(n + 80)}>Show more</button></div>}
      {imp && <ImportGames onClose={() => setImp(false)} onDone={load} />}
      {del && <Modal onClose={() => setDel(null)}><h2>Delete this game?</h2><p>The game against {botOf(del).name} and its review will be removed. Exercises made from it stay.</p><div className="row end"><button className="btn" onClick={() => setDel(null)}>Keep it</button><button className="btn danger" onClick={() => call('game_delete', { id: del.id }).then(() => { setDel(null); load(); refresh() }).catch(fail)}>Delete</button></div></Modal>}
    </div></div>
  )
}
