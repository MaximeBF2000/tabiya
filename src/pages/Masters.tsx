import { useEffect, useState } from 'react'
import { ArrowLeft, Check } from '@phosphor-icons/react'
import { call } from '../lib/api'
import { START, steps, turn } from '../lib/chess'
import { ENGINE, MASTERS, type Master } from '../lib/content'
import { fail, go } from '../lib/store'
import { Board } from '../ui/Board'

export const startMaster = (m: Master) => {
  const s = steps(START, m.moves.split(' ').slice(0, m.at))
  go({ page: 'game', key: Date.now(), config: { bot: { ...ENGINE, name: m.rival, tagline: '' }, color: m.side, base: 0, inc: 0, assist: 'coach', startFen: s[s.length - 1].fen, moves: [], practice: true, master: m.id, back: { page: 'masters' } } })
}
export function Masters() {
  const [done, setDone] = useState<Record<string, number>>({})
  useEffect(() => { call('kv_get', { key: 'masters' }).then((d) => setDone(d ?? {})).catch(fail) }, [])
  return (
    <div className="page scroll"><div className="wrap">
      <header className="head"><div className="row top"><button className="icon" title="Back to Play" onClick={() => go({ page: 'play' })}><ArrowLeft weight="bold" /></button><div><h1>Famous positions</h1><p className="dim">Sit down at the moment the game was decided. The opponent plays the real moves for as long as you do, then Stockfish takes over.</p></div></div></header>
      <div className="ops">{MASTERS.map((m) => {
        const s = steps(START, m.moves.split(' ').slice(0, m.at)), l = s[s.length - 1]
        return <button key={m.id} className="op" onClick={() => startMaster(m)}><div className="mini"><Board fen={l.fen} orientation={m.side} lastMove={l.uci} /></div><div><b>{m.title}</b><span className="dim">{m.hero} against {m.rival}, {m.place} {m.year}</span><p>{m.text}</p><em>{done[m.id] ? <><Check weight="bold" /> Won</> : `Play ${turn(l.fen) === 'white' ? 'White' : 'Black'}`}</em></div></button>
      })}</div>
    </div></div>
  )
}
