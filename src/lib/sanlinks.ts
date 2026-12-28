import { parseSan } from 'chessops/san'
import { makeUci } from 'chessops/util'
import type { NormalMove } from 'chessops/types'
import type { Color } from './api'
import { fenOf, fromSans, isCheck, norm, play, tryPos, turn } from './chess'

/** A move named in a text, tied to the position it is played from. */
export interface MoveRef { fen: string; uci: string; color: Color; role: string }
export interface Seg { text: string; bold: boolean; move?: MoveRef }
/** Lines the coach was told about, as SAN from a position. */
export interface Ref { fen: string; sans: string[] }
export interface Ground { fen: string; start: string; moves: string[]; refs?: Ref[] }

const SAN = /(?<![A-Za-z0-9])(?:O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=?[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?(?![A-Za-z0-9])/g
const plain = (s: string) => s.replace(/[+#x=]/g, '').replace(/0/g, 'O')

function legal(fen: string, san: string): MoveRef | null {
  const p = tryPos(fen); if (!p) return null
  const m = parseSan(p, san.replace(/0/g, 'O').replace(/[+#]/g, '')) as NormalMove | undefined; if (!m) return null
  return { fen, uci: norm(fen, makeUci(m)), color: p.turn, role: p.board.get(m.from)!.role }
}
/** The same board with the other side to move: that is how threats and replies are talked about. */
function flipped(fen: string): string | null {
  const f = fen.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-'
  const p = tryPos(f.join(' ')); return p && fenOf(p)
}

/**
 * Splits an answer into text and moves. A move becomes a link only when it can be found: legal on the board now,
 * for either side, or part of the game or of a line the coach was given. Anything else stays plain text.
 */
export function link(text: string, g: Ground): Seg[][] {
  const back = flipped(g.fen)
  const game = g.moves.length ? played(g) : []
  const lines = (g.refs ?? []).map((r) => ({ sans: r.sans, steps: null as ReturnType<typeof fromSans> | null, fen: r.fen }))
  const inRefs = (san: string): MoveRef | null => {
    for (const l of lines) {
      const i = l.sans.findIndex((s) => plain(s) === plain(san)); if (i < 0) continue
      l.steps ??= fromSans(l.fen, l.sans)
      const r = i <= l.steps.length && legal(i ? l.steps[i - 1].fen : l.fen, san); if (r) return r
    }
    return null
  }
  const inGame = (san: string) => { for (let i = game.length - 1; i >= 0; i--) if (plain(game[i].san) === plain(san)) return legal(game[i].from, san); return null }

  return text.split(/\n+/).filter(Boolean).map((par) => {
    const out: Seg[] = []
    let end: string | null = null // the position after the last move found, for lines such as "Nf3 Nc6 Bb5"
    let gap = ''
    par.replace(/^[-*] /, '• ').split(/\*\*(.+?)\*\*/g).forEach((part, k) => {
      if (!part) return
      const bold = k % 2 === 1, onlyMoves = bold && !/[A-Za-z]/.test(part.replace(SAN, ''))
      let from = 0
      for (const m of part.matchAll(SAN)) {
        const before = part.slice(from, m.index); gap += before
        if (before) out.push({ text: before, bold })
        from = m.index + m[0].length
        const tight = end !== null && /^[\s\d.…]*$/.test(gap), loose = end !== null && /^[\s\d.…,;:()→-]*$/.test(gap)
        const black = /(…|\.\.\.?)\s*$/.test(gap), white = !black && /\d\.\s*$/.test(gap)
        // "e4" alone is usually a square, not a move.
        const square = /^[a-h][1-8][+#]?$/.test(m[0]) && !black && !white && !tight && (!onlyMoves || /\b(on|to|at|the|from|of|square|pawn)\s*$/i.test(gap))
        const next = () => (end ? legal(end, m[0]) : null), now = () => legal(g.fen, m[0]), reply = () => (back ? legal(back, m[0]) : null)
        const last = () => { const l = game[game.length - 1]; return l && plain(l.san) === plain(m[0]) ? legal(l.from, m[0]) : null }
        const order = tight ? [next, now, last, reply] : loose ? [now, next, last, reply] : [now, last, reply, next]
        // "Bb5+" may be legal now without being check, and only be meant further down a line.
        const check = /[+#]$/.test(m[0])
        let hit: MoveRef | null = null, spare: MoveRef | null = null
        if (!square) for (const f of [...order, () => inRefs(m[0]), () => inGame(m[0])]) {
          const r = f()
          if (!r || (black && r.color === 'white') || (white && r.color === 'black')) continue
          if (!check || isCheck(play(r.fen, r.uci)?.fen ?? '')) { hit = r; break }
          spare ??= r
        }
        hit ??= spare
        out.push({ text: m[0], bold, move: hit ?? undefined })
        if (hit) { end = play(hit.fen, hit.uci)?.fen ?? null; gap = '' } else gap += m[0]
      }
      const rest = part.slice(from); gap += rest
      if (rest) out.push({ text: rest, bold })
    })
    return out
  })
}

function played(g: Ground) {
  const out: { from: string; san: string }[] = []; let fen = g.start
  for (const u of g.moves) { const s = play(fen, u); if (!s) break; out.push({ from: fen, san: s.san }); fen = s.fen }
  return out
}

/** Whose move it was, spelled the way players write it: "12. Nf3" or "12… Nc6". */
export function lastMove(g: Ground): string {
  const l = played(g).pop(); if (!l) return ''
  return `${l.from.split(' ')[5] ?? 1}${turn(l.from) === 'white' ? '.' : '…'} ${l.san}`
}
/** What was played between two moments of the same game, or null if one does not lead to the other. */
export function between(a: Ground, b: Ground): { fen: string; sans: string[] } | null {
  if (a.start !== b.start || a.moves.length >= b.moves.length || a.moves.some((m, i) => m !== b.moves[i])) return null
  return { fen: a.fen, sans: played(b).slice(a.moves.length).map((x) => x.san) }
}
