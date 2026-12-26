import { useState } from 'react'
import type { Color } from '../lib/api'
import { turn, tryPos } from '../lib/chess'
import { COACH, ENGINE } from '../lib/content'
import { go, useStore, type Route } from '../lib/store'
import { suggested } from '../pages/Play'
import { Modal, Seg } from './bits'

/** Sets up a game from any position, with every move judged. */
export function Practice({ fen, side, back, onClose }: { fen: string; side?: Color; back?: Route; onClose: () => void }) {
  const r = useStore((s) => s.stats!.play.r)
  const [me, setMe] = useState<Color>(side ?? turn(fen))
  const [opp, setOpp] = useState<'engine' | 'level' | 'coach'>('engine')
  const bot = opp === 'engine' ? ENGINE : opp === 'level' ? suggested(r) : { ...COACH, elo: Math.round(r) }
  const over = tryPos(fen)?.isEnd()
  return (
    <Modal onClose={onClose}>
      <h2>Play from this position</h2>
      <p className="dim">Every move you make is judged at once, and you can take any of them back. Nothing here counts towards your rating.</p>
      <div className="field"><span>Your side</span><Seg label="Your side" value={me} onChange={setMe} options={[['white', 'White'], ['black', 'Black']]} /></div>
      <div className="field"><span>Opponent</span><Seg label="Opponent" value={opp} onChange={setOpp} options={[['engine', 'Stockfish'], ['level', suggested(r).name], ['coach', 'Coach']]} /></div>
      <p className="dim">{opp === 'engine' ? 'Full strength: the hardest test of a winning position.' : opp === 'level' ? `Around your level (${bot.elo}).` : 'Adapts to you and explains its own moves.'}</p>
      {over && <p className="note bad">The game is already over in this position.</p>}
      <div className="row end"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={over} onClick={() => go({ page: 'game', key: Date.now(), config: { bot, color: me, base: 0, inc: 0, assist: 'coach', startFen: fen, moves: [], practice: true, coach: opp === 'coach', back } })}>Start</button></div>
    </Modal>
  )
}
