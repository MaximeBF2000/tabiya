import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUUpLeft, Flag, Handshake, Lightbulb, Eye, ChatCircleDots, ListNumbers, GraduationCap, Warning, ArrowLeft } from '@phosphor-icons/react'
import { call, type CoachPosition, type Color, type Demo, type Feedback, type Line, type MoveClass, type Point } from '../lib/api'
import { ending, evalText,  other, play, START, steps, turn, winPct, type End, type Step } from '../lib/chess'
import { ENDGAMES, MASTERS } from '../lib/content'
import { fail, go, refresh, useStore, type GameConfig } from '../lib/store'
import { moveSound, sound } from '../lib/sound'
import { Board, type Arrow } from '../ui/Board'
import { Avatar, Captured, EvalBar, MeAvatar, PieceImg, Modal, MoveList, NavBar, Points, ClassBadge, ShowMe, Spinner, Toggle, WhyCard } from '../ui/bits'
import { CoachChat } from '../ui/Coach'
import { keys, mod } from '../lib/os'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const clock = (s: number) => { const t = Math.max(0, s); return t < 20 ? t.toFixed(1) : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` }

interface Talk { text: string; san?: string; mine?: boolean; cls?: MoveClass; points?: Point[]; demo?: Demo }
/** What the Coach has said so far, latest last. Questions keep their answer hidden until asked. */
function TalkLog({ items }: { items: Talk[] }) {
  const [open, setOpen] = useState<Record<number, boolean>>({})
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [items.length, open])
  const from = Math.max(0, items.length - 6)
  return (
    <div className="talk">{items.slice(from).map((t, k) => { const i = from + k; return (
      <div key={i} className={`say ${t.mine ? 'mine' : ''} ${i === items.length - 1 ? 'last' : ''}`}>
        {t.san && <b>{t.cls && <ClassBadge cls={t.cls} size={18} />}{t.mine ? 'You' : 'I'} played {t.san}</b>}
        <p>{t.text}</p>
        {t.demo && <ShowMe demo={t.demo} />}
        {t.points && (open[i] ? <Points points={t.points} /> : <button className="link" onClick={() => setOpen({ ...open, [i]: true })}>Tell me</button>)}
      </div>) })}<div ref={end} /></div>
  )
}

export function Game({ config }: { config: GameConfig }) {
  const { bot, color: me, assist, goal, practice } = config
  const master = MASTERS.find((m) => m.id === config.master)
  const history = useMemo(() => (master ? master.moves.split(' ').slice(master.at) : []), [master])
  // The coach's strength drifts with the position so the game stays close.
  const level = useRef(config.level ?? bot.elo)
  const [talk, setTalk] = useState<Talk[]>(() => (config.coach ? [{ text: practice ? 'Let us play this out. I will tell you what I am thinking after each move.' : me === 'white' ? 'You have White, so you start. Take some space in the centre and bring your pieces out.' : 'I have White this time. Answer my first move in the centre, then get your king safe.' }] : []))
  const say = useCallback((t: Talk) => setTalk((x) => [...x, t]), [])
  const mood = useRef(0)
  const guardOn = useStore((s) => s.settings.guard)
  const start = config.startFen ?? START
  const [moves, setMoves] = useState<Step[]>(() => steps(start, config.moves ?? []))
  const [ply, setPly] = useState(moves.length)
  const [flip, setFlip] = useState(false)
  const [end, setEnd] = useState<End | null>(null)
  const [closed, setClosed] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [guard, setGuard] = useState<Feedback | null>(null)
  const [feed, setFeed] = useState<Record<number, Feedback>>({})
  const [pos, setPos] = useState<{ fen: string; c: CoachPosition } | null>(null)
  const [hint, setHint] = useState(0)
  const [showBest, setShowBest] = useState(false)
  const [tab, setTab] = useState<'coach' | 'moves' | 'ask'>(assist === 'none' ? 'moves' : 'coach')
  const [hover, setHover] = useState<Point | null>(null)
  const [drawMsg, setDrawMsg] = useState('')
  const [rating, setRating] = useState<{ before: number; after: number; delta: number } | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [opening, setOpening] = useState<{ eco: string; name: string } | null>(null)
  const id = useRef<number | null>(config.resume ?? null)
  const token = useRef(0)
  const ref = useRef({ moves, end }); ref.current = { moves, end }
  const clocks = useRef(config.clocks ?? { white: config.base, black: config.base })
  const [, tick] = useState(0)
  // Clock readings by number of moves played, so taking a move back gives the time back too.
  const past = useRef<Record<number, { white: number; black: number }>>({ [moves.length]: { ...clocks.current } })
  const helped = useRef(assist !== 'none')

  const fen = moves.length ? moves[moves.length - 1].fen : start
  const live = ply === moves.length
  const shownFen = ply ? moves[ply - 1].fen : start
  const myTurn = turn(fen) === me && !end && !guard

  const store = async (mv: Step[], e: End | null) => {
    if (practice) { if (e) refresh(); return }
    const names = { [me]: 'You', [other(me)]: bot.name } as Record<Color, string>
    const op = await call('opening_name', { startFen: start, moves: mv.map((m) => m.uci) })
    setOpening(op)
    const rated = !helped.current && !config.endgame && start === START
    const mine = e && (e.result === '1/2-1/2' ? 0.5 : (e.result === '1-0') === (me === 'white') ? 1 : 0)
    const r = await call('game_save', {
      id: id.current, white: names.white, black: names.black, color: me, bot: bot.id, botElo: bot.elo, style: bot.style, result: e?.result ?? '*', termination: e?.reason ?? null,
      startFen: start, moves: mv.map((m) => m.uci).join(' '), rated, opening: op?.name ?? null, eco: op?.eco ?? null,
      tc: JSON.stringify({ base: config.base, inc: config.inc, assist, goal, endgame: config.endgame, level: config.coach ? Math.round(level.current) : undefined, ...clocks.current }), ...(e && rated ? { score: mine } : {}),
    })
    id.current = r.id
    if (r.rating) setRating(r.rating)
    if (e) refresh()
  }
  // Saves run one after another, so a new game never gets two rows.
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const save = useCallback((mv: Step[], e: End | null) => {
    const p = queue.current.then(() => store(mv, e))
    queue.current = p.catch(() => {})
    return p
  }, []) // eslint-disable-line

  const finish = useCallback((e: End, mv = ref.current.moves) => {
    if (ref.current.end) return
    ref.current.end = e; token.current++
    setEnd(e); setThinking(false); setGuard(null); sound('end')
    if (config.endgame) {
      const won = e.result !== '1/2-1/2' && (e.result === '1-0') === (me === 'white')
      if (goal === 'win' ? won : e.result === '1/2-1/2' || won) call('kv_get', { key: 'endgames' }).then((d) => call('kv_set', { key: 'endgames', value: { ...(d ?? {}), [config.endgame!]: ((d ?? {})[config.endgame!] ?? 0) + 1 } })).catch(fail)
    }
    const won = e.result !== '1/2-1/2' && (e.result === '1-0') === (me === 'white')
    if (master && won) call('kv_get', { key: 'masters' }).then((d) => call('kv_set', { key: 'masters', value: { ...(d ?? {}), [master.id]: 1 } })).catch(fail)
    // Next game starts where this one showed you belong.
    if (config.coach && !practice) call('kv_set', { key: 'coach', value: { elo: Math.max(250, Math.min(2900, bot.elo + (won ? 60 : e.result === '1/2-1/2' ? 0 : -60))) } }).catch(fail)
    save(mv, e).catch(fail)
  }, [save]) // eslint-disable-line

  const push = useCallback((s: Step) => {
    const mv = [...ref.current.moves, s]
    ref.current.moves = mv
    if (config.base && mv.length > 1) clocks.current[other(turn(s.fen))] += config.inc
    past.current[mv.length] = { ...clocks.current }
    setMoves(mv); setPly(mv.length); setHint(0); setShowBest((b) => b); setDrawMsg(''); moveSound(s.san)
    const e = ending(start, mv)
    if (e) finish(e, mv); else save(mv, null).catch(fail)
    return !e
  }, [finish, save]) // eslint-disable-line

  const reply = useCallback(async () => {
    const t = ++token.current
    setThinking(true)
    const mv = ref.current.moves
    try {
      const left = clocks.current[other(me)]
      const pause = config.base ? Math.min(left / 40, 0.6 + Math.random() * 2.5) * 1000 : 450 + Math.random() * 500
      // In a famous position the opponent repeats history for as long as you do.
      const real = history.length > mv.length && mv.every((m, i) => m.uci === history[i]) ? history[mv.length] : null
      const [c] = await Promise.all([real ? { uci: real } : call('bot_move', { startFen: start, moves: mv.map((m) => m.uci), bot: { elo: Math.round(level.current), style: bot.style, book: bot.book } }), wait(mv.length < 6 ? Math.min(pause, 700) : pause)])
      if (t !== token.current || !c) return
      const s = play(mv.length ? mv[mv.length - 1].fen : start, c.uci)
      setThinking(false)
      if (s) {
        if (config.coach) call('coach_talk', { fen: mv.length ? mv[mv.length - 1].fen : start, uci: s.uci, hero: me }).then((k) => say({ san: s.san, text: k.ask ?? k.points[0]?.text ?? '', points: k.ask ? k.points : undefined, demo: k.ask ? undefined : k.points[0]?.demo })).catch(fail)
        push(s)
      }
    } catch (e) { if (t === token.current) { setThinking(false); fail(e) } }
  }, [push]) // eslint-disable-line

  useEffect(() => { if (moves.length && !config.endgame) call('opening_name', { startFen: start, moves: moves.map((m) => m.uci) }).then(setOpening).catch(fail) }, []) // eslint-disable-line
  useEffect(() => { if (!ref.current.end && turn(fen) !== me) reply(); return () => { token.current++; call('bot_cancel').catch(() => {}) } }, []) // eslint-disable-line

  // Clock
  useEffect(() => {
    if (!config.base || end) return
    let last = performance.now()
    const h = setInterval(() => {
      const now = performance.now(), dt = (now - last) / 1000; last = now
      const mv = ref.current.moves
      if (mv.length < 2 || guard) return
      const side = turn(mv[mv.length - 1].fen)
      clocks.current[side] -= dt
      if (clocks.current[side] <= 0) { clocks.current[side] = 0; finish({ result: side === 'white' ? '0-1' : '1-0', reason: 'Out of time' }) }
      tick((n) => n + 1)
    }, 100)
    return () => clearInterval(h)
  }, [end, guard, finish]) // eslint-disable-line

  // The coach studies the position while you think.
  useEffect(() => {
    if (assist !== 'coach' || end || turn(fen) !== me) return
    let on = true
    call<CoachPosition>('coach_position', { fen, hero: me }).then((c) => on && setPos({ fen, c })).catch(fail)
    return () => { on = false }
  }, [fen, end]) // eslint-disable-line

  const coach = pos?.fen === fen ? pos.c : null
  /** Coach mode: comment on the move and adjust the level. */
  const judged = (s: Step, f: Feedback) => {
    if (!config.coach) return
    const w = me === 'white' ? winPct(f.eval) : 100 - winPct(f.eval)
    const target = bot.elo + Math.max(-350, Math.min(400, (w - 50) * 9))
    level.current = Math.max(250, Math.min(3000, level.current + (target - level.current) * 0.5))
    const good = ['brilliant', 'great', 'best', 'excellent'].includes(f.class), bad = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(f.class)
    if (f.class === 'blunder' || (f.class === 'mistake' && f.loss >= 14)) return // the warning speaks for itself
    say({ mine: true, san: s.san, cls: f.class, text: f.class === 'book' ? 'A known opening move.' : good ? f.why.points[0]?.text ?? 'Good move.' : bad ? f.why.points[0]?.text ?? f.why.headline : f.why.headline, demo: bad || f.class === 'brilliant' || f.class === 'great' ? f.why.points[0]?.demo : undefined })
    const m = w > 85 ? 2 : w > 68 ? 1 : w < 15 ? -2 : w < 32 ? -1 : 0
    if (m !== mood.current && Math.abs(m) >= Math.abs(mood.current) && m) say({ text: m === 2 ? 'You are winning. Trade pieces, keep your king safe and do not rush. I will defend as well as I can.' : m === 1 ? 'You are getting the upper hand, so I will play a little harder now.' : m === -1 ? 'This is getting difficult for you. I will ease off a bit. Look for ways to make threats.' : 'You are in real trouble. Look for checks, captures and any trick you can find.' })
    mood.current = m
  }
  const onMove = async (uci: string) => {
    if (!myTurn) return
    const before = fen, n = moves.length
    const s = play(before, uci); if (!s) return
    setFlip((f) => f); setLastHint(null)
    if (assist !== 'coach') { if (push(s)) reply(); return }
    const mv = [...ref.current.moves, s]
    const prev = feed[n - 1]?.loss ?? 0
    const check = call<Feedback>('coach_move', { fen: before, uci: s.uci, hero: me, book: start === START, prevLoss: prev, lines: coach?.lines })
    const e = ending(start, mv)
    if (!e && guardOn && (!practice || config.coach)) {
      // Show the move, then hold the reply if it was a serious mistake.
      setMoves(mv); setPly(mv.length); moveSound(s.san)
      const t = ++token.current
      try {
        const f = await check
        if (ref.current.end || t !== token.current) return
        setFeed((x) => ({ ...x, [n]: f })); judged(s, f)
        if ((f.class === 'blunder' || (f.class === 'mistake' && f.loss >= 14))) { ref.current.moves = mv; setGuard(f); sound('bad'); return }
      } catch (x) { fail(x); if (t !== token.current) return }
      ref.current.moves = mv.slice(0, -1)
      silentPush(s); reply()
    } else {
      check.then((f) => { if (ref.current.moves[n]?.uci !== s.uci) return; setFeed((x) => ({ ...x, [n]: f })); judged(s, f) }).catch(fail)
      if (push(s)) reply()
    }
  }
  const silentPush = (s: Step) => {
    const mv = [...ref.current.moves, s]; ref.current.moves = mv
    if (config.base && mv.length > 1) clocks.current[other(turn(s.fen))] += config.inc
    past.current[mv.length] = { ...clocks.current }
    setMoves(mv); setPly(mv.length); setHint(0); setDrawMsg(''); save(mv, null).catch(fail)
  }
  const playOn = () => { setGuard(null); const mv = ref.current.moves; if (config.base && mv.length > 1) clocks.current[me] += config.inc; save(mv, null).catch(fail); setHint(0); reply() }
  // Every mode but Rated lets you take moves back, also once the game is over.
  const first = turn(start) === me ? 0 : 1
  const canUndo = assist !== 'none' && moves.length > first
  const takeback = () => {
    if (!canUndo) return
    if (end) {
      ref.current.end = null; setEnd(null); setClosed(false); setRating(null)
      if (config.coach && !practice) call('kv_set', { key: 'coach', value: { elo: bot.elo } }).catch(fail)
    }
    setConfirm(false); setDrawMsg('')
    token.current++; call('bot_cancel').catch(() => {}); setThinking(false); setGuard(null)
    let mv = moves.slice(0, -1)
    if (turn(mv.length ? mv[mv.length - 1].fen : start) !== me) { if (!mv.length) return; mv = mv.slice(0, -1) }
    ref.current.moves = mv
    if (config.base && past.current[mv.length]) clocks.current = { ...past.current[mv.length] }
    setMoves(mv); setPly(mv.length); setHint(0)
    setFeed((f) => Object.fromEntries(Object.entries(f).filter(([k]) => +k < mv.length)))
    save(mv, null).catch(fail)
    if (turn(mv.length ? mv[mv.length - 1].fen : start) !== me) reply()
  }
  const undo = useRef(takeback); undo.current = takeback
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!mod(e) || e.shiftKey || e.key.toLowerCase() !== 'z' || /^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return
      e.preventDefault(); undo.current()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  const [lastHint, setLastHint] = useState<{ fen: string; c: CoachPosition } | null>(null)
  const askHint = async () => {
    if (!myTurn) return
    if (!coach && lastHint?.fen !== fen) { try { setLastHint({ fen, c: await call('coach_position', { fen, hero: me }) }) } catch (e) { return fail(e) } }
    setTab('coach'); setHint((h) => Math.min(3, h + 1))
  }
  const offerDraw = async () => {
    try {
      const l = (await call<Line[]>('eval', { fen, depth: 12 }))[0]
      const w = me === 'white' ? 100 - winPct(l) : winPct(l)
      if (w <= 50 && moves.length >= 40) finish({ result: '1/2-1/2', reason: 'Draw agreed' })
      else setDrawMsg(moves.length < 40 ? `${bot.name} wants to play on. Ask again after move 20.` : `${bot.name} declines the draw.`)
    } catch (e) { fail(e) }
  }

  const hc = coach ?? (lastHint?.fen === fen ? lastHint.c : null)
  const lastMine = useMemo(() => { for (let i = moves.length - 1; i >= 0; i--) if (feed[i]) return i; return -1 }, [feed, moves.length])
  const viewed = live ? lastMine : ply - 1
  const fb = feed[viewed]
  const arrows: Arrow[] = []
  if (hover) { if (hover.squares.length >= 2 && ['threat', 'mateThreat', 'better', 'allowsMate', 'hangingPiece'].includes(hover.kind)) arrows.push({ from: hover.squares[0], to: hover.squares[1], brush: hover.kind === 'better' ? 'best' : 'threat' }); else hover.squares.forEach((s) => arrows.push({ from: s, brush: 'hint' })) }
  else if (live && myTurn && hc?.best) {
    if (showBest || hint >= 3) { arrows.push({ from: hc.best.uci.slice(0, 2), to: hc.best.uci.slice(2, 4), brush: 'best' }); if (showBest) hc.alternatives.slice(0, 2).forEach((a) => arrows.push({ from: a.uci.slice(0, 2), to: a.uci.slice(2, 4), brush: 'alt' })) }
    else if (hint === 2) arrows.push({ from: hc.best.uci.slice(0, 2), brush: 'hint' })
  }
  if (guard) { const r = guard.eval.pv[0]; if (r) arrows.push({ from: r.slice(0, 2), to: r.slice(2, 4), brush: 'threat' }) }
  const evalLine = live ? coach?.lines[0] ?? fb?.eval : feed[ply - 1]?.eval ?? feed[ply]?.eval
  const orientation = flip ? other(me) : me
  const badge = fb && !guard && (live ? lastMine >= moves.length - 2 : true) && moves[viewed] && !(live && lastMine !== moves.length - 1) ? { square: moves[viewed].uci.slice(2, 4), cls: fb.class } : guard ? { square: moves[moves.length - 1].uci.slice(2, 4), cls: guard.class } : null
  // While the coach's question is open, the answer stays off the panel.
  const quiz = config.coach && !!talk[talk.length - 1]?.points && !hint
  const leave = () => go(config.back ?? { page: config.endgame ? 'endgames' : 'play' })
  const along = moves.filter((_, i) => i < history.length && moves.slice(0, i + 1).every((m, k) => m.uci === history[k])).length
  const real = master && viewed >= 0 && viewed <= along && viewed < history.length ? steps(start, history.slice(0, viewed + 1))[viewed] : null
  const firstVerdict = useRef(''); if (practice && !firstVerdict.current && coach && !moves.length) firstVerdict.current = coach.verdict
  const eg = config.endgame ? ENDGAMES.find((x) => x.id === config.endgame) : null
  const won = end && end.result !== '1/2-1/2' && (end.result === '1-0') === (me === 'white')
  const met = end && goal ? (goal === 'win' ? won : end.result === '1/2-1/2' || won) : null

  const again = () => go({ page: 'game', key: Date.now(), config: { ...config, moves: [], resume: undefined } })
  const rematch = async (color: Color) => {
    // The Coach's level moved with the last result.
    const d = config.coach ? await call('kv_get', { key: 'coach' }).catch(() => null) : null
    go({ page: 'game', key: Date.now(), config: { ...config, bot: d?.elo ? { ...bot, elo: d.elo } : bot, color, moves: undefined, resume: undefined, clocks: undefined, level: undefined } })
  }
  const openReal = () => master && go({ page: 'analysis', moves: master.moves.split(' '), orientation: me, key: Date.now() })
  const undoBtn = assist !== 'none' && <button className="btn" onClick={takeback} disabled={!canUndo} title={`Take your last move back (${keys('Z')})`}><ArrowUUpLeft />Undo</button>
  const strip = (c: Color) => (
    <div className="strip">
      {c === me ? <MeAvatar size={34} /> : <Avatar bot={bot} size={34} />}
      <span className="nm">{c === me ? 'You' : bot.name}{c !== me && !master && <em>{config.coach ? '' : bot.elo}</em>}</span>
      {c !== me && thinking && <span className="thinking"><span className="dots"><i /><i /><i /></span></span>}
      <Captured fen={shownFen} start={start} color={c} />
      {config.base > 0 && <span className={`clock ${turn(fen) === c && !end ? 'on' : ''} ${clocks.current[c] < 20 ? 'low' : ''}`}>{clock(clocks.current[c])}</span>}
    </div>
  )

  return (
    <div className="page table">
      <div className="stage">
        {strip(other(orientation))}
        <div className="boardrow">
          {assist === 'coach' && <EvalBar line={evalLine} orientation={orientation} />}
          <Board fen={shownFen} orientation={orientation} lastMove={ply ? moves[ply - 1].uci : null} movable={live && !end && !guard ? me : null} premove={assist !== 'coach'} onMove={onMove} arrows={arrows} badge={badge} />
        </div>
        {strip(orientation)}
      </div>
      <aside className="panel">
        <div className="ptop">
          <button className="icon" title="Leave game" onClick={leave}><ArrowLeft weight="bold" /></button>
          <div className="ttl"><b>{eg ? eg.name : master ? master.title : practice ? `Practice against ${bot.name}` : opening?.name ?? `Game against ${bot.name}`}</b><span className="dim">{eg ? (goal === 'win' ? 'Your goal: win' : 'Your goal: hold the draw') : master ? `${master.place} ${master.year}` : practice ? 'Unrated, every move judged' : config.coach ? `Playing at about ${Math.round(level.current / 50) * 50}` : assist === 'none' ? 'Rated game, no takebacks' : assist === 'coach' ? 'Coached game' : 'Help on demand'}</span></div>
        </div>
        <div className="tabs">
          {assist !== 'none' && <button className={tab === 'coach' ? 'on' : ''} onClick={() => setTab('coach')}><GraduationCap />Coach</button>}
          <button className={tab === 'moves' ? 'on' : ''} onClick={() => setTab('moves')}><ListNumbers />Moves</button>
          {assist !== 'none' && <button className={tab === 'ask' ? 'on' : ''} onClick={() => setTab('ask')}><ChatCircleDots />Ask</button>}
        </div>
        <div className="pbody">
          {tab === 'moves' && <MoveList start={start} moves={moves} ply={ply} onPly={setPly} classes={assist === 'coach' ? moves.map((_, i) => feed[i]?.class) : undefined} />}
          {tab === 'ask' && <CoachChat fen={shownFen} start={start} moves={moves.slice(0, ply).map((m) => m.uci)} lines={live ? coach?.lines : undefined} hero={me} played={ply ? { fen: ply > 1 ? moves[ply - 2].fen : start, uci: moves[ply - 1].uci, why: feed[ply - 1]?.why } : null} />}
          {tab === 'coach' && (
            <div className="scroll pad stack">
              {master && !moves.length && <div className="note"><b>{master.hero} against {master.rival}</b>{master.text}</div>}
              {practice && !master && !config.coach && !moves.length && <p className="dim">Play on from here. You will hear about every move, and Undo is always free.</p>}
              {eg && !moves.length && <div className="note"><b>The idea</b>{eg.idea}<ol>{eg.steps.map((s) => <li key={s}>{s}</li>)}</ol></div>}
              {guard ? (
                <div className="guard">
                  <div className="guard-h"><Warning size={22} weight="fill" /><b>Hold on. Are you sure?</b></div>
                  <Points points={guard.why.points.filter((p) => p.kind !== 'better')} onHover={setHover} />
                  <div className="row"><button className="btn primary" onClick={takeback}>Take it back</button><button className="btn ghost" onClick={playOn}>Play it anyway</button></div>
                </div>
              ) : (<>
                {config.coach && <TalkLog items={talk} />}
                {real && fb && <div className={`note ${moves[viewed]?.uci === real.uci ? 'good' : ''}`}>{moves[viewed]?.uci === real.uci ? <>Exactly what {master!.hero} played.</> : <>{master!.hero} played <b className="in">{real.san}</b> here.</>}</div>}
                {fb && !config.coach && <WhyCard why={fb.why} cls={fb.class} fen={moves[viewed]?.fen} onHover={setHover} showLine={false}>{practice && live && myTurn && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(fb.class) && <button className="btn sm self" onClick={takeback}><ArrowUUpLeft />Take it back</button>}</WhyCard>}
                {live && myTurn && hc && (
                  <div className="now">
                    <div className="now-h"><h3>Your move</h3>{assist === 'coach' && <span className="dim">{hc.verdict}{hc.lines[0] ? ` (${evalText(hc.lines[0])})` : ''}</span>}</div>
                    {assist === 'coach' && hc.threats.length > 0 && !quiz && <Points points={hc.threats} onHover={setHover} />}
                    {hint >= 1 && !showBest && <div className="note hint"><b>Hint {Math.min(hint, 3)} of 3</b>{hint === 1 ? hc.nudge : hint === 2 ? 'Move the highlighted piece.' : null}{hint >= 3 && hc.best && <><strong>{hc.best.san}</strong><Points points={hc.best.points} onHover={setHover} /></>}</div>}
                    {showBest && hc.best && <div className="tops">{[hc.best, ...hc.alternatives].map((a, i) => <button key={a.uci} className={i ? '' : 'first'} onClick={() => onMove(a.uci)} title="Play this move"><span className="san">{a.san}<em>{evalText(hc.lines[i])}</em></span><span>{a.points[0]?.text}{!i && a.points[1] && <> {a.points[1].text}</>}</span></button>)}</div>}
                  </div>
                )}
                {live && myTurn && !hc && assist === 'coach' && <p className="dim"><Spinner /> Studying the position</p>}
                {!fb && !hc && assist === 'hints' && <p className="dim">Press Hint when you are stuck. Hints get more specific each time.</p>}
                {practice && firstVerdict.current && hc && moves.length > 0 && <p className="dim">At the start: {firstVerdict.current.toLowerCase()}. Now: {hc.verdict.toLowerCase()}.</p>}
                {thinking && !fb && !config.coach && <p className="dim">{bot.name} is thinking.</p>}
              </>)}
            </div>
          )}
        </div>
        {drawMsg && <div className="strip-note">{drawMsg}</div>}
        <NavBar ply={ply} total={moves.length} onPly={setPly} onFlip={() => setFlip(!flip)}>
          {assist === 'coach' && !end && <label className="best-t"><Eye />Best moves<Toggle label="Show best moves" on={showBest} onChange={setShowBest} /></label>}
        </NavBar>
        <div className="foot row">
          {end && practice ? <><button className="btn primary grow" onClick={leave}>Back</button>{master && <button className="btn" onClick={openReal}>The real game</button>}{undoBtn}<button className="btn" onClick={again}>Try again</button></> : end ? <><button className="btn primary grow" onClick={() => id.current && go({ page: 'review', id: id.current })}>Review game</button>{undoBtn}<button className="btn" onClick={() => (eg ? rematch(me) : setClosed(false))}>{eg ? 'Try again' : 'Rematch'}</button></> : <>
            {assist !== 'none' && <button className="btn grow" onClick={askHint} disabled={!myTurn || hint >= 3}><Lightbulb />{hint ? 'More help' : 'Hint'}</button>}
            {undoBtn}
            {master && <button className="btn" onClick={openReal} title="See how the game really went">Real game</button>}
            {!eg && !practice && <button className="btn" onClick={offerDraw} disabled={!myTurn} title="Offer a draw"><Handshake />Draw</button>}
            <button className="btn" onClick={() => setConfirm(true)}><Flag />Resign</button>
          </>}
        </div>
      </aside>
      {confirm && !end && <Modal onClose={() => setConfirm(false)}><h2>Resign this game?</h2><p>{bot.name} will be given the win. Lost positions are good practice too.</p><div className="row end"><button className="btn" onClick={() => setConfirm(false)}>Keep playing</button><button className="btn danger" onClick={() => { setConfirm(false); finish({ result: me === 'white' ? '0-1' : '1-0', reason: 'Resignation' }) }}>Resign</button></div></Modal>}
      {end && !closed && (
        <Modal onClose={() => setClosed(true)}>
          <div className="result">
            <Avatar bot={bot} size={72} />
            <h2>{met !== null ? (met ? 'Goal reached' : 'Not this time') : won ? `You beat ${bot.name}` : end.result === '1/2-1/2' ? 'Draw' : `${bot.name} wins`}</h2>
            <p className="dim">{end.reason} · {Math.ceil(moves.length / 2)} {moves.length > 2 ? 'moves' : 'move'}</p>
            {rating && <p className="delta">Rating {rating.after} <b className={rating.delta >= 0 ? 'up' : 'down'}>{rating.delta >= 0 ? '+' : '−'}{Math.abs(rating.delta)}</b></p>}
            <p>{eg ? (met ? 'Repeat it in a few days so it sticks.' : eg.steps[0]) : master && won ? `The real game: ${master.hero} against ${master.rival}, ${master.place} ${master.year}. Open it to compare.` : practice ? (won ? 'You converted it. Try the other side, or a harder position.' : 'Try again and look closely at the first move that was marked as a mistake.') : config.coach ? (won ? 'The next game against the Coach starts a little harder.' : 'The next game starts at a level that suits you better.') : 'The review shows where the game turned and turns your mistakes into exercises.'}</p>
          </div>
          {!eg && !master && !practice && <div className="again"><h3>Rematch</h3><div className="again-b">{[me, other(me)].map((c) => <button key={c} onClick={() => rematch(c)}><PieceImg color={c} role="king" /><span><b>{c === me ? 'Same pieces' : 'Switch pieces'}</b>Play {c === 'white' ? 'White' : 'Black'}</span></button>)}</div></div>}
          <div className="row center">{canUndo && <button className="btn" onClick={takeback}><ArrowUUpLeft />Undo</button>}<button className="btn" onClick={() => setClosed(true)}>See the board</button>{master && <button className="btn" onClick={openReal}>The real game</button>}{practice ? <button className="btn primary" onClick={won ? leave : again}>{won ? 'Done' : 'Try again'}</button> : eg ? <button className="btn primary" onClick={() => go(met ? { page: 'endgames' } : { page: 'game', key: Date.now(), config: { ...config, moves: undefined, resume: undefined } })}>{met ? 'More endgames' : 'Try again'}</button> : <button className="btn primary" disabled={moves.length < 2} onClick={() => id.current && go({ page: 'review', id: id.current })}>Review game</button>}</div>
        </Modal>
      )}
    </div>
  )
}
