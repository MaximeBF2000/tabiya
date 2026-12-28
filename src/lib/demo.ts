import { create } from 'zustand'
import type { Demo } from './api'
import { steps, type Step } from './chess'
import { moveSound } from './sound'

/** Acts out a short line on the board. Whichever board is on screen shows it, then returns to normal. */
interface S { demo: Demo | null; line: Step[]; step: number; play: (d: Demo) => void; stop: () => void }
let timer = 0
export const useDemo = create<S>((set, get) => ({
  demo: null, line: [], step: 0,
  play: (demo) => {
    clearTimeout(timer)
    const line = steps(demo.fen, demo.moves)
    set({ demo, line, step: 0 })
    const next = () => {
      const { step, line } = get()
      if (step >= line.length) { timer = window.setTimeout(() => get().stop(), 2600); return }
      moveSound(line[step].san); set({ step: step + 1 })
      timer = window.setTimeout(next, step + 1 === demo.at && demo.marks.length ? 1700 : 950)
    }
    timer = window.setTimeout(next, 650)
  },
  stop: () => { clearTimeout(timer); if (get().demo) set({ demo: null, line: [], step: 0 }) },
}))

/** One move shown on the board while the pointer rests on its name in the chat. */
export interface Peek { fen: string; uci: string }
interface P { peek: Peek | null; show: (p: Peek) => void; hide: (p?: Peek) => void }
export const usePeek = create<P>((set, get) => ({
  peek: null,
  show: (peek) => set({ peek }),
  hide: (p) => { const now = get().peek; if (now && (!p || (now.fen === p.fen && now.uci === p.uci))) set({ peek: null }) },
}))
