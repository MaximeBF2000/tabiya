import { getDownloads } from '@/lib/download';
import { FAQ } from '@/lib/faq';
import { DESCRIPTION, REPO, SITE } from '@/lib/site';
export const dynamic = 'force-static';
export const revalidate = 3600;
export async function GET() {
  const { files } = await getDownloads();
  return new Response(`# Tabiya

> ${DESCRIPTION}

- Platforms: macOS 13 or later on Apple silicon, 64-bit Windows 10 or later, 64-bit Linux (Ubuntu 22.04 or as recent)
- Size: a small installer, plus about 405 MB downloaded on first start
- Price: free, GPL-3.0-or-later
${files.map(f => `- [${f.file}](${f.url})`).join('\n')}
- Systems without a file above: build from source, see the README
- [Home page](${SITE}/)
- [Source code](${REPO})

## What it does
- Coached games: a warning before a serious mistake, the reason in words, and the line acted out on the board.
- 14 opponents from 300 to 3200 with their own styles, built on the Maia networks and Stockfish 19. Also a custom bot and a coach that adapts to your level.
- Game review: every move explained, evaluation graph, autoplay, retry your mistakes. Imports from Lichess and Chess.com.
- 668,570 puzzles from Lichess, matched to your rating, with spaced repetition and a 12-world path.
- Tutor: compares your play with players of a rating you choose and says what to work on.
- 14 openings, 16 endgames, 22 famous positions, an opening explorer and free analysis.

## Limits
- Bot ratings aim at Chess.com rapid and are accurate to roughly 150 points.
- The written chat needs Ollama. Everything else works without a language model.
- No Intel Mac or mobile version.

## Questions
${FAQ.map(f => `### ${f.q}\n${f.a}`).join('\n\n')}
`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
