# Tabiya

[![Tabiya launch video](marketing/product-video/tabiya-preview.webp)](marketing/product-video/tabiya-launch.mp4)

<p align="center"><a href="https://github.com/MaximeBF2000/tabiya/raw/master/marketing/product-video/tabiya-launch.mp4">Download the full video with sound</a></p>

A chess trainer for macOS, Windows and Linux that shows you why. It warns you before a blunder, explains it in plain words and acts it out on the board.

![A coached game: the queen took a bishop, and Tabiya shows the knight fork that wins it](docs/screenshots/fork.png)

It works offline and without limits, has no account, and keeps your games in one file on your computer.

## Why

An engine tells you the move was a blunder and that you are now at −9.0. It doesn't tell you what you missed. Tabiya checks every move with Stockfish 19, then says what the number means: which piece you left alone, which fork you allowed, and what to play instead.

## What it does

| | |
| --- | --- |
| **Coached games** | A serious mistake doesn't go through. You read why, press **Show the fork** to see it played out, then take it back or play it anyway. |
| **14 opponents** | From Pip (300) to Atlas (3200), each with a style. They choose moves the way people of their rating do, thanks to the Maia networks. Or build your own bot, or play the Coach, who adapts to you. |
| **Game review** | One sentence per move, accuracy, an evaluation graph, autoplay that stops at the key moments, and a retry of your own mistakes. |
| **Import** | Fetch your games from Lichess or Chess.com by username. |
| **668,570 puzzles** | Matched to your rating and explained once solved. Missed ones come back later. Also a 12-world path, Rush and Survival. |
| **Tutor** | Compares your play with people of a rating you choose and says what to work on. |
| **Openings and endgames** | 14 openings to learn and replay from memory, 16 endgames to win or hold against Stockfish. |
| **Famous positions** | 22 moments from famous games to play from. |
| **Analysis** | A free board with an opening explorer: what everyday players choose, and what masters choose. |
| **The rest** | Typed moves (`Nf3`), a dark theme, and an optional chat with a local language model through Ollama. |

## Screenshots

| | |
| --- | --- |
| ![Coach warning](docs/screenshots/warning.png)<br>**Hold on.** The warning, before the move counts. | ![Game review](docs/screenshots/review.png)<br>**Review.** Why each move was good or bad. |
| ![Opponents](docs/screenshots/play.png)<br>**Opponents.** Pick someone at your level. | ![Solved puzzle](docs/screenshots/puzzle.png)<br>**Puzzles.** Solved, then explained. |
| ![Tutor](docs/screenshots/tutor.png)<br>**Tutor.** What to fix first. | ![Progress](docs/screenshots/progress.png)<br>**Progress.** Your ratings over time. |
| ![Openings](docs/screenshots/openings.png)<br>**Openings.** The ideas, then the moves. | ![Endgames](docs/screenshots/endgames.png)<br>**Endgames.** Win them or hold them. |
| ![Famous positions](docs/screenshots/masters.png)<br>**Famous positions.** Take over from a master. | ![Dark theme](docs/screenshots/dark.png)<br>**Dark theme.** Follows your system. |

These are screenshots of the real app with a fictional player.

## Requirements

| System | Needs |
| --- | --- |
| macOS | 13 or later, Apple silicon |
| Windows | 10 or later, 64-bit |
| Linux | 64-bit x86 or ARM, Ubuntu 22.04 or as recent (WebKitGTK 4.1) |

The first start downloads about 405 MB (see below). After that the network is used only when you import games from Lichess or Chess.com (your username is sent, nothing else) and for the Ollama chat, which runs on your computer by default.

## Run it

Tabiya is Rust and Tauri behind, React in front. You need Rust, Node and [Tauri's libraries for your system](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
```

```bash
npm run tauri dev
```

Build the app and its installer for the system you are on, into `src-tauri/target/release/bundle` (`.app` and `.dmg`, `.exe`, or `.deb` and `.AppImage`):

```bash
npm run app
```

The builds are not signed with a paid certificate. On another Mac, Gatekeeper blocks the app until you allow it in System Settings; on Windows, SmartScreen asks first.

Your data is one file, `tabiya.sqlite`, in the app's data folder:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/com.tabiya.trainer` |
| Windows | `%APPDATA%\com.tabiya.trainer` |
| Linux | `~/.local/share/com.tabiya.trainer` |

Set `TABIYA_DATA` to another folder to run the app on separate data.

## First start

The app is small and downloads what it needs the first time it opens, into `assets` in that data folder:

| What | From | Download |
|---|---|---|
| Stockfish 19 | Stockfish's GitHub release | 82 MB |
| Maia networks | the maia-chess repository | 12 MB |
| Puzzles, sorted into a database on your computer | the Lichess puzzle dump | 311 MB |

Stockfish and the networks are checked against known checksums. Closing the app is safe: it carries on where it stopped. Delete the `assets` folder to fetch everything again; your games are in a different file. `TABIYA_ASSETS` points the app, the bridge, the tools and the tests at another folder.

A fresh clone builds without any extra files. The opening explorer (11 MB) is in git and in the app, because rebuilding it takes over 2 GB of downloads.

## Swap the AI model

Only the written chat uses a language model, through Ollama. Everything else works without one.

| What | Environment variable | Default |
|---|---|---|
| Model | `TABIYA_LLM_MODEL` | `qwen4:35b-a3b-nvfp4` on a Mac, `qwen4:35b-a3b-q4_K_M` elsewhere |
| Server | `TABIYA_LLM_URL` | `http://localhost:11434` |

Order of precedence: environment variable, then the choice in Settings, then the default.

```bash
TABIYA_LLM_MODEL=qwen3.5:4b src-tauri/target/release/bundle/macos/Tabiya.app/Contents/MacOS/tabiya
```

On a Mac, apps opened from Finder or the Dock do not see variables from your shell profile. Use Settings there, or run `launchctl setenv TABIYA_LLM_MODEL <model>` and reopen the app.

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

## Releases

`.github/workflows/build.yml` tests and builds the installers on macOS, Windows and Linux. Start it by hand from the Actions tab, or push a tag that matches the version in `src-tauri/tauri.conf.json`:

```bash
git tag v1.4.0 && git push origin v1.4.0
```

A tag also publishes a GitHub release with the installers, once every system has passed. The website offers them within the hour.

## How strong the bots are

Bot ratings, and your own playing rating, aim at the **Chess.com rapid** scale.

A bot asks the Maia networks how likely a player of its level is to choose each move, then a shallow Stockfish search says how much each move costs. The level decides how much the cost counts, and the style nudges the choice. The settings were fitted so that bots go wrong about as often as real Lichess rapid players, with ratings converted by the ChessGoals table, and checked against the published Lichess ratings of the Maia bots. Nothing was played on Chess.com, so treat a rating as accurate to roughly 150 points. Above about 2400 there was little human data to compare with.

## Where the figures come from

- **Explorer, players:** the first 1.5 GB of the November 2026 Lichess rated games, bullet left out.
- **Explorer, masters:** Lichess broadcast games where both players are rated 2200 or more.
- **Tutor peers:** the games in that player sample that Lichess had already analysed. People choose which games to analyse, so this is not a random sample. Chess.com ratings and ratings earned in Tabiya are converted to the Lichess scale with the [ChessGoals comparison](https://chessgoals.com/rating-comparison/) (July 2026).
- **Famous positions:** the moves were checked for legality, not against a published source.

## Marketing

- `marketing/product-video`: the launch film and everything needed to rebuild it.
- `marketing/landing-page`: the website, a static Next.js page.
- `marketing/screenshots.mjs`: takes the screenshots above.

## Licences

Stockfish, Chessground and the [Maia networks](https://github.com/CSSLab/maia-chess) are GPL-3.0, so Tabiya is GPL-3.0-or-later. Puzzles, opening names, explorer and peer figures come from the Lichess open database (CC0). Piece sets: Colin Burnett, Armando Hernandez Marroquin, Alexis Luengas.
