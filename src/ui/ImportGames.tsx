import { useEffect, useState } from 'react'
import { call, on } from '../lib/api'
import { fail, refresh, useStore } from '../lib/store'
import { Modal, Seg, Spinner, Toggle } from './bits'

type Site = 'lichess' | 'chesscom'
export function ImportGames({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [site, setSite] = useState<Site>('lichess')
  const [names, setNames] = useState<Record<Site, string>>({ lichess: '', chesscom: '' })
  const [max, setMax] = useState(50)
  const [bullet, setBullet] = useState(false)
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState(0)
  const [err, setErr] = useState('')
  const [res, setRes] = useState<{ found: number; added: number } | null>(null)
  const start = useStore((s) => s.startBatch)
  useEffect(() => { call('kv_get', { key: 'accounts' }).then((a) => { if (a) { setNames((n) => ({ ...n, ...a })); if (!a.lichess && a.chesscom) setSite('chesscom') } }).catch(fail) }, [])
  useEffect(() => on('import', (e) => setFound(e.found)), [])
  const label = site === 'lichess' ? 'Lichess' : 'Chess.com'
  const run = async () => {
    setBusy(true); setErr(''); setRes(null); setFound(0)
    try { const r = await call<{ found: number; added: number }>('import_games', { site, user: names[site], max, bullet }); setRes(r); onDone(); await refresh(); if (r.added) start() } catch (e) { setErr(String(e)) }
    setBusy(false)
  }
  return (
    <Modal onClose={busy ? undefined : onClose}>
      <h2>Import your games</h2>
      {res ? <>
        <p>{res.added ? `${res.added} new game${res.added > 1 ? 's' : ''} added from ${label}. They are being reviewed in the background, and your mistakes turn into puzzles as each one finishes.` : res.found ? 'You already have all of these games.' : 'No standard games found for this player.'}</p>
        <div className="row end"><button className="btn primary" onClick={onClose}>Done</button></div>
      </> : <form className="stack" onSubmit={(e) => { e.preventDefault(); if (names[site].trim() && !busy) run() }}>
        <Seg label="Site" value={site} onChange={setSite} options={[['lichess', 'Lichess'], ['chesscom', 'Chess.com']]} />
        <label className="field"><span>Your {label} username</span><input autoFocus value={names[site]} onChange={(e) => setNames({ ...names, [site]: e.target.value })} spellCheck={false} autoCapitalize="off" autoCorrect="off" /></label>
        <div className="field"><span>How many of your latest games</span><Seg label="Number of games" value={max} onChange={setMax} options={[[20, '20'], [50, '50'], [100, '100'], [200, '200']]} /></div>
        <div className="srow"><div><b>Include bullet</b><span className="dim">Fast games teach less, so they are left out by default.</span></div><Toggle label="Include bullet" on={bullet} onChange={setBullet} /></div>
        <p className="dim">Only your username is sent to {label}. The games are stored and analysed on your computer.</p>
        {err && <p className="note bad">{err}</p>}
        <div className="row end"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !names[site].trim()}>{busy ? <><Spinner /> {found ? `${found} games` : 'Fetching'}</> : 'Import'}</button></div>
      </form>}
    </Modal>
  )
}
