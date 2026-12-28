import Image from 'next/image';
import { Copy } from '@/components/Copy';
import { Facts, Get, HeaderDownload, InstallDialog, Steps } from '@/components/Download';
import { Film } from '@/components/Film';
import { Position } from '@/components/Position';
import { Rail } from '@/components/Rail';
import { getDownloads, type File } from '@/lib/download';
import { FAQ } from '@/lib/faq';
import { DESCRIPTION, FILM, REPO, SITE } from '@/lib/site';

const BOTS: [string, number, string, string, number][] = [
  ['Pip', 300, 'Learned the rules last week', 'P', 152], ['Nora', 500, 'Hides behind a wall of pawns', 'P', 196], ['Milo', 700, 'Wants the four-move checkmate', 'N', 28], ['Greta', 900, 'Counts pawns in her sleep', 'R', 340], ['Oskar', 1100, 'Every pawn is a battering ram', 'N', 12],
  ['Ines', 1250, 'Good pieces, good squares', 'B', 222], ['Rafa', 1400, 'A pawn is a small price', 'K', 36], ['Wren', 1550, 'Nothing up either sleeve', 'N', 288], ['Boris', 1700, 'Come and break me', 'R', 208], ['Hana', 1850, 'Trade queens, then we talk', 'K', 172],
  ['Sasha', 2000, 'Open Sicilians or nothing', 'Q', 354], ['Theo', 2200, 'Wins without raising his voice', 'B', 236], ['Vera', 2500, 'Sacrifices that actually work', 'Q', 318], ['Atlas', 3200, 'The engine, unmasked', 'K', 260],
];
const BUILD = `git clone ${REPO}.git\ncd tabiya\nnpm install\nnpm run app`;
const GitHub = () => <svg viewBox="0 0 16 16" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.71 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.77-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.01.08-2.11 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.91.08 2.11.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.19c0 .21.15.46.55.38A8 8 0 0 0 8 0z" /></svg>;
const Shot = ({ src, alt, sizes = '(min-width: 1100px) 760px, 94vw' }: { src: string; alt: string; sizes?: string }) => <figure className="shot"><Image src={`/img/${src}.webp`} alt={alt} width={2560} height={1600} sizes={sizes} /></figure>;

const jsonLd = (files: File[]) => ({ '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebSite', '@id': `${SITE}/#site`, url: `${SITE}/`, name: 'Tabiya', description: DESCRIPTION, inLanguage: 'en' },
  { '@type': 'SoftwareApplication', '@id': `${SITE}/#app`, name: 'Tabiya', description: DESCRIPTION, url: `${SITE}/`, applicationCategory: 'GameApplication', applicationSubCategory: 'Chess trainer', operatingSystem: 'macOS 13 or later (Apple silicon), Windows 10 or later, Linux', softwareVersion: files[0]?.version, downloadUrl: files.map(f => f.url), installUrl: `${SITE}/#get`, license: 'https://www.gnu.org/licenses/gpl-3.0.html', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, image: `${SITE}/og.jpg`, screenshot: [`${SITE}/img/fork.webp`, `${SITE}/img/review.webp`, `${SITE}/img/tutor.webp`], sameAs: REPO },
  { '@type': 'VideoObject', '@id': `${SITE}/#film`, name: FILM.name, description: FILM.description, thumbnailUrl: `${SITE}/img/film-poster.jpg`, uploadDate: FILM.uploadDate, duration: FILM.duration, contentUrl: `${SITE}/media/tabiya-film.mp4` },
  { '@type': 'FAQPage', '@id': `${SITE}/#faq`, mainEntity: FAQ.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
] });

export const revalidate = 3600;
export default async function Page() {
  const { files, builds } = await getDownloads();
  return (
    <>
      <a className="skip" href="#main">Skip to the content</a>
      <header className="top">
        <a className="brand" href="#main" aria-label="Tabiya, top of the page"><img src="/icon.svg" width={34} height={34} alt="" />Tabiya</a>
        <nav aria-label="Sections"><a href="#film">Film</a><a href="#coach">Coach</a><a href="#bots">Opponents</a><a href="#questions">Questions</a></nav>
        <a className="gh" href={REPO} aria-label="Tabiya on GitHub" title="Source on GitHub"><GitHub /></a>
        <HeaderDownload builds={builds} />
      </header>
      <Rail />
      <main id="main">
        <section className="hero" data-square="e2">
          <div className="pitch">
            <h1>The chess coach that shows you why.</h1>
            <p>Tabiya stops you before a blunder, explains it in plain words, then plays it out on the board. It lives on your computer, works offline and has no account.</p>
            <div className="cta"><Get builds={builds} /><a className="more" href="#film">Watch the film</a></div>
            <Facts builds={builds} />
          </div>
          <Position />
        </section>

        <section className="number">
          <Image src="/img/fork3d.webp" alt="A black knight on a chessboard attacking the white queen and king at once, both circled in red" width={1920} height={1080} sizes="100vw" />
          <div><h2>“−9.0” never taught anyone anything.</h2><p>You take the bishop, you lose the queen, the engine shows a number. Next week you do it again. What you needed was a sentence: that knight was covering c2, and from there it hits everything.</p></div>
        </section>

        <section className="film" id="film">
          <h2>One lost queen, and how to earn it back.</h2>
          <Film><Image src="/img/film-poster.jpg" alt="A white pawn with an orange base on a chessboard, and the words: Tabiya shows you why." width={1920} height={1080} sizes="(min-width: 1300px) 1200px, 94vw" /></Film>
        </section>

        <section className="coach" id="coach" data-square="e3">
          <div className="words"><h2>It asks “are you sure?” while you can still take it back.</h2>
            <p>In a coached game, a serious mistake doesn’t go through. The reply waits, and you read what the move allows. Press the button and the board acts it out: the fork, the pin, the defender you just moved away.</p>
            <p>Then take it back, or play it anyway. It’s your game.</p></div>
          <Shot src="fork" alt="Tabiya warning about a queen move: Hold on, are you sure? The board shows the knight fork with red arrows to the rook, king and queen" />
        </section>

        <section className="bots" id="bots" data-square="e4">
          <div className="words"><h2>Opponents who go wrong the way people do.</h2>
            <p>Each one asks the Maia networks, trained on human games, what a player of its rating would choose. Stockfish only says how much it would cost. So the weak ones miss what beginners miss, and the strong ones make you earn it.</p></div>
          <ol>{BOTS.map(([n, e, t, p, h]) => <li key={n} style={{ '--h': h } as React.CSSProperties}><i><img src={`/pieces/w${p}.svg`} width={45} height={45} alt="" loading="lazy" /></i><b>{n}</b><span>{e}</span><em>{t}</em></li>)}</ol>
          <p className="note">Ratings aim at Chess.com rapid, give or take 150 points. You can also build your own bot, or play the Coach, who adjusts to you as the game goes.</p>
        </section>

        <section className="review" data-square="e5">
          <Shot src="review" alt="Reviewing a game in Tabiya: the move Qe1+ is marked brilliant, a sound sacrifice, with the reasons listed beside the board and an evaluation graph above" sizes="(min-width: 1100px) 860px, 94vw" />
          <div className="words"><h2>Go back through any game, one plain sentence per move.</h2>
            <p>Press Autoplay and lean back. It stops at the moments that decided the game. Then try your own mistakes again until you find the better move.</p>
            <p>Played it on Lichess or Chess.com? Type your username and it’s here too.</p></div>
        </section>

        <section className="puzzles" data-square="e6">
          <div className="words"><h2>668,570 puzzles. The next one is at your level.</h2>
            <p>Solve it and Tabiya tells you why it works. Miss it and it comes back, again and again, at longer and longer gaps. Your own blunders turn into puzzles too.</p></div>
          <Shot src="puzzle" alt="A solved smothered mate puzzle in Tabiya, with an explanation of the queen sacrifice and the final knight move" />
        </section>

        <section className="tutor" data-square="e7">
          <div className="words"><h2>Find out what to fix first.</h2><p>The Tutor puts your openings, middlegames, endgames and blunders next to those of players with the rating you want. It picks the weakest and gives you something to do about it.</p></div>
          <Shot src="tutor" alt="The Tutor page comparing a player with 2300-rated players: opening, middlegame and blunders are listed as things to work on" sizes="(min-width: 1300px) 1100px, 94vw" />
          <dl><div><dt>14 openings</dt><dd>Learn the ideas, then play the moves from memory.</dd></div><div><dt>16 endgames</dt><dd>Win them, or hold them, against Stockfish.</dd></div><div><dt>22 famous positions</dt><dd>Sit down where Morphy, Fischer or Kasparov sat.</dd></div><div><dt>An opening explorer</dt><dd>What everyday players choose, and what masters choose.</dd></div><div><dt>Typed moves</dt><dd>Type Nf3 and it’s played. No mouse needed.</dd></div><div><dt>A chat, if you want one</dt><dd>Ask the coach your own questions, with Ollama.</dd></div></dl>
        </section>

        <section className="offline">
          <h2>Offline and unlimited.</h2>
          <div><p>Play as many games, solve as many puzzles and review as many mistakes as you like. No daily limit, no paid tier, no connection needed: the engine, the bots and the puzzles all run on your own computer.</p>
            <p>The internet is only for the first start, which downloads all that once, and for importing your games from Lichess or Chess.com if you want them. Your own games stay in one file on your computer.</p></div>
        </section>

        <section className="get" id="get" data-square="e8">
          <div className="inner"><h2>Your pawn is waiting on e2.</h2><Get id="download" builds={builds} /><Facts builds={builds} /><Steps builds={builds} />
            <details className="build"><summary>Build it from source</summary><p id="source">The same commands work on macOS, Windows and Linux. You need Rust, Node and <a href="https://v2.tauri.app/start/prerequisites/">Tauri’s libraries for your system</a>.</p><div className="code"><Copy text={BUILD} /><pre tabIndex={0} aria-label="Build commands"><code>{BUILD}</code></pre></div>{files.filter(f => f.sha256).map(f => <p key={f.file} className="sum">SHA-256 of <a href={f.url}>{f.file}</a>: <code>{f.sha256}</code></p>)}</details></div>
          <Image src="/img/queen.webp" alt="A white queen with an orange base: the pawn has reached the last row" width={1300} height={1080} sizes="(min-width: 900px) 60vw, 100vw" />
        </section>

        <section className="faq" id="questions"><h2>Before you ask</h2><div>{FAQ.map(f => <details key={f.q}><summary><h3>{f.q}</h3></summary><p>{f.a}</p></details>)}</div></section>
      </main>
      <footer><p>Tabiya: in chess, the position where the opening ends and your own thinking begins.</p><nav aria-label="Footer"><a href="#film">Film</a><a href="#questions">Questions</a><a href={REPO}>Source on GitHub</a></nav><p className="credits">Built on Stockfish, the Maia networks, Chessground and the Lichess open database. Pieces by Colin Burnett. The player in the screenshots is fictional.</p></footer>
      <InstallDialog builds={builds} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(files)).replace(/</g, '\\u003c') }} />
    </>
  );
}
