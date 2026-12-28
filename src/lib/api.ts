import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

const native = '__TAURI_INTERNALS__' in window
const BRIDGE = 'http://localhost:1421'

/** Calls the Rust core: through Tauri in the app, through the dev bridge in a browser. */
export async function call<T = any>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (native) return invoke<T>('call', { cmd, args })
  const r = await fetch(`${BRIDGE}/call`, { method: 'POST', body: JSON.stringify({ cmd, args }) })
  const j = await r.json()
  if ('err' in j) throw j.err
  return j.ok
}

type Handler = (payload: any) => void
const handlers = new Map<string, Set<Handler>>()
let started = false
function start() {
  if (started) return
  started = true
  if (native) {
    for (const ev of ['analysis', 'review', 'llm', 'import']) listen(ev, (e) => handlers.get(ev)?.forEach((h) => h(e.payload)))
  } else if (import.meta.env.DEV) {
    let since = -1
    const poll = async () => {
      try {
        const rows: [number, string, unknown][] = await (await fetch(`${BRIDGE}/events?since=${Math.max(since, 0)}`)).json()
        const fresh = since < 0 ? [] : rows
        since = rows.length ? rows[rows.length - 1][0] : Math.max(since, 0)
        fresh.forEach(([, n, p]) => handlers.get(n)?.forEach((h) => h(p)))
      } catch { /* bridge not running */ }
      setTimeout(poll, 60)
    }
    poll()
  }
}
export function on(event: 'analysis' | 'review' | 'llm' | 'import', h: Handler) {
  start()
  if (!handlers.has(event)) handlers.set(event, new Set())
  handlers.get(event)!.add(h)
  return () => void handlers.get(event)!.delete(h)
}

export interface Line { depth: number; cp: number | null; mate: number | null; pv: string[] }
export interface Demo { label: string; fen: string; moves: string[]; at: number; marks: [string, string][] }
export interface Point { kind: string; text: string; squares: string[]; demo?: Demo }
export interface Why { san: string; uci: string; headline: string; points: Point[]; line: string[]; motif: string | null }
export interface CoachPosition { best: Why | null; nudge: string; threats: Point[]; overview: Point[]; verdict: string; alternatives: Why[]; lines: Line[] }
export type MoveClass = 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'forced' | 'inaccuracy' | 'mistake' | 'miss' | 'blunder'
export interface Feedback { class: MoveClass; loss: number; why: Why; eval: Line; best: string; bestSan: string }
export interface Ply { san: string; uci: string; fen: string; class: MoveClass; loss: number; accuracy: number; phase: string; eval: Line; best: string; bestSan: string; sharp: boolean; why: Why }
export interface Review { plies: Ply[]; start: Line; white: number; black: number }
export interface GameRow {
  id: number; ts: number; white: string; black: string; color: Color; bot: string | null; botElo: number | null; style: string | null
  result: string; termination: string | null; startFen: string; moves: string; tc: string | null; rated: boolean; opening: string | null; eco: string | null
  accuracy: number | null; oppAccuracy: number | null; reviewed: boolean; source: 'lichess' | 'chesscom' | null; myElo: number | null; oppElo: number | null; url: string | null; review: Review | null
}
export type Color = 'white' | 'black'
export interface Puzzle { id: string; fen: string; moves: string[]; rating: number; themes: string[]; opening: string | null }
export interface Stats {
  today: number; streak: number; days: { day: number; puzzles: number; solved: number; games: number }[]
  history: { ts: number; kind: string; value: number }[]; themes: { theme: string; n: number; solved: number; edge: number }[]
  errors: { motif: string | null; n: number }[]; phases: { phase: string; n: number }[]; results: { color: string; result: string; n: number }[]
  openings: { name: string; n: number; wins: number; accuracy: number | null }[]; accuracy: { ts: number; value: number }[]
  bots: { bot: string; w: number; d: number; l: number }[]; scores: { mode: string; best: number; n: number }[]
  online: { n: number; reviewed: number }; due: { kind: string; due: number; total: number }[]; puzzle: { r: number; rd: number; n: number }; play: { r: number; rd: number; n: number }
}
export interface LlmStatus { online: boolean; installed: boolean; model: string; suggested: string; url: string; models: string[]; modelFromEnv: boolean; urlFromEnv: boolean }

export interface ExploreRow { uci: string; san: string; w: number; d: number; l: number; name: string | null }
export interface Explore { moves: ExploreRow[]; total: number; band: number; info: { masters: number; players: number; bands: string[] } }
export interface TutorRow { key: string; mine: number; peer: number; sd: number; n: number; like: number | null }
export interface TutorOpening { white: boolean; name: string; n: number; acc: number; score: number; peerAcc: number | null; peerSd: number | null; peerScore: number | null }
export interface TutorReport { games: number; online: boolean; level: number; guess: number; converted: boolean; peers: number; metrics: TutorRow[]; openings: TutorOpening[] }
