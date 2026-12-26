import { useEffect, useState } from 'react'
import { BOTS, COACH, STYLES } from '../lib/content'
import { fail, go, useStore, type Assist, type BotInfo } from '../lib/store'
import { call, type Color } from '../lib/api'
import { Avatar, Seg } from '../ui/bits'
import { CaretRight, Crown, GraduationCap, Lightbulb, Trophy, SlidersHorizontal } from '@phosphor-icons/react'

export const TIMES: [string, number, number][] = [['No clock', 0, 0], ['3+2', 180, 2], ['5+3', 300, 3], ['10+0', 600, 0], ['15+10', 900, 10]]
const ASSISTS: [Assist, string, string, typeof Trophy][] = [
  ['coach', 'Coached', 'Feedback on every move, threats, best moves and a warning before you blunder. Undo any move.', GraduationCap],
  ['hints', 'On demand', 'Quiet until you ask. Hints are there, and you can undo any move.', Lightbulb],
  ['none', 'Rated', 'No help and no undo. The result counts towards your rating.', Trophy],
]
export function customBot(elo: number, style: string): BotInfo {
  const piece = elo < 700 ? 'pawn' : elo < 1300 ? 'knight' : elo < 1800 ? 'bishop' : elo < 2300 ? 'rook' : 'queen'
  return { id: 'custom', name: `${STYLES[style].name} ${elo}`, elo, style, piece, hue: 195, tagline: STYLES[style].text, about: 'A sparring partner built to your settings.', tip: '', book: [] }
}
/** The bot closest to a rating where you score a little under half. */
export const suggested = (r: number) => BOTS.reduce((a, b) => (Math.abs(b.elo - r - 40) < Math.abs(a.elo - r - 40) ? b : a))

export function Play({ bot: initial }: { bot?: string }) {
  const stats = useStore((s) => s.stats)!
  const rec = suggested(stats.play.r)
  const [custom, setCustom] = useState(false)
  const [sel, setSel] = useState<BotInfo>((initial === 'coach' ? COACH : BOTS.find((b) => b.id === initial)) ?? rec)
  const [coachElo, setCoachElo] = useState<number | null>(null)
  useEffect(() => { call('kv_get', { key: 'coach' }).then((d) => setCoachElo(d?.elo ?? null)).catch(fail) }, [])
  const [elo, setElo] = useState(Math.round(stats.play.r / 50) * 50)
  const [style, setStyle] = useState('balanced')
  const [color, setColor] = useState<Color | 'random'>('white')
  const [time, setTime] = useState(0)
  const [assist, setAssist] = useState<Assist>('coach')
  const bot = custom ? customBot(elo, style) : sel.id === 'coach' ? { ...COACH, elo: coachElo ?? Math.round(stats.play.r) } : sel
  const isCoach = !custom && sel.id === 'coach'
  const rec2 = stats.bots.find((b) => b.bot === bot.id)
  const start = () => go({ page: 'game', key: Date.now(), config: { bot, color: color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : color, base: isCoach ? 0 : TIMES[time][1], inc: isCoach ? 0 : TIMES[time][2], assist: isCoach ? 'coach' : assist, coach: isCoach } })
  return (
    <div className="page split">
      <section className="scroll">
        <header className="head"><h1>Choose an opponent</h1><p className="dim">Ratings aim to match Chess.com rapid.</p></header>
        <div className="duo">
          <button className={isCoach ? 'on' : ''} onClick={() => { setSel(COACH); setCustom(false) }}><Avatar bot={COACH} size={60} /><span><b>Play the Coach</b>Adapts to your level and talks you through the game.</span></button>
          <button onClick={() => go({ page: 'masters' })}><span className="avatar plain" style={{ width: 60, height: 60 }}><Crown size={30} weight="duotone" /></span><span><b>Famous positions</b>Take over from Fischer, Tal or Kasparov.</span><CaretRight weight="bold" /></button>
        </div>
        <div className="bots">
          {BOTS.map((b) => {
            const r = stats.bots.find((x) => x.bot === b.id)
            return (
              <button key={b.id} className={`bot ${!custom && sel.id === b.id ? 'on' : ''}`} onClick={() => { setSel(b); setCustom(false) }}>
                <Avatar bot={b} size={52} />
                <span className="bot-t"><span className="bot-n">{b.name}<em>{b.elo}</em></span><span className="dim">{STYLES[b.style].name}</span></span>
                {b.id === rec.id ? <span className="tag hot">Your level</span> : r?.w ? <span className="tag">Beaten</span> : null}
              </button>)
          })}
          <button className={`bot ${custom ? 'on' : ''}`} onClick={() => setCustom(true)}>
            <span className="avatar plain" style={{ width: 52, height: 52 }}><SlidersHorizontal size={24} /></span>
            <span className="bot-t"><span className="bot-n">Build your own</span><span className="dim">Any level, any style</span></span>
          </button>
        </div>
      </section>
      <aside className="panel setup">
        <div className="scroll pad">
          <div className="who"><Avatar bot={bot} size={76} /><div><h2>{bot.name}</h2><p className="dim">{isCoach ? `Starts around ${Math.round(bot.elo / 50) * 50}` : `${bot.elo} · ${STYLES[bot.style].name}`}</p></div></div>
          {custom ? (
            <div className="stack">
              <label className="field"><span>Strength <b>{elo}</b></span><input type="range" min={250} max={3100} step={50} value={elo} onChange={(e) => setElo(+e.target.value)} /></label>
              <div className="field"><span>Style</span><div className="chips wrap">{Object.entries(STYLES).map(([k, s]) => <button key={k} className={k === style ? 'on' : ''} onClick={() => setStyle(k)}>{s.name}</button>)}</div></div>
              <p className="dim">{STYLES[style].text}</p>
            </div>
          ) : (<>
            <p className="lead">{bot.tagline}</p><p>{bot.about}</p>
            <div className="note"><b>{isCoach ? 'Get the most from it' : `How to beat ${bot.name}`}</b>{bot.tip}</div>
          </>)}
          {rec2 && <p className="dim">Your record: {rec2.w} won, {rec2.d} drawn, {rec2.l} lost</p>}
          <div className="field"><span>Your pieces</span><Seg label="Your pieces" value={color} onChange={setColor} options={[['white', 'White'], ['random', 'Random'], ['black', 'Black']]} /></div>
          {!isCoach && <><div className="field"><span>Clock</span><Seg label="Clock" value={time} onChange={setTime} options={TIMES.map(([n], i) => [i, n])} /></div>
          <div className="field"><span>Help</span><div className="assist">
            {ASSISTS.map(([k, n, t, I]) => <button key={k} className={assist === k ? 'on' : ''} onClick={() => setAssist(k)}><I size={20} weight="duotone" /><span><b>{n}</b>{t}</span></button>)}
          </div></div></>}
        </div>
        <div className="foot"><button className="btn primary big" onClick={start}>Play {bot.name}</button></div>
      </aside>
    </div>
  )
}
