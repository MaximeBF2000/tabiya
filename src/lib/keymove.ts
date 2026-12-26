import { makeSan } from 'chessops/san'
import { makeUci } from 'chessops/util'
import { norm, tryPos } from './chess'
import type { NormalMove } from 'chessops/types'

export interface Typed { uci: string; san: string }
const strip = (s: string) => s.replace(/[x+#=\-:]/g, '').replace(/0/g, 'O')

/** All legal moves of a position with the spellings a player may type for them. */
export function spellings(fen: string): [string, Typed][] {
  const p = tryPos(fen); if (!p) return []
  const out: [string, Typed][] = []
  for (const [from, tos] of p.allDests()) for (const to of tos) {
    const pc = p.board.get(from)!
    const promo = pc.role === 'pawn' && (to >= 56 || to < 8)
    for (const promotion of promo ? (['queen', 'knight', 'rook', 'bishop'] as const) : [undefined]) {
      const m: NormalMove = { from, to, promotion }
      const san = makeSan(p, m), uci = norm(fen, makeUci(m)), t = { uci, san }
      out.push([strip(san), t]); out.push([uci, t])
    }
  }
  return out
}
/** What the typed text means so far: the move it names, and whether more letters could still change it. */
export function read(all: [string, Typed][], text: string): { move: Typed | null; more: boolean; many: boolean } {
  const t = strip(text)
  const look = (q: string, fold: boolean) => {
    const f = (s: string) => (fold ? s.toLowerCase() : s), k = f(q)
    const hit = all.filter(([s]) => f(s) === k).map((x) => x[1])
    const uniq = [...new Map(hit.map((h) => [h.uci, h])).values()]
    const more = all.some(([s]) => { const x = f(s); return x.length > k.length && x.startsWith(k) })
    return { uniq, more }
  }
  let r = look(t, false)
  if (!r.uniq.length && !r.more) r = look(t, true)
  // "Nd2" when two knights can go there: tell the player instead of guessing.
  const m = /^([nbrqkNBRQK])([a-h][1-8])$/.exec(t)
  const many = !r.uniq.length && !!m && new Set(all.filter(([s]) => s[0] === m[1].toUpperCase() && s.length > 3 && s.endsWith(m[2])).map((x) => x[1].uci)).size > 1
  return { move: r.uniq.length === 1 ? r.uniq[0] : null, more: r.more, many }
}

/** The character a key stands for. On layouts such as French AZERTY the top row types & é " ' until Shift is held, so the digit is read from the key itself. */
export function digitKey(e: { key: string; code: string }, typed = ''): string {
  const d = /^Digit(\d)$/.exec(e.code)?.[1]
  if (!d || /^[\d#=]$/.test(e.key)) return e.key
  // The same row holds "-", which castling needs.
  if (e.key === '-' && /^[0oO]/.test(typed)) return e.key
  return d
}
