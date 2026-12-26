import { create } from 'zustand'
import { call, type Color, type MoveClass, type Stats } from './api'
import { setSound } from './sound'
import type { SetupState } from '../pages/Setup'

export type Assist = 'coach' | 'hints' | 'none'
export interface BotInfo { id: string; name: string; elo: number; style: string; piece: string; hue: number; tagline: string; about: string; tip: string; book: string[] }
export interface GameConfig {
  bot: BotInfo; color: Color; base: number; inc: number; assist: Assist; startFen?: string; moves?: string[]
  goal?: 'win' | 'draw'; practice?: boolean; coach?: boolean; master?: string; back?: Route; endgame?: string; resume?: number; level?: number; clocks?: { white: number; black: number }
}
export type PuzzleMode =
  | { kind: 'train'; theme: string; offset: number; opening?: string; side?: 'white' | 'black' }
  | { kind: 'path'; world: number; level: number } | { kind: 'list'; ids: string[]; title: string }
  | { kind: 'weak' } | { kind: 'review' } | { kind: 'mistakes' }
  | { kind: 'rush'; seconds: number } // 0 = survival
export type Route =
  | { page: 'home' } | { page: 'play'; bot?: string } | { page: 'game'; config: GameConfig; key: number } | { page: 'review'; id: number }
  | { page: 'puzzles' } | { page: 'solve'; mode: PuzzleMode; key: number } | { page: 'openings'; id?: string } | { page: 'endgames' }
  | { page: 'analysis'; fen?: string; moves?: string[]; orientation?: Color; tab?: 'explorer'; key: number } | { page: 'path' } | { page: 'popenings' } | { page: 'history' } | { page: 'masters' } | { page: 'tutor' } | { page: 'games' } | { page: 'progress' } | { page: 'settings' }

export interface AutoPlay { pause: number; stops: MoveClass[]; both: boolean }
export interface Settings { theme: 'system' | 'light' | 'dark'; board: string; pieces: string; sound: boolean; coords: boolean; guard: boolean; animation: boolean; dailyPuzzles: number; llmModel: string; llmUrl: string; onboarded: boolean; keyboard: boolean; auto: AutoPlay }
export const DEFAULTS: Settings = { theme: 'system', board: 'petrol', pieces: 'cburnett', sound: true, coords: true, guard: true, animation: true, dailyPuzzles: 15, llmModel: '', llmUrl: '', onboarded: false, keyboard: true, auto: { pause: 1.5, stops: ['blunder', 'mistake', 'miss', 'brilliant', 'great'], both: false } }

interface State {
  route: Route; settings: Settings; ready: boolean; stats: Stats | null; error: string | null; setup: SetupState | null
  batch: { done: number; total: number } | null; startBatch: () => Promise<void>; stopBatch: () => void
  go: (r: Route) => void; set: (p: Partial<Settings>) => void; init: () => Promise<void>; refresh: () => Promise<void>; toast: (e: string | null) => void
}
export const useStore = create<State>((set, get) => ({
  route: { page: 'home' }, settings: DEFAULTS, ready: false, stats: null, error: null, setup: null, batch: null,
  go: (route) => set({ route }),
  set: (p) => {
    const settings = { ...get().settings, ...p }
    set({ settings }); setSound(settings.sound)
    call('kv_set', { key: 'settings', value: settings }).catch((e) => get().toast(String(e)))
  },
  init: async () => {
    try {
      const setup = await call<SetupState>('setup')
      if (!setup.ready) return set({ setup, ready: true })
      set({ setup: null, error: null })
      const s = await call<Partial<Settings> | null>('kv_get', { key: 'settings' })
      const settings = { ...DEFAULTS, ...(s ?? {}) }
      setSound(settings.sound); set({ settings })
      await get().refresh()
    } catch (e) { set({ error: String(e) }) }
    set({ ready: true })
  },
  refresh: async () => { set({ stats: await call<Stats>('stats', { tz: -new Date().getTimezoneOffset() * 60 }) }) },
  toast: (error) => set({ error }),
  // Reviews imported games one by one while you use the rest of the app.
  startBatch: async () => {
    if (get().batch) return
    set({ batch: { done: 0, total: 0 } })
    try {
      const ids = await call<number[]>('pending_reviews')
      for (let i = 0; i < ids.length && get().batch; i++) {
        set({ batch: { done: i, total: ids.length } })
        try { await call('review_game', { id: ids[i] }) } catch (e) { if (String(e) !== 'Game not found') throw e } // deleted meanwhile
        if (i % 5 === 4) await get().refresh()
      }
    } catch (e) { set({ error: String(e) }) }
    set({ batch: null }); await get().refresh()
  },
  stopBatch: () => set({ batch: null }),
}))
export const go = (r: Route) => useStore.getState().go(r)
export const fail = (e: unknown) => useStore.getState().toast(typeof e === 'string' ? e : e instanceof Error ? e.message : JSON.stringify(e))
export const refresh = () => useStore.getState().refresh().catch(fail)
