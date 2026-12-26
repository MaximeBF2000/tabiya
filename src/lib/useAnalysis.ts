import { useEffect, useState } from 'react'
import { call, on, type Line } from './api'

/** Live engine lines for a position. A new position cancels the previous search. */
export function useAnalysis(fen: string | null, multipv = 3, depth = 22) {
  const [state, set] = useState<{ fen: string | null; lines: Line[]; done: boolean }>({ fen: null, lines: [], done: false })
  useEffect(() => {
    if (!fen) return
    let live = true
    const key = `${fen}|${multipv}|${depth}|${Math.random()}`
    const off = on('analysis', (e) => { if (live && e.key === key) set({ fen, lines: e.lines, done: false }) })
    const t = setTimeout(() => {
      call('analyse', { fen, key, multipv, depth, movetime: 20000 }).then((r) => { if (live && !r.cancelled) set({ fen, lines: r.lines, done: true }) }).catch(() => {})
    }, 60)
    return () => { live = false; off(); clearTimeout(t); call('stop').catch(() => {}) }
  }, [fen, multipv, depth])
  return state.fen === fen ? state : { fen, lines: [], done: false }
}
