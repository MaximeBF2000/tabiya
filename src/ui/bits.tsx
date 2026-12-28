import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowsClockwise, Play as PlayIcon, Stop, CaretLeft, CaretRight, SkipBack, SkipForward, Check, Copy } from '@phosphor-icons/react'
import type { Color, Demo, Line, MoveClass, Point, Why } from '../lib/api'
import { captured, evalText, numbered, turn, winPct, type Step } from '../lib/chess'
import { CLASSES } from '../lib/content'
import { useStore, type BotInfo } from '../lib/store'
import { useDemo } from '../lib/demo'

const L: Record<string, string> = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: 'P' }
export function PieceImg({ color, role, className }: { color: Color; role: string; className?: string }) {
  const set = useStore((s) => s.settings.pieces)
  return <img className={className} draggable={false} alt="" src={`/pieces/${set}/${color[0]}${L[role] ?? role.toUpperCase()}.svg`} />
}
export function Avatar({ bot, size = 48 }: { bot: Pick<BotInfo, 'hue' | 'piece'>; size?: number }) {
  return <span className="avatar" style={{ width: size, height: size, ['--hue' as any]: bot.hue }}><PieceImg color="white" role={bot.piece} /></span>
}
export function MeAvatar({ size = 40 }: { size?: number }) { return <span className="avatar me" style={{ width: size, height: size }}><PieceImg color="black" role="knight" /></span> }

export function EvalBar({ line, orientation }: { line?: Line | null; orientation: Color }) {
  const w = winPct(line)
  const shown = line?.mate != null ? w : Math.max(4, Math.min(96, w))
  const whiteAhead = line?.mate != null ? line.mate > 0 : (line?.cp ?? 0) >= 0
  return (
    <div className={`evalbar ${orientation}`} role="img" aria-label={line ? `Evaluation ${evalText(line)}` : 'Evaluation pending'} title={line ? `${evalText(line)} at depth ${line.depth}` : ''}>
      <div className="fill" style={{ height: `${shown}%` }} />
      {line && <span className={whiteAhead ? 'w' : 'b'}>{evalText(line, false)}</span>}
    </div>
  )
}

export function ClassBadge({ cls, size = 20 }: { cls: MoveClass; size?: number }) {
  return <span className={`cls c-${cls}`} style={{ width: size, height: size, fontSize: size * 0.56 }} title={CLASSES[cls].label}>{CLASSES[cls].glyph}</span>
}

export function MoveList({ start, moves, ply, onPly, classes }: { start: string; moves: Step[]; ply: number; onPly?: (n: number) => void; classes?: (MoveClass | undefined)[] }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const b = box.current, a = b?.querySelector<HTMLElement>('.on')
    if (b && a) { const t = a.offsetTop - b.clientHeight / 2; b.scrollTo({ top: Math.max(0, t) }) }
  }, [ply, moves.length])
  if (!moves.length) return <div className="moves empty">Moves will appear here.</div>
  const black = turn(start) === 'black'
  const n0 = Number(start.split(' ')[5] ?? 1)
  const rows: { n: number; w?: number; b?: number }[] = []
  moves.forEach((_, i) => { const k = i + (black ? 1 : 0); const r = Math.floor(k / 2); rows[r] ??= { n: n0 + r }; if (k % 2 === 0) rows[r].w = i; else rows[r].b = i })
  const cell = (i?: number) => i === undefined ? <span className="mv none" /> : (
    <button className={`mv ${ply === i + 1 ? 'on' : ''}`} onClick={() => onPly?.(i + 1)}>
      {moves[i].san}{classes?.[i] && !['good', 'excellent', 'best', 'forced', 'book'].includes(classes[i]!) && <ClassBadge cls={classes[i]!} size={16} />}
    </button>)
  return <div className="moves" ref={box}>{rows.map((r) => <div className="mrow" key={r.n}><span className="num">{r.n}</span>{cell(r.w)}{cell(r.b)}</div>)}</div>
}

export function NavBar({ ply, total, onPly, onFlip, children }: { ply: number; total: number; onPly: (n: number) => void; onFlip?: () => void; children?: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      const m: Record<string, number> = { ArrowLeft: ply - 1, ArrowRight: ply + 1, ArrowUp: 0, ArrowDown: total }
      if (e.key in m) { e.preventDefault(); onPly(Math.max(0, Math.min(total, m[e.key]))) }
      if (e.key === 'F' && !e.metaKey && !e.ctrlKey) onFlip?.()
    }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [ply, total, onPly, onFlip])
  return (
    <div className="navbar">
      <button className="icon" title="Start (↑)" onClick={() => onPly(0)} disabled={!ply}><SkipBack weight="fill" /></button>
      <button className="icon" title="Back (←)" onClick={() => onPly(ply - 1)} disabled={!ply}><CaretLeft weight="bold" /></button>
      <button className="icon" title="Forward (→)" onClick={() => onPly(ply + 1)} disabled={ply >= total}><CaretRight weight="bold" /></button>
      <button className="icon" title="End (↓)" onClick={() => onPly(total)} disabled={ply >= total}><SkipForward weight="fill" /></button>
      <span className="grow" />
      {children}
      {onFlip && <button className="icon" title="Flip board (Shift+F)" onClick={onFlip}><ArrowsClockwise weight="bold" /></button>}
    </div>
  )
}

export function Points({ points, onHover }: { points: Point[]; onHover?: (p: Point | null) => void }) {
  return <ul className="points">{points.map((p, i) => <li key={i} className={`k-${p.kind}`} onMouseEnter={() => onHover?.(p)} onMouseLeave={() => onHover?.(null)}>{p.text}{p.demo && <ShowMe demo={p.demo} />}</li>)}</ul>
}
/** Plays the point out on the board, move by move. */
export function ShowMe({ demo }: { demo: Demo }) {
  const s = useDemo(), on = s.demo === demo
  return (
    <span className="showme">
      <button className={on ? 'on' : ''} onClick={() => (on ? s.stop() : s.play(demo))}>{on ? <Stop weight="fill" /> : <PlayIcon weight="fill" />}{on ? 'Stop' : demo.label}</button>
      {on && <span className="reel">{s.line.map((m, i) => <span key={i} className={i + 1 === s.step ? 'on' : i < s.step ? 'past' : ''}>{m.san}</span>)}</span>}
    </span>
  )
}
export function WhyCard({ why, cls, fen, onHover, showLine = true, children }: { why: Why; cls?: MoveClass; fen?: string; onHover?: (p: Point | null) => void; showLine?: boolean; children?: ReactNode }) {
  return (
    <div className={`why ${cls ? `b-${cls}` : ''}`}>
      <div className="why-h">{cls && <ClassBadge cls={cls} size={24} />}<strong>{why.headline}</strong></div>
      <Points points={why.points} onHover={onHover} />
      {showLine && why.line.length > 1 && fen && <div className="line"><span>Line</span>{numbered(fen, why.line)}</div>}
      {children}
    </div>
  )
}

export function Captured({ fen, start, color }: { fen: string; start: string; color: Color }) {
  const c = captured(fen, start); const lead = color === 'white' ? c.lead : -c.lead
  return <span className="captured">{c[color].map((r, i) => <PieceImg key={i} color={color === 'white' ? 'black' : 'white'} role={r} className={i && c[color][i - 1] !== r ? 'gap' : ''} />)}{lead > 0 && <em>+{lead}</em>}</span>
}

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label?: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button key={String(v)} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
}
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>
}
export function CopyButton({ text, label }: { text: () => string; label: string }) {
  const [ok, set] = useState(false)
  return <button className="btn ghost sm" onClick={async () => { await navigator.clipboard.writeText(text()); set(true); setTimeout(() => set(false), 1200) }}>{ok ? <Check weight="bold" /> : <Copy />}{ok ? 'Copied' : label}</button>
}
export function Modal({ children, onClose, wide }: { children: ReactNode; onClose?: () => void; wide?: boolean }) {
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [onClose])
  return <div className="modal" onClick={onClose}><div className={`sheet ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>{children}</div></div>
}
export const Spinner = () => <span className="spin" aria-label="Loading" />
export const Rating = ({ r, rd }: { r: number; rd?: number }) => <>{r}{rd !== undefined && rd > 110 ? <span className="prov" title="Still settling: play more to firm it up">?</span> : null}</>
export const ago = (ts: number) => {
  const d = Date.now() / 1000 - ts
  if (d < 90) return 'just now'; if (d < 3600) return `${Math.round(d / 60)} min ago`; if (d < 86400) return `${Math.round(d / 3600)} h ago`
  if (d < 7 * 86400) return `${Math.round(d / 86400)} d ago`
  return new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
