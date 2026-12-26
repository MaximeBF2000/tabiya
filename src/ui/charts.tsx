import { useRef, useState } from 'react'
import type { MoveClass } from '../lib/api'

const useW = () => 380
/** White's win chance over the game; click or drag to jump to a move. */
export function EvalGraph({ wins, classes, labels, ply, onPly }: { wins: number[]; classes: MoveClass[]; labels: string[]; ply: number; onPly: (n: number) => void }) {
  const W = useW(), H = 84, n = Math.max(1, wins.length - 1)
  const [h, setH] = useState<number | null>(null)
  const el = useRef<SVGSVGElement>(null)
  const x = (i: number) => (i / n) * W, y = (w: number) => H - (w / 100) * H
  const path = wins.map((w, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(w).toFixed(1)}`).join('')
  const at = (e: React.PointerEvent) => { const r = el.current!.getBoundingClientRect(); return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n))) }
  return (
    <div className="egraph">
      <svg ref={el} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="White's winning chances through the game"
        onPointerMove={(e) => { const i = at(e); setH(i); if (e.buttons) onPly(i) }} onPointerLeave={() => setH(null)} onPointerDown={(e) => onPly(at(e))}>
        <rect width={W} height={H} className="eb" /><path d={`${path}L${W},${H}L0,${H}Z`} className="ew" />
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="mid" />
        <line x1={x(ply)} x2={x(ply)} y1="0" y2={H} className="cur" />{h !== null && <line x1={x(h)} x2={x(h)} y1="0" y2={H} className="hov" />}
      </svg>
      {classes.map((c, i) => ['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(c) && <button key={i} aria-label={`Move ${labels[i]}`} className={`edot c-${c}`} style={{ left: `${((i + 1) / n) * 100}%`, top: `${100 - wins[i + 1]}%` }} onClick={() => onPly(i + 1)} />)}
      {h !== null && h > 0 && <span className="tip" style={{ left: `${Math.min(82, Math.max(18, (h / n) * 100))}%` }}>{labels[h - 1]}</span>}
    </div>
  )
}

export interface Series { name: string; color: string; points: { t: number; v: number }[] }
export function LineChart({ series, height = 180, unit = '' }: { series: Series[]; height?: number; unit?: string }) {
  const W = 440, H = height, P = { l: 40, r: 14, t: 12, b: 22 }
  const [hx, setHx] = useState<number | null>(null)
  const el = useRef<SVGSVGElement>(null)
  const all = series.flatMap((s) => s.points)
  if (all.length < 2) return <div className="chart-empty">Your chart starts after a few sessions.</div>
  const t0 = Math.min(...all.map((p) => p.t)), t1 = Math.max(...all.map((p) => p.t)) || t0 + 1
  let lo = Math.min(...all.map((p) => p.v)), hi = Math.max(...all.map((p) => p.v))
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => (hi - lo + 1) / s <= 4) ?? 1000
  lo = Math.floor(lo / step) * step; hi = Math.max(lo + step, Math.ceil(hi / step) * step)
  const x = (t: number) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r), y = (v: number) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b)
  const ticks: number[] = []; for (let v = lo; v <= hi; v += step) ticks.push(v)
  const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const tHover = hx === null ? null : t0 + ((hx - P.l) / (W - P.l - P.r)) * (t1 - t0)
  const near = tHover === null ? [] : series.filter((s) => s.points.length).map((s) => ({ s, p: s.points.reduce((a, b) => (Math.abs(b.t - tHover) < Math.abs(a.t - tHover) ? b : a)) }))
  return (
    <div className="lchart">
      {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}
      <svg ref={el} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.name).join(' and ')} onPointerMove={(e) => { const r = el.current!.getBoundingClientRect(); setHx(Math.max(P.l, Math.min(W - P.r, ((e.clientX - r.left) / r.width) * W))) }} onPointerLeave={() => setHx(null)}>
        {ticks.map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="grid" /><text x={P.l - 8} y={y(v) + 4} textAnchor="end">{v}{unit}</text></g>)}
        <text x={P.l} y={H - 4}>{day(t0)}</text>{day(t1) !== day(t0) && <text x={W - P.r} y={H - 4} textAnchor="end">{day(t1)}</text>}
        {series.map((s) => <path key={s.name} d={s.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
        {series.map((s) => { const p = s.points[s.points.length - 1]; return p && <circle key={s.name} cx={x(p.t)} cy={y(p.v)} r="4" fill={s.color} className="ring" /> })}
        {near.map(({ s, p }) => <circle key={s.name} cx={x(p.t)} cy={y(p.v)} r="5" fill={s.color} className="ring" />)}
      </svg>
      {near.length > 0 && <div className="ltip" style={{ left: `${Math.min(80, (hx! / W) * 100)}%` }}><span>{day(near[0].p.t)}</span>{near.map(({ s, p }) => <b key={s.name}><i style={{ background: s.color }} />{Math.round(p.v)}{unit}</b>)}</div>}
    </div>
  )
}

export function Activity({ days, today, weeks = 20 }: { days: { day: number; puzzles: number; games: number }[]; today: number; weeks?: number }) {
  const m = new Map(days.map((d) => [d.day, d]))
  const dow = (new Date().getDay() + 6) % 7
  const first = today - dow - (weeks - 1) * 7
  return (
    <div className="activity" style={{ gridTemplateColumns: `repeat(${weeks}, 1fr)` }}>
      {Array.from({ length: weeks * 7 }, (_, i) => {
        const d = first + i, v = m.get(d), n = (v?.puzzles ?? 0) + (v?.games ?? 0) * 8
        if (d > today) return <i key={i} className="future" />
        const label = new Date(d * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
        return <i key={i} className={`l${n === 0 ? 0 : n < 8 ? 1 : n < 20 ? 2 : n < 40 ? 3 : 4}`} title={`${label}: ${v ? `${v.puzzles} puzzles, ${v.games} games` : 'no training'}`} />
      })}
    </div>
  )
}
export function Bar({ value, label }: { value: number; label?: string }) { return <span className="bar" role="img" aria-label={label ?? `${Math.round(value * 100)}%`}><i style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} /></span> }
