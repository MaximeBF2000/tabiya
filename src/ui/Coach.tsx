import { useEffect, useRef, useState } from 'react'
import { PaperPlaneTilt, Stop, ChatCircleDots } from '@phosphor-icons/react'
import { call, on, type Color, type Line, type Why } from '../lib/api'
import { go } from '../lib/store'

interface Msg { role: 'user' | 'assistant'; content: string }
interface Props { fen: string; hero?: Color | null; played?: { fen: string; uci: string; why?: Why } | null; lines?: Line[]; context?: string; suggestions?: string[] }

const Rich = ({ text }: { text: string }) => <>{text.split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{p.replace(/^[-*] /, '• ').split(/\*\*(.+?)\*\*/g).map((s, j) => (j % 2 ? <b key={j}>{s}</b> : s))}</p>)}</>

/** Conversation with the local model, grounded in engine facts for the current position. */
export function CoachChat({ fen, hero, played, lines, context, suggestions }: Props) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const active = useRef<string | null>(null)
  useEffect(() => on('llm', (e) => { if (e.id === active.current) setMsgs((m) => [...m.slice(0, -1), { role: 'assistant', content: m[m.length - 1].content + e.text }]) }), [])
  useEffect(() => () => { if (active.current) call('llm_cancel', { id: active.current }) }, [])
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [msgs])

  const ask = async (q: string) => {
    if (!q.trim() || busy) return
    const id = crypto.randomUUID(); active.current = id
    const history = [...msgs, { role: 'user' as const, content: q.trim() }]
    setMsgs([...history, { role: 'assistant', content: '' }]); setText(''); setErr(''); setBusy(id)
    try {
      const full = await call<string>('llm_chat', { id, fen, hero, played, lines, context, messages: history.slice(-8) })
      if (active.current === id) setMsgs([...history, { role: 'assistant', content: full }])
    } catch (e) { setMsgs(history.slice(0, -1)); setText(q); setErr(String(e)) }
    active.current = null; setBusy(null)
  }
  const chips = suggestions ?? (played ? ['Explain this move', 'What is my plan now?', 'What should I watch out for?'] : ['What is the plan here?', 'What are the threats?', 'Explain the best move'])
  return (
    <div className="chat">
      <div className="chat-log" ref={box}>
        {!msgs.length && !err && <div className="chat-empty"><ChatCircleDots size={26} weight="duotone" /><p>Ask about this position. Answers are built on engine-checked facts and stay on your Mac.</p></div>}
        {msgs.map((m, i) => <div key={i} className={`msg ${m.role}`}>{m.content ? <Rich text={m.content} /> : <span className="dots"><i /><i /><i /></span>}</div>)}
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
