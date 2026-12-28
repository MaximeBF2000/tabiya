import type { Build, Os } from './platforms';
import { REPO } from './site';

/** The files people download: the installers attached to the latest published GitHub release. */
export interface File { file: string; url: string; version: string; bytes: number; sha256: string }
const NAME = /^Tabiya-([\d.]+)-(?:macos|windows|linux)-(?:x64|arm64)\.(?:dmg|exe|deb|AppImage)$/;
type Asset = { name: string; browser_download_url: string; size: number; digest: string | null };

/** Looked up again every hour (`revalidate` in the page), so a new release needs no new build of the site. */
export async function getDownloads(): Promise<{ files: File[]; builds: Build[] }> {
  let files: File[] = [], page: string | null = null;
  try {
    const token = process.env.GITHUB_TOKEN;
    const r = await fetch(`${REPO.replace('github.com', 'api.github.com/repos')}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', ...(token && { Authorization: `Bearer ${token}` }) }, next: { revalidate: 3600 }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok && r.status !== 404) throw new Error(`GitHub answered ${r.status}`); // 404: nothing published yet
    const assets: Asset[] = r.ok ? (await r.json()).assets : [];
    files = assets.filter(a => NAME.test(a.name)).map(a => ({ file: a.name, url: a.browser_download_url, version: a.name.match(NAME)![1], bytes: a.size, sha256: a.digest?.replace('sha256:', '') ?? '' }));
  } catch (e) {
    // On a live site, failing keeps the last good page. A first build has none, so its buttons open the release page.
    if (process.env.NEXT_PHASE !== 'phase-production-build' && process.env.NODE_ENV === 'production') throw e;
    console.warn('Could not read the GitHub release, so the buttons open the release page.', e);
    page = `${REPO}/releases/latest`;
  }
  const build = (os: Os, end: string): Build => { const f = files.find(x => x.file.endsWith(end)); return { os, url: f?.url ?? page, version: f?.version ?? null, size: f ? `${(f.bytes / 1e6).toFixed(1)} MB` : null }; };
  return { files, builds: [build('mac', '.dmg'), build('windows', 'x64.exe'), build('linux', 'x64.AppImage')] };
}
