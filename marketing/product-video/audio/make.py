"""Wooden pieces, whooshes and the cue sheet.  python3 audio/make.py  ->  audio/sfx/*.wav, audio/cues.json, audio/mix.wav"""
import json, os, subprocess, sys, numpy as np
from scipy.io import wavfile
SK = os.path.expanduser('~/Desktop/Desk/codex_chats/video-skills/video-sound/scripts'); sys.path.insert(0, SK); import sfx as X
H = os.path.dirname(os.path.abspath(__file__)); os.makedirs(H + '/sfx', exist_ok=True); SR = 48000
def save(n, x): x = x / np.abs(x).max() * .9; wavfile.write(f'{H}/sfx/{n}.wav', SR, x.astype(np.float32))
def wood(size=1., seed=1, felt=.5):
    """a weighted piece set down on a wooden board: a felt thud, then the board's own modes"""
    X.R = np.random.default_rng(seed); t = X.T(.5); y = sum(a * np.sin(2 * np.pi * f / size * (1 + .012 * X.R.standard_normal()) * t) * np.exp(-t * d) for f, a, d in ((148, 1., 24), (322, .8, 38), (611, .5, 60), (1090, .32, 85), (1930, .16, 130)))
    return X.room(y * np.clip(t / .0012, 0, 1) + X.filt(X.R.standard_normal(len(t)), 300, 3800) * np.exp(-t * 170) * felt, .5, .13, 4500)
for i in range(4): save(f'knock{i}', wood(1 + .09 * i, i + 1))
save('heavy', wood(1.45, 9, .8))
X.R = np.random.default_rng(5); fall = np.zeros((SR, 2))
for a, g, s in ((0, .5, .8), (.13, .75, 1.0), (.24, .4, .72), (.31, .25, .66), (.36, .15, .6)): w = wood(s, int(a * 100) + 3) * g; i = int(a * SR); n = min(len(w), SR - i); fall[i:i + n] += w[:n]
save('fall', fall)
for n, x in (('whoosh', X.whoosh(.7)), ('whoosh_down', X.whoosh(.6, False)), ('impact', X.impact(1.4)), ('riser', X.riser(2.5)), ('click', X.click())): save(n, x)
t = X.T(.9); save('warn', X.room(sum(np.sin(2 * np.pi * f * t) * np.exp(-t * d) * a for f, a, d in ((392, 1, 6), (311.1, .8, 5), (784, .2, 12))) * np.clip(t / .006, 0, 1), .6, .2))
K = lambda at, g=-11, n=0: dict(file=f'sfx/knock{n}.wav', at=at, gain=g); S = lambda f, at, g, **k: dict(file=f'sfx/{f}.wav', at=at, gain=g, **k)
C = [S('heavy', 1.0, -7), S('fall', 1.2, -14, align='start'), S('heavy', 3.0, -6), S('heavy', 5.0, -5), S('fall', 5.1, -8, align='start'), S('whoosh', 9.55, -13), S('click', 10.5, -16), S('click', 11.0, -16), K(11.05, -11), S('warn', 11.5, -14, align='start'), S('click', 14.0, -15),
     K(14.75, -13, 1), S('heavy', 15.54, -10), K(16.75, -13, 2), S('heavy', 17.4, -10), S('whoosh_down', 18.3, -17), S('heavy', 19.0, -7), S('whoosh', 19.65, -15), S('whoosh_down', 23.3, -17), S('heavy', 24.0, -7), S('whoosh', 24.65, -15),
     K(26.0, -13, 0), K(26.5, -13, 1), K(27.0, -11, 2), K(27.5, -12, 0), S('heavy', 28.0, -8), S('whoosh_down', 29.3, -17), S('heavy', 30.0, -7), S('whoosh', 30.65, -15), S('click', 31.45, -17), K(31.5, -11, 1), K(32.0, -12, 2), S('heavy', 33.0, -8), S('whoosh_down', 34.3, -17), S('heavy', 35.0, -7), S('whoosh', 35.65, -15),
     S('whoosh_down', 39.3, -17), S('heavy', 40.0, -7), S('riser', 41.0, -15, align='end'), S('impact', 41.0, -5), S('heavy', 41.0, -4), K(42.0, -12, 0)]
json.dump(dict(duration=46, music=dict(file='music/music.wav', start=15.0, gain=-3, fade_in=.05, fade_out=2.2), sfx=C), open(H + '/cues.json', 'w'), indent=1)
subprocess.run([sys.executable, SK + '/mix.py', H + '/cues.json', H + '/mix.wav'], check=True)
