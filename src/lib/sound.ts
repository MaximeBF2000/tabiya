/** Small synthesised wooden sounds, so nothing has to be downloaded. */
let ctx: AudioContext | null = null
let enabled = true
export const setSound = (v: boolean) => { enabled = v }
function knock(freq: number, gain: number, dur: number, at = 0, noise = 0.6) {
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === 'suspended') ctx.resume()
  const t = ctx.currentTime + at
  const o = ctx.createOscillator(), g = ctx.createGain()
  o.type = 'triangle'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.55, t + dur)
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur)
  if (noise) {
    const n = Math.floor(ctx.sampleRate * 0.03), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain()
    f.type = 'bandpass'; f.frequency.value = freq * 6; ng.gain.value = gain * noise; s.buffer = b
    s.connect(f).connect(ng).connect(ctx.destination); s.start(t)
  }
}
function tone(freq: number, at: number, dur: number, gain = 0.09) {
  const t = ctx!.currentTime + at, o = ctx!.createOscillator(), g = ctx!.createGain()
  o.type = 'sine'; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + dur)
}
export type Sound = 'move' | 'capture' | 'check' | 'good' | 'bad' | 'end'
export function sound(k: Sound) {
  if (!enabled) return
  try {
    if (k === 'move') knock(210, 0.3, 0.09)
    if (k === 'capture') { knock(260, 0.38, 0.08); knock(150, 0.3, 0.1, 0.035) }
    if (k === 'check') { knock(210, 0.3, 0.09); knock(420, 0.2, 0.1, 0.07, 0.2) }
    if (k === 'good') { knock(300, 0.05, 0.05); tone(659, 0, 0.18); tone(988, 0.09, 0.28) }
    if (k === 'bad') { knock(120, 0.35, 0.18); tone(196, 0, 0.25, 0.07) }
    if (k === 'end') { knock(180, 0.05, 0.05); tone(523, 0, 0.3); tone(659, 0.1, 0.3); tone(784, 0.2, 0.5) }
  } catch { /* audio unavailable */ }
}
export const moveSound = (san: string) => sound(/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move')
