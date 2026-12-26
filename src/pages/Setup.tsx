import { useEffect, useRef, useState } from 'react'
import { Check, Cpu, PuzzlePiece, UsersThree } from '@phosphor-icons/react'
import { call } from '../lib/api'
import { Spinner } from '../ui/bits'

export interface SetupState { ready: boolean; running: boolean; error: string | null; parts: { key: 'engine' | 'maia' | 'puzzles'; size: number; got: number; done: boolean; building: number }[] }
const TEXT = {
  engine: ['Stockfish', 'The engine that checks every move', Cpu], maia: ['Maia networks', 'How people play at each level, for the bots', UsersThree],
  puzzles: ['Puzzles', 'The best of the Lichess collection', PuzzlePiece],
} as const
const mb = (n: number) => `${Math.round(n / 1e6)} MB`

/** First start: shows the downloads and carries on by itself once they are in place. */
export function Setup({ first, onReady }: { first: SetupState; onReady: () => void }) {
  const [s, setS] = useState(first)
  const done = useRef(onReady); done.current = onReady
  const start = () => { setS((x) => ({ ...x, running: true, error: null })); call('setup_start').catch((e) => setS((x) => ({ ...x, running: false, error: String(e) }))) }
  useEffect(() => {
    let on = true
    start()
    const tick = async () => {
      if (!on) return
      try { const x = await call<SetupState>('setup'); if (!on) return; setS(x); if (!x.running && !x.error && !x.ready) call('setup_start').catch(() => {}); if (x.ready) { on = false; return done.current() } } catch { /* asks again */ }
      setTimeout(tick, 400)
    }
    setTimeout(tick, 200)
    return () => { on = false }
  }, [])
  const total = s.parts.reduce((a, p) => a + p.size, 0), got = s.parts.reduce((a, p) => a + Math.min(p.got, p.size), 0)
  return (
    <div className="onboard" data-tauri-drag-region>
      <div className="setup1">
        <h1>Getting Tabiya ready</h1>
        <p className="dim">This happens once and downloads about {mb(total)}. After that you can train offline.</p>
        <div className="setup1-l">{s.parts.map((p) => {
          const [name, text, Icon] = TEXT[p.key], building = !p.done && p.building > 0
          const f = p.done ? 1 : Math.min(1, (building ? p.building : p.got) / p.size)
          return (
            <div key={p.key} className="setup1-p">
              <Icon size={26} weight="duotone" />
              <div><b>{name}</b><span className="dim">{building ? 'Sorting puzzles by level and theme' : text}</span>
                <div className="setup1-b" role="progressbar" aria-label={name} aria-valuenow={Math.round(f * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${f * 100}%` }} /></div></div>
              <span className="setup1-n dim">{p.done ? <Check size={18} weight="bold" aria-label="Done" /> : building ? `${Math.floor(f * 100)}%` : `${Math.round(Math.min(p.got, p.size) / 1e6)} of ${mb(p.size)}`}</span>
            </div>)
        })}</div>
        {s.error ? <div className="note bad"><b>The download stopped</b>{s.error}<div className="row"><button className="btn primary" onClick={start}>Try again</button></div></div>
          : <p className="dim row"><Spinner />{got >= total ? 'Almost there' : 'You can close Tabiya at any time. It carries on where it stopped.'}</p>}
      </div>
    </div>
  )
}
