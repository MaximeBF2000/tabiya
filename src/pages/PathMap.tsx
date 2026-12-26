import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Crown, LockSimple, Star } from '@phosphor-icons/react'
import { call } from '../lib/api'
import { fail, go, useStore } from '../lib/store'
import { isOpen, level, LEVELS_PER, nextLevel, pathKey, WORLDS, type PathStars } from '../lib/path'
import { PieceImg } from '../ui/bits'

const STEP = 92, W = 460, X = (i: number) => W / 2 + Math.sin(i * 0.95) * 135, Y = (i: number) => 52 + i * STEP
export const Stars = ({ n, size = 14 }: { n: number; size?: number }) => <span className="stars" aria-label={`${n} of 3 stars`}>{[1, 2, 3].map((k) => <Star key={k} size={size} weight="fill" className={k <= n ? 'on' : ''} />)}</span>

export function PathMap() {
  const rating = useStore((s) => s.stats!.puzzle.r)
  const [stars, setStars] = useState<PathStars | null>(null)
  const cur = useRef<HTMLButtonElement>(null)
  useEffect(() => { call('kv_get', { key: 'path' }).then((d) => setStars(d ?? {})).catch(fail) }, [])
  useEffect(() => { if (stars) cur.current?.scrollIntoView({ block: 'center' }) }, [stars])
  if (!stars) return null
  const [cw, cl] = nextLevel(stars, rating)
  const total = Object.values(stars).reduce((a, b) => a + b, 0)
  const line = Array.from({ length: LEVELS_PER * 8 - 7 }, (_, k) => k / 8).map((i, k) => `${k ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(i).toFixed(1)}`).join('')
  return (
    <div className="page scroll">
      <div className="path-top"><button className="icon" title="Back to puzzles" onClick={() => go({ page: 'puzzles' })}><ArrowLeft weight="bold" /></button><h1>Puzzle path</h1><span className="grow" /><span className="path-total"><Star weight="fill" size={18} />{total} of {WORLDS.length * LEVELS_PER * 3}</span></div>
      {WORLDS.map((w, wi) => {
        const got = Array.from({ length: LEVELS_PER }, (_, l) => stars[pathKey(wi, l)] ?? 0), open = isOpen(stars, wi, 0, rating)
        return (
          <section key={w.name} className={`world ${open ? '' : 'shut'}`} style={{ ['--hue' as any]: w.hue }}>
            <header><PieceImg color="white" role={w.piece} /><div><span>World {wi + 1} · {w.from} to {w.to}</span><h2>{w.name}</h2><p>{w.text}</p></div><em>{got.reduce((a, b) => a + b, 0)}/{LEVELS_PER * 3}</em></header>
            <div className="trail" style={{ width: W, height: Y(LEVELS_PER - 1) + 74 }}>
              <svg width={W} height={Y(LEVELS_PER - 1) + 74} aria-hidden><path d={line} /></svg>
              {got.map((n, l) => {
                const L = level(wi, l), can = isOpen(stars, wi, l, rating), here = wi === cw && l === cl
                return (
                  <button key={l} ref={here ? cur : undefined} disabled={!can} className={`node ${n ? 'done' : ''} ${here ? 'here' : ''} ${L.boss ? 'boss' : ''}`} style={{ left: X(l), top: Y(l) }} title={can ? `${L.name}, around ${L.rating}` : 'Finish the level before this one first'} onClick={() => go({ page: 'solve', mode: { kind: 'path', world: wi, level: l }, key: Date.now() })}>
                    <i>{!can ? <LockSimple size={20} weight="fill" /> : L.boss ? <Crown size={26} weight="fill" /> : l + 1}</i>
                    <span className={X(l) > W / 2 ? 'left' : ''}><b>{L.name}</b>{n > 0 ? <Stars n={n} /> : here ? 'Start here' : `${L.count} puzzles`}</span>
                  </button>)
              })}
            </div>
          </section>)
      })}
    </div>
  )
}
