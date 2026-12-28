import { useEffect, useMemo, useState } from 'react'
import { Books, ChatCircleDots, GraduationCap, ListNumbers, Robot, UploadSimple } from '@phosphor-icons/react'
import { call, type CoachPosition, type Color, type Point } from '../lib/api'
import { evalText, fromPgn, numbered, other, play, sanLine, START, steps, toPgn, tryPos, turn, type Step } from '../lib/chess'
import { fail } from '../lib/store'
import { moveSound } from '../lib/sound'
import { useAnalysis } from '../lib/useAnalysis'
import { Board, type Arrow } from '../ui/Board'
import { CopyButton, EvalBar, Modal, MoveList, NavBar, Points, Spinner, WhyCard } from '../ui/bits'
import { CoachChat } from '../ui/Coach'
import { Explorer } from '../ui/Explorer'
import { Practice } from '../ui/Practice'

export function Analysis({ fen: f0 = START, moves: m0 = [], orientation = 'white' as Color, tab: t0 = 'coach' }: { fen?: string; moves?: string[]; orientation?: Color; tab?: 'coach' | 'explorer' }) {
  const [start, setStart] = useState(f0)
  const [moves, setMoves] = useState<Step[]>(() => steps(f0, m0))
  const [ply, setPly] = useState(moves.length)
  const [ori, setOri] = useState<Color>(orientation)
  const [tab, setTab] = useState<'coach' | 'explorer' | 'moves' | 'ask'>(t0)
  const [peek, setPeek] = useState<string | null>(null)
  const [prac, setPrac] = useState(false)
  const [coach, setCoach] = useState<{ fen: string; c: CoachPosition } | null>(null)
  const [hover, setHover] = useState<Point | null>(null)
  const [imp, setImp] = useState(false)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [name, setName] = useState<{ eco: string; name: string } | null>(null)
  const fen = ply ? moves[ply - 1].fen : start
  const a = useAnalysis(fen, 3, 24)
  const line = useMemo(() => moves.slice(0, ply).map((m) => m.uci), [moves, ply])
  useEffect(() => { let on = true; const t = setTimeout(() => { call('opening_name', { startFen: start, moves: line }).then((n) => on && setName(n)).catch(() => {}) }, 120); return () => { on = false; clearTimeout(t) } }, [fen]) // eslint-disable-line
  const depth = a.lines[0]?.depth ?? 0
  const stage = a.done ? 'done' : depth >= 20 ? 20 : depth >= 14 ? 14 : 0
  useEffect(() => {
    if (!stage) return
    let on = true
    call('coach_position', { fen, lines: a.lines }).then((c) => on && setCoach({ fen, c })).catch(fail)
    return () => { on = false }
  }, [fen, stage, a.lines[0]?.pv[0]]) // eslint-disable-line
  const onMove = (u: string) => { const s = play(fen, u); if (!s) return; moveSound(s.san); if (moves[ply]?.uci !== s.uci) setMoves([...moves.slice(0, ply), s]); setPly(ply + 1) }
  const load = () => {
    const t = text.trim(); setErr('')
    if (tryPos(t)) { setStart(t); setMoves([]); setPly(0); setOri(turn(t)); setImp(false); setText(''); return }
    const g = fromPgn(t); if (g) { setStart(g.start); setMoves(g.moves); setPly(0); setImp(false); setText(''); return }
    setErr('That is not a readable FEN or PGN. Check that the whole text was copied.')
  }
  const c = coach?.fen === fen ? coach.c : null
  const arrows: Arrow[] = peek ? [{ from: peek.slice(0, 2), to: peek.slice(2, 4) }] : hover ? (hover.squares.length === 2 ? [{ from: hover.squares[0], to: hover.squares[1], brush: 'threat' }] : hover.squares.map((s) => ({ from: s, brush: 'hint' as const }))) : a.lines.slice(0, 3).filter((l) => l.pv[0]).map((l, i) => ({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), brush: i ? 'alt' as const : 'best' as const }))
  return (
    <div className="page table">
      <div className="stage solo"><div className="boardrow"><EvalBar line={a.lines[0] ?? c?.lines[0]} orientation={ori} /><Board fen={fen} orientation={ori} lastMove={ply ? moves[ply - 1].uci : null} movable="both" onMove={onMove} arrows={arrows} /></div></div>
      <aside className="panel">
        <div className="ptop"><div className="ttl"><b>{name?.name ?? 'Analysis board'}</b><span className="dim">{name?.eco ? `${name.eco} · ` : ''}{turn(fen) === 'white' ? 'White' : 'Black'} to move</span></div><button className="btn sm" onClick={() => setImp(true)}><UploadSimple />Import</button></div>
        <div className="engine">
          <div className="eng-h"><span>Stockfish 19</span><span className="dim">{a.lines[0] ? `depth ${a.lines[0].depth}` : ''}{!a.done && <Spinner />}</span></div>
          {[0, 1, 2].map((i) => { const l = a.lines[i]; return <button key={i} className="eline" disabled={!l?.pv.length} onClick={() => l && onMove(l.pv[0])}><b className={(l?.mate ?? l?.cp ?? 0) >= 0 ? 'w' : 'b'}>{l ? evalText(l) : ''}</b><span>{l ? numbered(fen, sanLine(fen, l.pv, 9).map((s) => s.san)) : ''}</span></button> })}
        </div>
        <div className="tabs"><button className={tab === 'coach' ? 'on' : ''} onClick={() => setTab('coach')}><GraduationCap />Coach</button><button className={tab === 'explorer' ? 'on' : ''} onClick={() => setTab('explorer')}><Books />Explorer</button><button className={tab === 'moves' ? 'on' : ''} onClick={() => setTab('moves')}><ListNumbers />Moves</button><button className={tab === 'ask' ? 'on' : ''} onClick={() => setTab('ask')}><ChatCircleDots />Ask</button></div>
        <div className="pbody">
          {tab === 'explorer' && <Explorer fen={fen} onMove={onMove} onHover={setPeek} />}
          {tab === 'moves' && <MoveList start={start} moves={moves} ply={ply} onPly={setPly} />}
          {tab === 'ask' && <CoachChat fen={fen} start={start} moves={line} lines={a.lines} played={ply ? { fen: ply > 1 ? moves[ply - 2].fen : start, uci: moves[ply - 1].uci } : null} suggestions={['What is the plan for both sides?', 'Explain the best move', 'What are the threats?']} />}
          {tab === 'coach' && <div className="scroll pad stack">
            {!c ? <p className="dim"><Spinner /> Reading the position</p> : <>
              {c.best && <WhyCard why={c.best} showLine={false} onHover={setHover} />}
              {c.threats.length > 0 && <div className="block"><h3>Threats</h3><Points points={c.threats} onHover={setHover} /></div>}
              <div className="block"><h3>In this position</h3><Points points={c.overview} onHover={setHover} /></div>
            </>}
          </div>}
        </div>
        <NavBar ply={ply} total={moves.length} onPly={setPly} onFlip={() => setOri(other(ori))} />
        <div className="foot row"><button className="btn grow" onClick={() => setPrac(true)}><Robot />Play from here</button><CopyButton label="FEN" text={() => fen} /><CopyButton label="PGN" text={() => toPgn({ Event: 'Analysis' }, start, moves)} /></div>
      </aside>
      {prac && <Practice fen={fen} side={ori === turn(fen) ? ori : turn(fen)} back={{ page: 'analysis', fen: start, moves: moves.map((m) => m.uci), orientation: ori, key: Date.now() }} onClose={() => setPrac(false)} />}
      {imp && <Modal onClose={() => setImp(false)}><h2>Import a game or position</h2><p className="dim">Paste a PGN from any chess site, or a FEN.</p><textarea autoFocus rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="1. e4 e5 2. Nf3 …" />{err && <p className="note bad">{err}</p>}<div className="row end"><button className="btn" onClick={() => setImp(false)}>Cancel</button><button className="btn primary" disabled={!text.trim()} onClick={load}>Load</button></div></Modal>}
    </div>
  )
}
