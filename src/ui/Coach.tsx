import { useEffect, useMemo, useRef, useState } from 'react'
import { PaperPlaneTilt, Stop, ChatCircleDots } from '@phosphor-icons/react'
import { call, on, type Color, type Line, type Why } from '../lib/api'
import { numbered } from '../lib/chess'
import { usePeek } from '../lib/demo'
import { between, lastMove, link, type Ground, type MoveRef, type Ref } from '../lib/sanlinks'
import { go } from '../lib/store'
import { PieceImg } from './bits'

/** Every message remembers the board it was about. */
interface Msg { role: 'user' | 'assistant'; content: string; at: Ground }
interface Props { fen: string; start: string; moves: string[]; hero?: Color | null; played?: { fen: string; uci: string; why?: Why } | null; lines?: Line[]; context?: string; suggestions?: string[] }

/** A move in an answer. Pointing at it shows it on the board. */
function Move({ text, move }: { text: string; move: MoveRef }) {
  const { show, hide } = usePeek()
  const on = () => show(move), off = () => hide(move)
  useEffect(() => off, []) // eslint-disable-line
  return <button type="button" className="mref" aria-label={`Show ${text} on the board`} onMouseEnter={on} onMouseLeave={off} onFocus={on} onBlur={off}><PieceImg color={move.color} role={move.role} />{text}</button>
}
/** Moves can be pointed at only while the board still shows the position the answer is about. */
function Answer({ msg, live }: { msg: Msg; live: boolean }) {
  const pars = useMemo(() => link(msg.content, msg.at), [msg.content, msg.at])
  return <>{pars.map((p, i) => <p key={i}>{p.map((s, j) => (live && s.move ? <Move key={`${j}${s.move.fen}${s.move.uci}`} text={s.text} move={s.move} /> : s.bold ? <b key={j}>{s.text}</b> : s.text))}</p>)}</>
}
const where = (g: Ground) => { const m = lastMove(g); return m ? `After ${m}` : 'Starting position' }

/** What the model reads: old questions carry the position they were about, the new one says what changed since. */
function transcript(msgs: Msg[]) {
  const now = msgs[msgs.length - 1].at
  return msgs.slice(-9).map((m, i, all) => {
    if (m.role === 'assistant') return { role: m.role, content: m.content }
    if (i < all.length - 1) return { role: m.role, content: m.at.fen === now.fen ? m.content : `[Asked about an earlier position: ${where(m.at)}] ${m.content}` }
    const prev = all[i - 1]?.at
    if (!prev || prev.fen === now.fen) return { role: m.role, content: m.content }
    const d = between(prev, now)
    return { role: m.role, content: `[The board has changed since your last answer. ${d ? `Played since: ${numbered(d.fen, d.sans)}` : `The student is now looking at another position: ${where(now)}`}]\n${m.content}` }
  })
}

/** Conversation with the local model, grounded in engine facts for the position on the board when you ask. */
export function CoachChat({ fen, start, moves, hero, played, lines, context, suggestions }: Props) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const active = useRef<string | null>(null)
  useEffect(() => on('llm', (e) => { if (e.id === active.current) setMsgs((m) => { const l = m[m.length - 1]; return [...m.slice(0, -1), { ...l, content: l.content + e.text }] }) }), [])
  useEffect(() => () => { if (active.current) call('llm_cancel', { id: active.current }) }, [])
  const last = msgs[msgs.length - 1], moved = !!last && last.at.fen !== fen
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [msgs, moved])

  const ask = async (q: string) => {
    if (!q.trim() || busy) return
    const id = crypto.randomUUID(); active.current = id
    const at: Ground = { fen, start, moves }
    const history: Msg[] = [...msgs, { role: 'user', content: q.trim(), at }]
    setMsgs([...history, { role: 'assistant', content: '', at }]); setText(''); setErr(''); setBusy(id)
    try {
      const r = await call<{ text: string; refs: Ref[] }>('llm_chat', { id, fen, startFen: start, moves, hero, played, lines, context, messages: transcript(history) })
      if (active.current === id) setMsgs([...history, { role: 'assistant', content: r.text, at: { ...at, refs: r.refs } }])
    } catch (e) { setMsgs(history.slice(0, -1)); setText(q); setErr(String(e)) }
    active.current = null; setBusy(null)
  }
  const chips = suggestions ?? (played ? ['Explain this move', 'What is my plan now?', 'What should I watch out for?'] : ['What is the plan here?', 'What are the threats?', 'Explain the best move'])
  return (
    <div className="chat">
      <div className="chat-log" ref={box}>
        {!msgs.length && !err && <div className="chat-empty"><ChatCircleDots size={26} weight="duotone" /><p>Ask about this position. Answers are built on engine-checked facts and stay on your computer.</p></div>}
        {msgs.flatMap((m, i) => [
          m.role === 'user' && i > 0 && msgs[i - 1].at.fen !== m.at.fen && <div key={`w${i}`} className="chat-at">{where(m.at)}</div>,
          <div key={i} className={`msg ${m.role}`}>{!m.content ? <span className="dots"><i /><i /><i /></span> : m.role === 'user' ? <p>{m.content}</p> : <Answer msg={m} live={m.at.fen === fen} />}</div>,
        ])}
        {moved && !busy && <div className="chat-at">{where({ fen, start, moves })}. Ask again about the new position.</div>}
        {err && <div className="note bad">{err} <button className="link" onClick={() => go({ page: 'settings' })}>Open settings</button></div>}
      </div>
      {!busy && <div className="chips">{chips.map((c) => <button key={c} onClick={() => ask(c)}>{c}</button>)}</div>}
      <form className="ask" onSubmit={(e) => { e.preventDefault(); ask(text) }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask the coach" aria-label="Ask the coach" />
        {busy ? <button type="button" className="icon" title="Stop" onClick={() => call('llm_cancel', { id: busy })}><Stop weight="fill" /></button> : <button className="icon" title="Send" disabled={!text.trim()}><PaperPlaneTilt weight="fill" /></button>}
      </form>
    </div>
  )
}
