import { useEffect, useRef, useState } from 'react'
import { Chessground } from 'chessground'
import type { Api } from 'chessground/api'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { useDemo, usePeek } from '../lib/demo'
import { digitKey, read, spellings } from '../lib/keymove'
import { dests, isCheck, isPromotion, norm, turn } from '../lib/chess'
import type { Color, MoveClass } from '../lib/api'
import { CLASSES } from '../lib/content'
import { useStore } from '../lib/store'
import { PieceImg } from './bits'

export interface Arrow { from: string; to?: string; brush?: 'best' | 'alt' | 'threat' | 'hint' | 'played' }
interface Props {
  fen: string; orientation: Color; lastMove?: string | null; movable?: Color | 'both' | null
  onMove?: (uci: string) => void; arrows?: Arrow[]; badge?: { square: string; cls: MoveClass } | null; premove?: boolean
}
const pair = (u?: string | null) => (u ? ([u.slice(0, 2), u.slice(2, 4)] as Key[]) : undefined)
const B_COLOR: Record<string, string> = { brilliant: '#1a9c97', great: '#3f7fc4', best: '#3d8f5a', excellent: '#3d8f5a', good: '#6b8f7b', book: '#8a7a5e', forced: '#7b8587', inaccuracy: '#d99a1c', mistake: '#dd7426', miss: '#cc4f57', blunder: '#c93a34' }

export function Board({ fen: fen0, orientation, lastMove: last0, movable: movable0 = null, onMove, arrows: arrows0 = [], badge: badge0, premove }: Props) {
  // A running demonstration takes the board over until it ends or the position changes.
  const { demo, line, step, stop } = useDemo()
  useEffect(() => stop, [fen0, stop])
  // A move pointed at in the chat. If it comes later in a line, the board shows the position it is played from.
  const { peek, hide } = usePeek()
  useEffect(() => () => hide(), [fen0, hide])
  const away = !demo && !!peek && peek.fen.split(' ')[0] !== fen0.split(' ')[0]
  const fen = demo ? (step ? line[step - 1].fen : demo.fen) : away ? peek!.fen : fen0
  const lastMove = demo ? (step ? line[step - 1].uci : null) : away ? null : last0
  const movable = demo || away ? null : movable0, badge = demo || peek ? null : badge0
  const arrows: Arrow[] = demo ? (step === demo.at ? demo.marks.map(([from, to]) => ({ from, to, brush: 'threat' as const })) : []) : peek ? [{ from: peek.uci.slice(0, 2) }, { from: peek.uci.slice(0, 2), to: peek.uci.slice(2, 4) }] : arrows0
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const { coords, animation, keyboard } = useStore((s) => s.settings)
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null)
  // Bumped after each attempt so a move the page rejects snaps back.
  const [sync, setSync] = useState(0)
  const cb = useRef(onMove); cb.current = onMove
  const fenRef = useRef(fen); fenRef.current = fen

  useEffect(() => {
    api.current = Chessground(el.current!, {
      trustAllEvents: import.meta.env.DEV, // lets scripted UI checks move pieces in development
      fen, orientation, // start on the right position instead of animating to it
      drawable: { brushes: {
        green: { key: 'g', color: '#2f8a5b', opacity: 0.9, lineWidth: 10 }, red: { key: 'r', color: '#c93a34', opacity: 0.9, lineWidth: 10 }, blue: { key: 'b', color: '#2f6fb0', opacity: 0.9, lineWidth: 10 }, yellow: { key: 'y', color: '#d99a1c', opacity: 0.9, lineWidth: 10 },
        best: { key: 'best', color: '#e4572e', opacity: 0.95, lineWidth: 10 }, alt: { key: 'alt', color: '#2c6f80', opacity: 0.6, lineWidth: 8 }, threat: { key: 'threat', color: '#b3262b', opacity: 0.75, lineWidth: 8 }, hint: { key: 'hint', color: '#d99a1c', opacity: 0.95, lineWidth: 10 }, played: { key: 'played', color: '#5b6b70', opacity: 0.6, lineWidth: 8 },
      } as any },
    })
    const ro = new ResizeObserver(() => api.current?.redrawAll())
    ro.observe(el.current!)
    return () => { ro.disconnect(); api.current?.destroy() }
  }, [])

  const shapes = JSON.stringify([arrows, badge])
  useEffect(() => {
    const t = turn(fen)
    const can = movable === 'both' || movable === t
    const auto: DrawShape[] = arrows.map((a) => ({ orig: a.from as Key, dest: a.to as Key | undefined, brush: a.brush ?? 'best' }))
    if (badge) auto.push({ orig: badge.square as Key, customSvg: { center: 'orig', html: `<g transform="translate(74,-6)"><circle cx="16" cy="16" r="17" fill="${B_COLOR[badge.cls]}" stroke="#fff" stroke-width="2.5"/><text x="16" y="23" text-anchor="middle" font-size="20" font-weight="800" font-family="Schibsted Grotesk Variable, sans-serif" fill="#fff">${CLASSES[badge.cls].glyph}</text></g>` } })
    api.current!.set({
      fen, orientation, turnColor: t, lastMove: pair(lastMove), check: isCheck(fen), coordinates: coords,
      animation: { enabled: animation, duration: 180 }, highlight: { lastMove: true, check: true },
      movable: { free: false, color: movable ?? undefined, dests: can ? dests(fen) : new Map(), showDests: true, events: { after: (from, to) => {
        const f = fenRef.current
        if (isPromotion(f, from, to)) setPromo({ from, to })
        else { cb.current?.(norm(f, from + to)); setSync((n) => n + 1) }
      } } },
      premovable: { enabled: !!premove }, draggable: { enabled: true, showGhost: true }, selectable: { enabled: true },
      drawable: { autoShapes: auto },
    })
    if (can) api.current!.playPremove()
  }, [fen, orientation, lastMove, movable, shapes, coords, animation, premove, sync]) // eslint-disable-line

  const pick = (r: string | null) => {
    const p = promo!; setPromo(null)
    if (r) cb.current?.(p.from + p.to + r)
    setSync((n) => n + 1)
  }
  // Typed moves: "Nf3", "exd5", "O-O", "e8q" or "e2e4", without touching the mouse.
  const [typed, setTyped] = useState('')
  const [note, setNote] = useState('')
  const typedRef = useRef('')
  const mine = keyboard && !promo && (movable === 'both' || movable === turn(fen))
  useEffect(() => {
    if (!mine) return
    const all = spellings(fen); let timer = 0
    const put = (t: string, n = '') => { typedRef.current = t; setTyped(t); setNote(n) }
    const done = (uci: string) => { put(''); cb.current?.(uci); setSync((n) => n + 1) }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.('input,textarea,select,[role=dialog]')) return
      const t = typedRef.current
      const eat = () => { e.preventDefault(); e.stopImmediatePropagation() }
      if (t && e.key === 'Escape') { eat(); clearTimeout(timer); return put('') }
      if (t && e.key === 'Backspace') { eat(); clearTimeout(timer); return put(t.slice(0, -1)) }
      if (t && e.key === 'Enter') {
        eat(); clearTimeout(timer)
        const r = read(all, t).move ?? read(all, t + 'q').move // a bare "e8" means a queen
        return r ? done(r.uci) : put(t, read(all, t).many ? 'Which one? Add its file, like Nbd2' : 'Not a legal move')
      }
      const k = digitKey(e, t)
      if (!/^[a-hnrqkxoNBRQKO0-8=+#-]$/.test(k) || (!t && /[1-8x=+#-]/.test(k)) || k === '0' && t && !/^[0oO]/.test(t)) return
      eat(); clearTimeout(timer)
      const s = t + k, r = read(all, s)
      if (r.move && !r.more) return done(r.move.uci)
      put(s, r.many ? 'Which one? Add its file, like Nbd2' : !r.move && !r.more ? 'Not a legal move' : '')
      // "O-O" could still become "O-O-O": wait a moment before playing it.
      if (r.move) timer = window.setTimeout(() => done(r.move!.uci), 900)
    }
    window.addEventListener('keydown', onKey, true)
    return () => { clearTimeout(timer); put(''); window.removeEventListener('keydown', onKey, true) }
  }, [mine, fen])
  const c = turn(fen)
  const col = promo ? promo.to.charCodeAt(0) - 97 : 0
  return (
    <div className={`board ${demo || away ? 'demo' : ''}`}>
      <div ref={el} className="cg-wrap" />
      {typed && <div className={`typed ${note ? 'bad' : ''}`}><b>{typed}</b>{note && <span>{note}</span>}</div>}
      {promo && (
        <div className="promo" onClick={() => pick(null)}>
          <div className="promo-col" style={{ left: `${(orientation === 'white' ? col : 7 - col) * 12.5}%`, [c === orientation ? 'top' : 'bottom']: 0 }}>
            {(['q', 'n', 'r', 'b'] as const).map((r) => <button key={r} aria-label={`Promote to ${r}`} onClick={(e) => { e.stopPropagation(); pick(r) }}><PieceImg color={c} role={r} /></button>)}
          </div>
        </div>
      )}
    </div>
  )
}
