import { useEffect, useState } from 'react'
import { Check } from '@phosphor-icons/react'
import { call } from '../lib/api'
import { BOTS, ENDGAMES, type Endgame } from '../lib/content'
import { fail, go } from '../lib/store'
import { Board } from '../ui/Board'

export const startEndgame = (e: Endgame) => go({ page: 'game', key: Date.now(), config: { bot: BOTS[BOTS.length - 1], color: e.side, base: 0, inc: 0, assist: 'coach', startFen: e.fen, goal: e.goal, endgame: e.id } })
export function Endgames() {
  const [done, setDone] = useState<Record<string, number>>({})
  useEffect(() => { call('kv_get', { key: 'endgames' }).then((d) => setDone(d ?? {})).catch(fail) }, [])
  const groups = [...new Set(ENDGAMES.map((e) => e.group))]
  return (
    <div className="page scroll"><div className="wrap">
      <header className="head"><div><h1>Endgames</h1><p className="dim">Positions every strong player knows by heart. You play them out against full-strength Stockfish.</p></div><div className="big-r"><span>Mastered</span><b>{Object.keys(done).length}<small> of {ENDGAMES.length}</small></b></div></header>
      {groups.map((g) => <section key={g} className="tgroup"><h3>{g}</h3><div className="ops">
        {ENDGAMES.filter((e) => e.group === g).map((e) => <button key={e.id} className="op" onClick={() => startEndgame(e)}><div className="mini"><Board fen={e.fen} orientation={e.side} /></div><div><b>{e.name}</b><span className="dim">{e.goal === 'win' ? 'Win' : 'Hold the draw'} · {['', 'First steps', 'Essential', 'Club level', 'Advanced'][e.level]}</span><p>{e.idea}</p>{done[e.id] ? <em className="ok"><Check weight="bold" />Done {done[e.id] > 1 ? `${done[e.id]} times` : 'once'}</em> : null}</div></button>)}
      </div></section>)}
    </div></div>
  )
}
