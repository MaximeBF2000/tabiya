export type Os = 'mac' | 'windows' | 'linux';
export interface Build { os: Os; url: string | null; version: string | null; size: string | null }
const START = { b: 'Launch', t: 'Tabiya. The first start fetches the engine and the puzzles, about 405 MB, once.' };
export const PLATFORM: Record<Os, { name: string; needs: string; steps: { b: string; t: string }[] }> = {
  mac: { name: 'Mac', needs: 'Apple silicon, macOS 13 or later', steps: [{ b: 'Open', t: 'the file you downloaded.' }, { b: 'Drag', t: 'Tabiya onto the Applications folder.' }, START] },
  windows: { name: 'Windows', needs: '64-bit Windows 10 or later', steps: [{ b: 'Run', t: 'the installer you downloaded.' }, START] },
  linux: { name: 'Linux', needs: '64-bit, Ubuntu 22.04 or as recent', steps: [{ b: 'Allow', t: 'the file to run: chmod +x Tabiya-*.AppImage' }, START] },
};
