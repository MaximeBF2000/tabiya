export const FAQ: { q: string; a: string }[] = [
  { q: 'Does Tabiya work offline?', a: 'Yes. The first time it opens it downloads about 405 MB: Stockfish 19, the Maia networks and the puzzles. After that you can play, solve and review with the Wi-Fi off. It only goes online if you import your games from Lichess or Chess.com.' },
  { q: 'Is there a limit on games, puzzles or reviews?', a: 'No. Everything runs on your own computer, so nothing is counted or held back for a paid plan. There are 668,570 puzzles, and the bots never get tired.' },
  { q: 'Do I need an account?', a: 'No. There is nothing to sign up for. Your games, ratings and settings live in one file on your computer.' },
  { q: 'What level is it for?', a: 'The bots go from 300, someone who learned the rules last week, to 3200, which is the engine without a leash. If you are somewhere between your first games and strong club level, you will find an opponent who beats you about half the time.' },
  { q: 'How close are the bot ratings to Chess.com?', a: 'They aim at the Chess.com rapid scale and are accurate to roughly 150 points. The bots were fitted so that they go wrong about as often as real players of that rating. Above about 2400 there was little human data to compare with.' },
  { q: 'Can I review games I played on Lichess or Chess.com?', a: 'Yes. Type your username and Tabiya fetches your games, then reviews them on your computer. Your username is the only thing it sends.' },
  { q: 'Does it use AI?', a: 'The coach’s explanations do not come from a language model: they are worked out from the position and checked with Stockfish. There is also an optional chat where you can ask your own questions. It uses Ollama, by default on your own computer, and everything else works without it.' },
  { q: 'Is it free?', a: 'Yes. The code is public and licensed under GPL-3.0 or later, the same licence as Stockfish.' },
  { q: 'Which computers does it run on?', a: 'Macs with Apple silicon on macOS 13 or later, 64-bit PCs with Windows 10 or later, and 64-bit Linux as recent as Ubuntu 22.04. There is no version for Intel Macs or phones.' },
];
