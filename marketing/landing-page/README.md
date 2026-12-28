# Tabiya landing page

One static page, Next.js App Router. It works alone if you move the folder.

```bash
npm install
npm run dev      # http://localhost:4609
npm run build && npm start
```

## Before going live
1. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SITE_URL` to the real address. Canonical links, the share image, the sitemap and the structured data use it.
2. The Download buttons follow the visitor's system and serve the files of the latest published GitHub release. The site looks it up when it is built and again every hour, so a new release needs no new build of the site. GitHub allows 60 lookups an hour from one address; set `GITHUB_TOKEN` if the host shares its address and hits that limit.

For the owner: the app has only an ad hoc signature and is not notarised by Apple, so macOS stops a downloaded copy at first launch until the user allows it in System Settings, Privacy & Security. Windows shows a SmartScreen warning for the same reason. The page does not mention it, by decision.

## What is real
- **The board at the top** is a real puzzle position (Lichess b4VCQ). `lib/moves.json` holds the app's own answer to each of the 39 legal moves, asked once with `tools/moves.mjs`. The page runs no engine and sends nothing.
- **The screenshots** are the app with a fictional player (`../screenshots.mjs`).
- **The 3D pictures** come from the film (`../product-video`).

## Rebuild the pictures
```bash
node ../screenshots.mjs     # needs the app's front end and bridge running, see ../product-video/README.md
node tools/og.mjs           # share image; uses Playwright from ../product-video
```
Flat pieces: Colin Burnett, from the app. Typeface: Schibsted Grotesk, SIL Open Font Licence. `AGENTS.md` is written by Next.js itself.
