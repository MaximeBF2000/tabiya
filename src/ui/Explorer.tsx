import { useEffect, useState } from 'react'
import { call, type Color, type Explore } from '../lib/api'
import { fail, go, useStore } from '../lib/store'
import { Seg, Spinner } from './bits'

const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n.toLocaleString('en-GB'))
/** What people play here and how it turns out: masters, players at one level, or you. */
export function Explorer({ fen, onMove, onHover }: { fen: string; onMove: (uci: string) => void; onHover: (uci: string | null) => void }) {
  const [src, setSrc] = useState<'players' | 'masters' | 'mine'>('players')
  const [band, setBand] = useState<number | null>(null)
  const [color, setColor] = useState<Color>('white')
  const [d, setD] = useState<Explore | null>(null)
  const online = useStore((s) => s.stats!.online)
  useEffect(() => { let on = true; call<Explore>('explore', { fen, source: src, band, color }).then((r) => on && setD(r)).catch(fail); return () => { on = false } }, [fen, src, band, color])
  useEffect(() => () => onHover(null), [fen]) // eslint-disable-line
  const pct = (a: number, n: number) => Math.round((a / n) * 100)
  return (
    <div className="scroll pad stack explorer">
      <Seg label="Whose games" value={src} onChange={(v) => { setD(null); setSrc(v) }} options={[['players', 'Players'], ['masters', 'Masters'], ['mine', 'You']]} />
      {src === 'players' && <div className="row"><span className="dim">Rated</span><select aria-label="Rating group" value={band ?? d?.band ?? 2} onChange={(e) => setBand(+e.target.value)}>{(d?.info.bands ?? []).map((b, i) => <option key={b} value={i}>{b}</option>)}</select></div>}
      {src === 'mine' && <Seg label="Your colour" value={color} onChange={setColor} options={[['white', 'You as White'], ['black', 'You as Black']]} />}
      {!d ? <Spinner /> : d.moves.length ? <>
        <table className="exp" onMouseLeave={() => onHover(null)}><thead><tr><th>Move</th><th>Played</th><th>White wins, draw, Black wins</th></tr></thead><tbody>
          {d.moves.map((m) => { const n = m.w + m.d + m.l; return (
            <tr key={m.uci} tabIndex={0} title={m.name ?? undefined} onClick={() => onMove(m.uci)} onKeyDown={(e) => e.key === 'Enter' && onMove(m.uci)} onMouseEnter={() => onHover(m.uci)}>
              <td><b>{m.san}</b></td><td>{pct(n, d.total) || '<1'}%<em>{short(n)}</em></td>
              <td><div className="wdl" aria-label={`${pct(m.w, n)}% White, ${pct(m.d, n)}% draws, ${pct(m.l, n)}% Black`}>{([['w', m.w], ['d', m.d], ['b', m.l]] as const).map(([k, v]) => v > 0 && <i key={k} className={k} style={{ flexGrow: v }}>{pct(v, n) >= 14 ? `${pct(v, n)}%` : ''}</i>)}</div></td>
            </tr>) })}
        </tbody></table>
        <p className="dim small">{src === 'mine' ? `${d.total} of your games reached this position.` : `${short(d.total)} games here. ${src === 'masters' ? `From ${short(d.info.masters)} tournament games where both players were rated 2200 or more.` : `From a sample of ${short(d.info.players)} Lichess blitz, rapid and classical games. Ratings here are Lichess ratings, which run higher than Chess.com ones.`}`}</p>
      </> : <p className="dim">{src === 'mine' ? 'You have not reached this position with this colour yet.' : 'Too few games reached this position. You are on your own from here.'}</p>}
      {src === 'mine' && !online.n && <div className="note"><b>Add your online games</b>Import from Lichess or Chess.com to see your full opening history here.<div className="row"><button className="btn sm" onClick={() => go({ page: 'games' })}>Import games</button></div></div>}
    </div>
  )
}
