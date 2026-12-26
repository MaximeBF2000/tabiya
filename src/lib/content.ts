import botsJson from '../data/bots.json'
import openingsJson from '../data/openings.json'
import endgamesJson from '../data/endgames.json'
import mastersJson from '../data/masters.json'
import type { BotInfo } from './store'
import type { MoveClass } from './api'

export const BOTS = botsJson as BotInfo[]
/** Adapts to you during the game and talks you through it. */
export const COACH: BotInfo = { id: 'coach', name: 'Coach', elo: 1000, style: 'balanced', piece: 'king', hue: 24, tagline: 'Plays at your level and explains everything', about: 'The Coach gets stronger when you are winning and eases off when you struggle, so games stay close. After each move you hear what it had in mind, and you are stopped before a serious mistake.', tip: 'Read what the Coach says after each move and answer the question before you play.', book: [] }
export const ENGINE: BotInfo = { id: 'engine', name: 'Stockfish', elo: 3200, style: 'balanced', piece: 'queen', hue: 205, tagline: 'Full strength', about: '', tip: '', book: [] }
export const botById = (id: string | null | undefined) => (id === 'coach' ? COACH : id === 'engine' ? ENGINE : BOTS.find((b) => b.id === id))
export interface OpeningLine { name: string; moves: string; notes: Record<string, string> }
export interface Opening { id: string; name: string; side: 'white' | 'black'; level: string; eco: string; summary: string; plans: string[]; lines: OpeningLine[] }
export const OPENINGS = openingsJson as unknown as Opening[]
export interface Endgame { id: string; group: string; name: string; level: number; goal: 'win' | 'draw'; side: 'white' | 'black'; fen: string; idea: string; steps: string[] }
/** Decisive moments of famous games. `at` is how many plies were played before yours. */
export interface Master { id: string; title: string; hero: string; rival: string; place: string; year: number; side: 'white' | 'black'; at: number; text: string; moves: string }
export const MASTERS = mastersJson as Master[]
export const ENDGAMES = endgamesJson as Endgame[]

export const STYLES: Record<string, { name: string; text: string }> = {
  balanced: { name: 'Balanced', text: 'Plays the position with no strong preference.' },
  attacker: { name: 'Attacker', text: 'Goes for your king, avoids trades.' },
  gambiteer: { name: 'Gambiteer', text: 'Gives up material for speed and initiative.' },
  trickster: { name: 'Trickster', text: 'Sets traps, checks and threats everywhere.' },
  positional: { name: 'Positional', text: 'Good squares, sound structure, no risk.' },
  defender: { name: 'Defender', text: 'Safe king, solid pawns, waits for you.' },
  grinder: { name: 'Grinder', text: 'Trades pieces and squeezes endgames.' },
  greedy: { name: 'Greedy', text: 'Captures whatever it can.' },
}

export const CLASSES: Record<MoveClass, { label: string; glyph: string }> = {
  brilliant: { label: 'Brilliant', glyph: '!!' }, great: { label: 'Great', glyph: '!' }, best: { label: 'Best', glyph: '★' }, excellent: { label: 'Excellent', glyph: '✓' },
  good: { label: 'Good', glyph: '✓' }, book: { label: 'Book', glyph: 'B' }, forced: { label: 'Forced', glyph: '→' }, inaccuracy: { label: 'Inaccuracy', glyph: '?!' },
  mistake: { label: 'Mistake', glyph: '?' }, miss: { label: 'Miss', glyph: '×' }, blunder: { label: 'Blunder', glyph: '??' },
}

export const THEMES: { group: string; items: [string, string, string][] }[] = [
  { group: 'Tactics', items: [
    ['fork', 'Fork', 'One piece attacks two targets'], ['pin', 'Pin', 'A piece cannot move without losing more'], ['skewer', 'Skewer', 'The big piece moves, the one behind falls'],
    ['discoveredAttack', 'Discovered attack', 'Move one piece, unleash another'], ['discoveredCheck', 'Discovered check', 'A check that gives you a free move'], ['doubleCheck', 'Double check', 'The king has to move'],
    ['hangingPiece', 'Hanging piece', 'Take what nobody guards'], ['trappedPiece', 'Trapped piece', 'No squares left to run to'], ['capturingDefender', 'Remove the defender', 'Eliminate the guard, take the prize'],
    ['deflection', 'Deflection', 'Drag a defender off its job'], ['attraction', 'Attraction', 'Lure a piece to a bad square'], ['sacrifice', 'Sacrifice', 'Give material to get more'],
    ['intermezzo', 'In-between move', 'Interrupt with something stronger'], ['interference', 'Interference', 'Cut a line between two pieces'], ['clearance', 'Clearance', 'Vacate a square or line'], ['xRayAttack', 'X-ray', 'Attack through a piece'],
  ] },
  { group: 'Checkmates', items: [
    ['mateIn1', 'Mate in 1', 'See it instantly'], ['mateIn2', 'Mate in 2', 'One quiet or forcing step first'], ['mateIn3', 'Mate in 3', 'Calculate the whole net'], ['mateIn4', 'Mate in 4', 'Long forced sequences'],
    ['backRankMate', 'Back rank', 'The king trapped by its own pawns'], ['smotheredMate', 'Smothered mate', 'The knight finishes alone'], ['anastasiaMate', "Anastasia's mate", 'Knight and rook on the edge'], ['arabianMate', 'Arabian mate', 'Knight protects the rook in the corner'],
    ['hookMate', 'Hook mate', 'Rook, knight and pawn together'], ['operaMate', 'Opera mate', 'Rook on the back rank, bishop behind it'], ['bodenMate', "Boden's mate", 'Two bishops crossing'],
  ] },
  { group: 'Attack and defence', items: [
    ['kingsideAttack', 'Kingside attack', 'Break the castled king'], ['queensideAttack', 'Queenside attack', 'The king went long'], ['exposedKing', 'Exposed king', 'Punish missing cover'], ['attackingF2F7', 'Attack on f2 or f7', 'The weakest square at the start'],
    ['defensiveMove', 'Defensive move', 'Find the only way to hold'], ['quietMove', 'Quiet move', 'No check, no capture, just strong'], ['advancedPawn', 'Advanced pawn', 'A pawn close to promotion'], ['promotion', 'Promotion', 'Get the queen'], ['underPromotion', 'Underpromotion', 'When a queen is wrong'],
  ] },
  { group: 'Endgames', items: [
    ['pawnEndgame', 'Pawn endings', 'Every tempo counts'], ['rookEndgame', 'Rook endings', 'The most common ending'], ['bishopEndgame', 'Bishop endings', 'Colours and diagonals'], ['knightEndgame', 'Knight endings', 'Short-range precision'],
    ['queenEndgame', 'Queen endings', 'Checks and king safety'], ['queenRookEndgame', 'Queen and rook', 'Heavy pieces only'], ['zugzwang', 'Zugzwang', 'Having to move is the problem'],
  ] },
  { group: 'Phase', items: [['opening', 'Opening', 'Punish early mistakes'], ['middlegame', 'Middlegame', 'Full boards, full complexity'], ['endgame', 'Endgame', 'All endings mixed']] },
]
export const THEME_NAME: Record<string, string> = Object.fromEntries(THEMES.flatMap((g) => g.items.map(([k, n]) => [k, n])))

/** Maps what the coach noticed in your games to the puzzles that train it. */
export const MOTIF_THEME: Record<string, string> = {
  fork: 'fork', pin: 'pin', skewer: 'skewer', hangingPiece: 'hangingPiece', capture: 'hangingPiece', abandons: 'hangingPiece', loses: 'hangingPiece', escape: 'defensiveMove', defend: 'defensiveMove', defendMate: 'defensiveMove',
  allowsMate: 'exposedKing', mateIn: 'mateIn3', mate: 'mateIn1', backRankMate: 'backRankMate', smotheredMate: 'smotheredMate', discoveredAttack: 'discoveredAttack', discoveredCheck: 'discoveredCheck', doubleCheck: 'doubleCheck',
  trappedPiece: 'trappedPiece', chased: 'opening', earlyQueen: 'opening', losesCastling: 'exposedKing', weakensKing: 'kingsideAttack', capturingDefender: 'capturingDefender', sacrifice: 'sacrifice', wins: 'deflection', promotion: 'promotion', passedPawn: 'advancedPawn', mateThreat: 'kingsideAttack', threat: 'quietMove', opposition: 'pawnEndgame', kingActivity: 'pawnEndgame',
}
export const MOTIF_NAME: Record<string, string> = {
  fork: 'Forks', pin: 'Pins', skewer: 'Skewers', hangingPiece: 'Undefended pieces', capture: 'Winning captures', abandons: 'Leaving a piece unguarded', loses: 'Losing material by force', escape: 'Ignoring an attacked piece', defend: 'Missed defence', defendMate: 'Missed mate threats',
  allowsMate: 'Allowing checkmate', mateIn: 'Missed forced mates', mate: 'Missed mate in one', backRankMate: 'Back rank', smotheredMate: 'Smothered mate', discoveredAttack: 'Discovered attacks', discoveredCheck: 'Discovered checks', doubleCheck: 'Double checks', trappedPiece: 'Trapped pieces', capturingDefender: 'Removing the defender',
  sacrifice: 'Sacrifices', wins: 'Winning combinations', promotion: 'Promotion', passedPawn: 'Passed pawns', mateThreat: 'Mate threats', threat: 'Creating threats', castle: 'Castling in time', develop: 'Development', center: 'Central play', quiet: 'Quiet improving moves', trade: 'Good trades', check: 'Forcing checks', opposition: 'Opposition', kingActivity: 'King activity',
  activity: 'Piece activity', chased: 'Pieces that get chased', earlyQueen: 'Early queen moves', losesCastling: 'Losing the right to castle', weakensKing: 'Weakening the king', rimKnight: 'Knights on the edge', kingAttack: 'Attacking the king', openFile: 'Open files', pawnBreak: 'Pawn breaks', outpost: 'Outposts', attack: 'Building pressure', seventhRank: 'Seventh rank',
}
