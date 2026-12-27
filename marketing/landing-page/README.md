# Tabiya landing page

One static page, Next.js App Router. It works alone if you move the folder.

```bash
npm install
npm run dev      # http://localhost:4609
npm run build && npm start
```

## Before going live
1. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SITE_URL` to the real address. Canonical links, the share image, the sitemap and the structured data use it.
2. The Download buttons serve the file in `public/downloads` (15 MB). To serve it from a GitHub release instead, set `NEXT_PUBLIC_DOWNLOAD_URL` and keep the same file in the folder: version, size and checksum are read from it at build time.

**New version of the app:** replace the `.dmg` in `public/downloads`, named `Tabiya-<version>-arm64.dmg`, and build again.

For the owner: the app has only an ad hoc signature and is not notarised by Apple, so macOS stops a downloaded copy at first launch until the user allows it in System Settings, Privacy & Security. The page does not mention it, by decision.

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
