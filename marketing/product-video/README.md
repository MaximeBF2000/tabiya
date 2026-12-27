# Tabiya launch film

`tabiya-launch.mp4`, 46 s, 1920x1080, 30 fps, with sound. Also here: `tabiya-web.mp4` (9 MB, used by the landing page), `tabiya-preview.webp` (silent, for the README) and `poster.jpg`. The idea is in `storyboard.md`.

## What is real
- Every interface shot is Tabiya itself, filmed headless: its own front end talking to its own Rust code, Stockfish, Maia networks and puzzles. The coach's words, the review and the tutor's figures are what the app answered.
- The player is fictional. `seed.mjs` fills an empty data folder with games between the app's bots, reviewed by the app, and with puzzle attempts.
- The 3D game is Lichess puzzle b4VCQ. The queen really is lost to that fork.
- Shown faster than in life: waiting for the opponent, and some of the app's own animations.

## Rebuild
Use a separate data folder, never your own. From the repository root, in three terminals:
```bash
TABIYA_DATA=/tmp/tabiya-film npm run bridge      # the app's Rust side, on 1421
npx vite                                         # the app's front end, on 1420
cd marketing/product-video && npm install && node seed.mjs /tmp/tabiya-film/tabiya.sqlite
```
Then, in `marketing/product-video`:
```bash
node film-ui.mjs coach bots review path puzzle tutor   # films the app into captures/
bash blender/render.sh blender/frames                  # 3D frames (Blender) and blender/track.json
python3 audio/make.py                                  # sound effects, cues and mix
node render.mjs scene.js tabiya-launch.mp4 --blur 6 --workers 2 --crf 17 --audio audio/mix.wav
```
`audio/music.sh` makes new music candidates; the one used is `audio/music/music.wav`. `scene.js` holds the edit: times, words and camera.

## Assets
- App icon and interface: this repository. Flat pieces in the interface: Colin Burnett. The 3D pieces are modelled in `blender/board.py`.
- Typeface: Schibsted Grotesk, SIL Open Font Licence.
- Music: generated locally with ACE-Step 1.5, instrumental. Sound effects: synthesised in `audio/make.py`.
