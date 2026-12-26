import { useEffect, useState, type ReactNode } from 'react'
import { call, type LlmStatus } from '../lib/api'
import { fail, refresh, useStore } from '../lib/store'
import { Board } from '../ui/Board'
import { Modal, Seg, Spinner, Toggle } from '../ui/bits'

const Row = ({ t, d, children }: { t: string; d?: string; children: ReactNode }) => <div className="srow"><div><b>{t}</b>{d && <span className="dim">{d}</span>}</div>{children}</div>
export function SettingsPage() {
  const { settings: s, set } = useStore()
  const [llm, setLlm] = useState<LlmStatus | null>(null)
  const [url, setUrl] = useState(s.llmUrl)
  const [ask, setAsk] = useState(false)
  const check = () => { setLlm(null); setTimeout(() => call<LlmStatus>('llm_status').then(setLlm).catch(fail), 80) }
  useEffect(check, [s.llmModel, s.llmUrl])
  return (
    <div className="page scroll"><div className="wrap narrow">
      <header className="head"><h1>Settings</h1></header>
      <section className="card"><h3>Board</h3><div className="bset"><div className="mini lg"><Board fen="r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4" orientation="white" lastMove="g8f6" /></div><div className="grow">
        <Row t="Squares"><Seg label="Squares" value={s.board} onChange={(board) => set({ board })} options={[['petrol', 'Petrol'], ['walnut', 'Walnut'], ['green', 'Green'], ['slate', 'Slate']]} /></Row>
        <Row t="Pieces"><Seg label="Pieces" value={s.pieces} onChange={(pieces) => set({ pieces })} options={[['cburnett', 'Classic'], ['merida', 'Merida'], ['chessnut', 'Chessnut']]} /></Row>
        <Row t="Appearance"><Seg label="Appearance" value={s.theme} onChange={(theme) => set({ theme })} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} /></Row>
        <Row t="Coordinates"><Toggle label="Coordinates" on={s.coords} onChange={(coords) => set({ coords })} /></Row>
        <Row t="Animate moves"><Toggle label="Animate moves" on={s.animation} onChange={(animation) => set({ animation })} /></Row>
        <Row t="Keyboard moves" d="Type a move such as Nf3, exd5 or O-O on any board."><Toggle label="Keyboard moves" on={s.keyboard} onChange={(keyboard) => set({ keyboard })} /></Row>
        <Row t="Sounds"><Toggle label="Sounds" on={s.sound} onChange={(sound) => set({ sound })} /></Row></div></div></section>
      <section className="card"><h3>Training</h3>
        <Row t="Warn me before a blunder" d="In coached games, serious mistakes pause so you can take them back."><Toggle label="Blunder warning" on={s.guard} onChange={(guard) => set({ guard })} /></Row>
        <Row t="Puzzles per day" d="Your daily goal on the home page."><Seg label="Puzzles per day" value={s.dailyPuzzles} onChange={(dailyPuzzles) => set({ dailyPuzzles })} options={[[5, '5'], [15, '15'], [30, '30'], [60, '60']]} /></Row></section>
      <section className="card"><h3>AI coach</h3><p className="dim">Move explanations come from the engine and always work. The written chat uses a model running in Ollama on this Mac.</p>
        <Row t="Status">{!llm ? <Spinner /> : <span className={`status ${llm.online && llm.installed ? 'ok' : 'off'}`}>{!llm.online ? `Ollama is not running at ${llm.url}` : llm.installed ? 'Ready' : `${llm.model} is not installed`}</span>}<button className="btn sm" onClick={check}>Check again</button></Row>
        <Row t="Model" d={llm?.modelFromEnv ? 'Set by TABIYA_LLM_MODEL, which overrides this menu.' : 'Or set the TABIYA_LLM_MODEL environment variable.'}>{llm && <select value={llm.model} disabled={llm.modelFromEnv} onChange={(e) => set({ llmModel: e.target.value })}>{[...new Set([llm.model, 'qwen4:35b-a3b-nvfp4', ...llm.models])].map((m) => <option key={m}>{m}</option>)}</select>}</Row>
        <Row t="Server address" d={llm?.urlFromEnv ? 'Set by TABIYA_LLM_URL.' : 'Leave empty for http://localhost:11434.'}><input value={url} disabled={llm?.urlFromEnv} placeholder="http://localhost:11434" onChange={(e) => setUrl(e.target.value)} onBlur={() => url !== s.llmUrl && set({ llmUrl: url })} /></Row></section>
      <section className="card"><h3>Data</h3><Row t="Start over" d="Deletes games, ratings, puzzle history and learned lines. Settings are kept."><button className="btn danger" onClick={() => setAsk(true)}>Erase progress</button></Row></section>
      <p className="dim credits">Engine: Stockfish 19 (GPL). Human-like play: Maia chess networks (GPL). Puzzles, opening names, explorer and peer figures: Lichess open database (CC0). Board: Chessground (GPL). Pieces: Colin Burnett, Armando Hernandez Marroquin, Alexis Luengas.</p>
      {ask && <Modal onClose={() => setAsk(false)}><h2>Erase all progress?</h2><p>Your games, ratings and training history will be deleted. This cannot be undone.</p><div className="row end"><button className="btn" onClick={() => setAsk(false)}>Cancel</button><button className="btn danger" onClick={() => call('reset').then(() => { setAsk(false); set({ onboarded: false }); refresh() }).catch(fail)}>Erase everything</button></div></Modal>}
    </div></div>
  )
}
