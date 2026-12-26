import { THEME_NAME } from './content'

/** Twelve worlds of eight levels. Each level is a short set on one theme; the last mixes everything. */
export interface World { name: string; text: string; from: number; to: number; hue: number; piece: string; themes: string[] }
export const WORLDS: World[] = [
  { name: 'Pawn Meadow', text: 'See what is hanging and finish the king.', from: 450, to: 700, hue: 145, piece: 'pawn', themes: ['mateIn1', 'hangingPiece', 'mateIn1', 'fork', 'hangingPiece', 'mateIn1', 'backRankMate'] },
  { name: 'Knight Woods', text: 'Forks are everywhere once you look for them.', from: 700, to: 900, hue: 105, piece: 'knight', themes: ['fork', 'mateIn1', 'pin', 'fork', 'backRankMate', 'hangingPiece', 'mateIn2'] },
  { name: 'Bishop Hills', text: 'Long diagonals, pins and skewers.', from: 900, to: 1100, hue: 72, piece: 'bishop', themes: ['pin', 'skewer', 'mateIn2', 'discoveredAttack', 'fork', 'opening', 'kingsideAttack'] },
  { name: 'Rook Harbour', text: 'Open files and weak back ranks.', from: 1100, to: 1250, hue: 205, piece: 'rook', themes: ['backRankMate', 'rookEndgame', 'skewer', 'mateIn2', 'trappedPiece', 'pin', 'exposedKing'] },
  { name: 'The Lone King', text: 'Endgames, where every move counts.', from: 1250, to: 1400, hue: 32, piece: 'king', themes: ['pawnEndgame', 'advancedPawn', 'rookEndgame', 'promotion', 'fork', 'bishopEndgame', 'mateIn2'] },
  { name: 'Hidden Valley', text: 'One piece steps aside and another strikes.', from: 1400, to: 1550, hue: 265, piece: 'bishop', themes: ['discoveredAttack', 'doubleCheck', 'capturingDefender', 'deflection', 'mateIn3', 'discoveredCheck', 'pin'] },
  { name: 'The Lure', text: 'Drag pieces to squares where they fall.', from: 1550, to: 1700, hue: 340, piece: 'knight', themes: ['deflection', 'attraction', 'trappedPiece', 'sacrifice', 'mateIn2', 'intermezzo', 'fork'] },
  { name: 'Storm Coast', text: 'Attack the king before it gets away.', from: 1700, to: 1850, hue: 220, piece: 'rook', themes: ['kingsideAttack', 'sacrifice', 'exposedKing', 'mateIn3', 'attackingF2F7', 'queensideAttack', 'attraction'] },
  { name: 'Quiet Lake', text: 'The best move is not always a check.', from: 1850, to: 2000, hue: 178, piece: 'queen', themes: ['quietMove', 'defensiveMove', 'zugzwang', 'clearance', 'knightEndgame', 'capturingDefender', 'mateIn3'] },
  { name: 'Iron Fortress', text: 'Hold the line, then break through.', from: 2000, to: 2200, hue: 15, piece: 'rook', themes: ['defensiveMove', 'interference', 'rookEndgame', 'intermezzo', 'sacrifice', 'queenEndgame', 'deflection'] },
  { name: 'The High Pass', text: 'Long, precise calculation.', from: 2200, to: 2400, hue: 285, piece: 'queen', themes: ['mateIn4', 'clearance', 'quietMove', 'xRayAttack', 'exposedKing', 'pawnEndgame', 'interference'] },
  { name: 'The Summit', text: 'Puzzles that trouble masters.', from: 2400, to: 2700, hue: 48, piece: 'king', themes: ['quietMove', 'sacrifice', 'defensiveMove', 'zugzwang', 'attraction', 'intermezzo', 'mateIn4'] },
]
export const LEVELS_PER = 8
export type PathStars = Record<string, number>
export const pathKey = (w: number, l: number) => `${w}-${l}`
export function level(w: number, l: number) {
  const x = WORLDS[w], boss = l === LEVELS_PER - 1
  const theme = boss ? 'all' : x.themes[l]
  return { theme, boss, name: boss ? 'Final test' : THEME_NAME[theme], count: boss ? 8 : 5, rating: Math.round(x.from + ((x.to - x.from) * l) / (LEVELS_PER - 1)) }
}
export const starsFor = (misses: number, count: number) => (misses === 0 ? 3 : misses === 1 ? 2 : misses <= Math.floor(count / 2) ? 1 : 0)
/** A level opens after the one before it, and strong players may enter at the world of their rating. */
export const isOpen = (s: PathStars, w: number, l: number, rating: number) =>
  s[pathKey(w, l)] > 0 || (l > 0 ? s[pathKey(w, l - 1)] > 0 : w === 0 || WORLDS[w].from <= rating || s[pathKey(w - 1, LEVELS_PER - 1)] > 0)
export function nextLevel(s: PathStars, rating: number): [number, number] {
  let entry = 0
  WORLDS.forEach((w, i) => { if (w.from <= rating) entry = i })
  // Carry on after the furthest finished level, but never below the world you qualify for unless you began there.
  const done = Object.keys(s).filter((k) => s[k] > 0).map((k) => k.split('-').map(Number)).sort((a, b) => b[0] - a[0] || b[1] - a[1])[0]
  if (!done) return [entry, 0]
  const n = done[0] * LEVELS_PER + done[1] + 1
  return n >= WORLDS.length * LEVELS_PER ? [WORLDS.length - 1, LEVELS_PER - 1] : [Math.floor(n / LEVELS_PER), n % LEVELS_PER]
}
