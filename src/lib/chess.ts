import { Chess } from 'chessops/chess'
import { chessgroundDests } from 'chessops/compat'
import { makeFen, parseFen, INITIAL_FEN } from 'chessops/fen'
import { makePgn, parsePgn, startingPosition, defaultGame, ChildNode, type PgnNodeData } from 'chessops/pgn'
import { makeSanAndPlay, parseSan } from 'chessops/san'
import { makeUci, parseUci, parseSquare } from 'chessops/util'
import type { Color, Line } from './api'

export const START = INITIAL_FEN
export const EMPTY_DESTS = new Map()
export function pos(fen: string): Chess { return Chess.fromSetup(parseFen(fen).unwrap()).unwrap() }
export function tryPos(fen: string): Chess | null {
  const s = parseFen(fen.trim()); if (s.isErr) return null
  const p = Chess.fromSetup(s.value); return p.isErr ? null : p.value
}
export const fenOf = (p: Chess) => makeFen(p.toSetup())
export const turn = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'black' : 'white')
export const other = (c: Color): Color => (c === 'white' ? 'black' : 'white')
export const dests = (fen: string) => { const p = tryPos(fen); return p ? chessgroundDests(p) : new Map() }
export const isCheck = (fen: string) => tryPos(fen)?.isCheck() ?? false

/** Normalises king-takes-rook castling to the e1g1 form the engine uses. */
export function norm(fen: string, uci: string): string {
  const m: Record<string, string> = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' }
  if (!m[uci]) return uci
  const p = pos(fen).board.get(parseSquare(uci.slice(0, 2))!)
  return p?.role === 'king' ? m[uci] : uci
}
export interface Step { uci: string; san: string; fen: string }
export function play(fen: string, uci: string): Step | null {
  const p = tryPos(fen); const mv = parseUci(uci)
  if (!p || !mv || !p.isLegal(mv)) return null
  const san = makeSanAndPlay(p, mv)
  return { uci: norm(fen, uci), san, fen: fenOf(p) }
}
export function steps(start: string, ucis: string[]): Step[] {
  const out: Step[] = []; let fen = start
  for (const u of ucis) { const s = play(fen, u); if (!s) break; out.push(s); fen = s.fen }
  return out
}
export function fromSans(start: string, sans: string[]): Step[] {
  const p = pos(start); const out: Step[] = []
  for (const t of sans) { const m = parseSan(p, t); if (!m) break; const uci = norm(fenOf(p), makeUci(m)); const san = makeSanAndPlay(p, m); out.push({ uci, san, fen: fenOf(p) }) }
  return out
}
export const isPromotion = (fen: string, from: string, to: string) => {
  const p = tryPos(fen)?.board.get(parseSquare(from)!)
  return p?.role === 'pawn' && (to[1] === '8' || to[1] === '1')
}

export interface End { result: '1-0' | '0-1' | '1/2-1/2'; reason: string }
export function ending(start: string, moves: Step[]): End | null {
  const fen = moves.length ? moves[moves.length - 1].fen : start
  const p = pos(fen); const o = p.outcome()
  if (p.isCheckmate()) return { result: p.turn === 'white' ? '0-1' : '1-0', reason: 'Checkmate' }
  if (p.isStalemate()) return { result: '1/2-1/2', reason: 'Stalemate' }
  if (o) return { result: '1/2-1/2', reason: 'Not enough pieces to mate' }
  if (p.halfmoves >= 100) return { result: '1/2-1/2', reason: 'Fifty-move rule' }
  const key = (f: string) => f.split(' ').slice(0, 4).join(' ')
  const k = key(fen)
  if ([start, ...moves.map((m) => m.fen)].filter((f) => key(f) === k).length >= 3) return { result: '1/2-1/2', reason: 'Threefold repetition' }
  return null
}

export const winPct = (l: Line | null | undefined) => {
  if (!l) return 50
  if (l.mate != null) return l.mate > 0 ? 100 : 0
  return 100 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, l.cp ?? 0))))
}
export const evalText = (l: Line | null | undefined, signed = true) => {
  if (!l) return ''
  if (l.mate != null) return l.mate === 0 ? '#' : `${signed && l.mate < 0 ? '-' : ''}M${Math.abs(l.mate)}`
  const v = (l.cp ?? 0) / 100
  return signed ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}` : Math.abs(v).toFixed(1)
}
export function sanLine(fen: string, pv: string[], max = 10): Step[] { return steps(fen, pv.slice(0, max)) }

/** "12. Nf3 Nc6 13. d4" with correct numbering from any position. */
export function numbered(fen: string, sans: string[]): string {
  let n = Number(fen.split(' ')[5] ?? 1); let w = turn(fen) === 'white'; let out = ''
  sans.forEach((s, i) => { if (w) out += `${n}. `; else if (i === 0) out += `${n}… `; out += s + ' '; if (!w) n++; w = !w })
  return out.trim()
}

export function toPgn(h: Record<string, string>, start: string, moves: Step[]): string {
  const g = defaultGame<PgnNodeData>(() => new Map(Object.entries(h)))
  if (start !== START) { g.headers.set('SetUp', '1'); g.headers.set('FEN', start) }
  let node: any = g.moves
  for (const m of moves) { const c = new ChildNode<PgnNodeData>({ san: m.san }); node.children.push(c); node = c }
  return makePgn(g)
}
export function fromPgn(text: string): { start: string; moves: Step[]; headers: Map<string, string> } | null {
  const g = parsePgn(text)[0]; if (!g) return null
  const sp = startingPosition(g.headers); if (sp.isErr) return null
  const start = fenOf(sp.value as Chess)
  const moves = fromSans(start, [...g.moves.mainline()].map((n) => n.san))
  return moves.length ? { start, moves, headers: g.headers } : null
}

const VAL: Record<string, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 }
/** Captured pieces per side and the material lead, relative to a normal start. */
export function captured(fen: string, start = START) {
  const count = (f: string) => { const c: Record<string, number> = {}; for (const [, p] of pos(f).board) { const k = p.color[0] + p.role; c[k] = (c[k] ?? 0) + 1 } return c }
  const a = count(start), b = count(fen)
  const roles = ['queen', 'rook', 'bishop', 'knight', 'pawn']
  const gone = (c: string) => roles.flatMap((r) => Array(Math.max(0, (a[c + r] ?? 0) - (b[c + r] ?? 0))).fill(r) as string[])
  const mat = (c: string) => roles.reduce((s, r) => s + (b[c + r] ?? 0) * VAL[r], 0)
  return { white: gone('b'), black: gone('w'), lead: mat('w') - mat('b') }
}
