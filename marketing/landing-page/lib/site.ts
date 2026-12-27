export const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:4609').replace(/\/$/, '');
export const REPO = 'https://github.com/MaximeBF2000/tabiya';
export const TITLE = 'Tabiya: an offline chess trainer and coach for Mac';
export const DESCRIPTION =
  'A chess coach for your Mac that stops you before a blunder, explains it in plain words and plays it out on the board. Offline, free, with no account.';
export const FILM = {
  name: 'Tabiya launch film',
  description:
    'White takes a free bishop and loses the queen to a knight fork. The same position opens in Tabiya, which warns before the move and acts out the fork. A pawn then walks up the board, one square for each part of the app, and becomes a queen.',
  uploadDate: '2026-12-27T09:00:00+01:00', duration: 'PT46S', seconds: 46,
};
