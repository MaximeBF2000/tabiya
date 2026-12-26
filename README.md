# Tabiya

An offline chess trainer for macOS (Apple silicon). Rust and Tauri behind, React in front, with Stockfish 19 and the Maia networks.

The first start downloads about 405 MB (see below). After that the network is used only when you import games from Lichess or Chess.com (your username is sent, nothing else) and for the Ollama chat, which runs on your Mac by default.

## Run it

```bash
npm install
```

```bash
npm run tauri dev
```

Build the app (`src-tauri/target/release/bundle/macos/Tabiya.app`):

```bash
npm run app
```

The build is signed ad hoc. It opens normally on the Mac that built it. On another Mac, Gatekeeper blocks it until it is signed with a Developer ID and notarised.

Your data is one file: `~/Library/Application Support/com.tabiya.trainer/tabiya.sqlite`. Set `TABIYA_DATA` to another folder to run the app on separate data.

## First start

The app is small and downloads what it needs the first time it opens, into `~/Library/Application Support/com.tabiya.trainer/assets`:

| What | From | Download |
|---|---|---|
| Stockfish 19 | Stockfish's GitHub release | 82 MB |
| Maia networks | the maia-chess repository | 12 MB |
| Puzzles, sorted into a database on your Mac | the Lichess puzzle dump | 311 MB |

Stockfish and the networks are checked against known checksums. Closing the app is safe: it carries on where it stopped. Delete the `assets` folder to fetch everything again; your games are in a different file. `TABIYA_ASSETS` points the app, the bridge, the tools and the tests at another folder.

A fresh clone builds without any extra files. The opening explorer (11 MB) is in git and in the app, because rebuilding it takes over 2 GB of downloads.

## Swap the AI model

Only the written chat uses a language model, through Ollama. Everything else works without one.

| What | Environment variable | Default |
|---|---|---|
| Model | `TABIYA_LLM_MODEL` | `qwen4:35b-a3b-nvfp4` |
| Server | `TABIYA_LLM_URL` | `http://localhost:11434` |

Order of precedence: environment variable, then the choice in Settings, then the default.

```bash
TABIYA_LLM_MODEL=qwen3.5:4b src-tauri/target/release/bundle/macos/Tabiya.app/Contents/MacOS/tabiya
```

Apps opened from Finder or the Dock do not see variables from your shell profile. Use Settings there, or run `launchctl setenv TABIYA_LLM_MODEL <model>` and reopen the app.

## How it fits together

| Part | File |
|---|---|
| Command dispatch shared by the app and the dev bridge | `src-tauri/src/lib.rs` |
| Stockfish processes, cancellation | `engine.rs` |
| Bot strength and styles | `bots.rs` |
| Maia networks (what people play at each rating) | `maia.rs` |
| Explanations | `coach.rs`, `board.rs` |
| Game review | `review.rs` |
| Ratings, puzzles, spaced repetition | `db.rs` |
| First-start downloads | `setup.rs` |
| Game import (Lichess, Chess.com) | `import.rs` |
| Opening explorer | `explorer.rs` |
| Tutor: your play against your peers | `tutor.rs` |
| Ollama chat | `llm.rs` |
| Pages | `src/pages` |
| "Show me why" animations | `src/lib/demo.ts` |
| Typed moves | `src/lib/keymove.ts` |
| Puzzle path worlds | `src/lib/path.ts` |
| Bots, opening lines, endgames, famous games | `src/data` |

## Development

- UI in a normal browser: `npm run bridge` in one terminal, `npm run dev` in another, then open http://localhost:1420. The bridge is a dev example and is not in the app.
- Unit tests: `cargo test --release --lib` in `src-tauri`. The Maia test is skipped until the networks have been downloaded.
- `scripts/check_content.py` checks every opening line and endgame goal with Stockfish (bridge running).
- `src-tauri/target/release/examples/strength` measures bots against real games (`human`, `bots`), against each other (`duel`) and how human their moves are (`odd`). Build it with `cargo build --release --examples`; the usage is at the top of the file.
- `scripts/build_explorer.sh` rebuilds the opening explorer and the Tutor's peer figures (about 2 GB of downloads).

## How strong the bots are

Bot ratings, and your own playing rating, aim at the **Chess.com rapid** scale.

A bot asks the Maia networks how likely a player of its level is to choose each move, then a shallow Stockfish search says how much each move costs. The level decides how much the cost counts, and the style nudges the choice. The settings were fitted so that bots go wrong about as often as real Lichess rapid players, with ratings converted by the ChessGoals table, and checked against the published Lichess ratings of the Maia bots. Nothing was played on Chess.com, so treat a rating as accurate to roughly 150 points. Above about 2400 there was little human data to compare with.

## Where the figures come from

- **Explorer, players:** the first 1.5 GB of the November 2026 Lichess rated games, bullet left out.
- **Explorer, masters:** Lichess broadcast games where both players are rated 2200 or more.
- **Tutor peers:** the games in that player sample that Lichess had already analysed. People choose which games to analyse, so this is not a random sample. Chess.com ratings and ratings earned in Tabiya are converted to the Lichess scale with the [ChessGoals comparison](https://chessgoals.com/rating-comparison/) (July 2026).
- **Famous positions:** the moves were checked for legality, not against a published source.

## Licences

Stockfish, Chessground and the [Maia networks](https://github.com/CSSLab/maia-chess) are GPL-3.0, so Tabiya is GPL-3.0-or-later. Puzzles, opening names, explorer and peer figures come from the Lichess open database (CC0). Piece sets: Colin Burnett, Armando Hernandez Marroquin, Alexis Luengas.
