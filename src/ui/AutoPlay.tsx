import { useEffect, useRef, useState } from 'react'
import { GearSix, Pause, Play } from '@phosphor-icons/react'
import type { MoveClass, Ply } from '../lib/api'
import { CLASSES } from '../lib/content'
import { useDemo } from '../lib/demo'
import { useStore } from '../lib/store'
import { ClassBadge, Modal, Seg, Toggle } from './bits'

const CHOICES: MoveClass[] = ['blunder', 'mistake', 'miss', 'inaccuracy', 'great', 'brilliant']
/** Steps through a reviewed game by itself and waits at the moments worth a look. */
export function AutoPlay({ plies, ply, mine, onPly, disabled }: { plies: Ply[]; ply: number; mine: (i: number) => boolean; onPly: (n: number) => void; disabled?: boolean }) {
  const auto = useStore((s) => s.settings.auto), set = useStore((s) => s.set)
  const [on, setOn] = useState(false)
  const [held, setHeld] = useState(false)
  const [opts, setOpts] = useState(false)
  const demo = useDemo((s) => s.demo)
  const at = useRef(-1) // the ply autoplay itself last moved to
  const step = useRef(onPly); step.current = onPly
  useEffect(() => { if (disabled) setOn(false) }, [disabled])
  useEffect(() => {
    if (!on || held || demo) return
    if (ply >= plies.length) { setOn(false); return }
    const t = setTimeout(() => {
      const n = ply + 1, p = plies[n - 1]
      at.current = n; step.current(n)
      if (auto.stops.includes(p.class) && (auto.both || mine(n - 1))) setHeld(true)
    }, auto.pause * 1000)
    return () => clearTimeout(t)
  }, [on, held, ply, demo, auto.pause]) // eslint-disable-line
  // Moving by hand takes over from autoplay.
  useEffect(() => { if (on && ply !== at.current) { setOn(false); setHeld(false) } }, [ply]) // eslint-disable-line
  const toggle = () => {
    if (disabled) return
    if (on && held) { setHeld(false); return }
    if (on) { setOn(false); return }
    setHeld(false)
    if (ply >= plies.length) { at.current = 0; step.current(0) } else at.current = ply
    setOn(true)
  }
  const tog = useRef(toggle); tog.current = toggle
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key !== ' ' || (e.target as HTMLElement).closest('input,textarea,select,button')) return; e.preventDefault(); tog.current() }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [])
  return (<>
    <button className={`btn sm auto ${on ? 'on' : ''} ${on && held ? 'held' : ''}`} disabled={disabled} title="Play the game through (Space)" onClick={toggle}>{on && !held ? <Pause weight="fill" /> : <Play weight="fill" />}{on ? (held ? 'Continue' : 'Pause') : 'Autoplay'}</button>
    <button className="icon" title="Autoplay options" onClick={() => setOpts(true)}><GearSix weight="bold" /></button>
    {opts && <Modal onClose={() => setOpts(false)}><h2>Autoplay</h2>
      <div className="field"><span>Speed</span><Seg label="Speed" value={auto.pause} onChange={(pause) => set({ auto: { ...auto, pause } })} options={[[0.7, 'Fast'], [1.5, 'Normal'], [3, 'Slow']]} /></div>
      <div className="field"><span>Stop at</span><div className="stops">{CHOICES.map((c) => <label key={c}><input type="checkbox" checked={auto.stops.includes(c)} onChange={(e) => set({ auto: { ...auto, stops: e.target.checked ? [...auto.stops, c] : auto.stops.filter((x: MoveClass) => x !== c) } })} /><ClassBadge cls={c} size={18} />{CLASSES[c].label}</label>)}</div></div>
      <div className="srow"><div><b>Stop at your opponent’s moves too</b></div><Toggle label="Stop at opponent moves" on={auto.both} onChange={(both) => set({ auto: { ...auto, both } })} /></div>
      <div className="row end"><button className="btn primary" onClick={() => setOpts(false)}>Done</button></div></Modal>}
  </>)
}
