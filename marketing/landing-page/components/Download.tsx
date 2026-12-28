'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PLATFORM, type Build, type Os } from '@/lib/platforms';

const EVENT = 'tabiya-download';
/** The visitor's system. The page is static, so it starts as Mac and corrects itself once loaded. */
function useOs(): Os {
  const [os, set] = useState<Os>('mac');
  useEffect(() => { const u = navigator.userAgent; if (/Windows/.test(u)) set('windows'); else if (/Linux|X11/.test(u) && !/Android/.test(u)) set('linux'); }, []);
  return os;
}
const pick = (builds: Build[], os: Os) => builds.find(b => b.os === os)!;
const reveal = () => document.getElementById('source')?.closest('details')?.setAttribute('open', '');
/** A plain link to the file. With scripts, the click also shows the install steps. Without a file it leads to the build instructions. */
function Link({ b, className, id, children }: { b: Build; className?: string; id?: string; children: ReactNode }) {
  return b.url
    ? <a id={id} className={className} href={b.url} download onClick={() => dispatchEvent(new CustomEvent(EVENT, { detail: b.os }))}>{children}</a>
    : <a id={id} className={className} href="#source" onClick={reveal}>{children}</a>;
}
export function HeaderDownload({ builds }: { builds: Build[] }) { return <Link b={pick(builds, useOs())} className="btn small">Download</Link>; }
export function Get({ builds, id }: { builds: Build[]; id?: string }) {
  const b = pick(builds, useOs());
  return <Link b={b} id={id} className="btn"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M4 20h16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>{b.url ? 'Download' : 'Build it'} for {PLATFORM[b.os].name}</Link>;
}
export function Facts({ builds }: { builds: Build[] }) {
  const b = pick(builds, useOs()), p = PLATFORM[b.os];
  return <div className="facts"><p>Free. {b.version ? `Version ${b.version}, ${b.size}.` : b.url ? '' : 'No installer yet: for now you build it from source.'} {p.needs}.</p>
    <p className="also">Also for {builds.filter(x => x !== b).map((x, i) => <span key={x.os}>{i ? ' and ' : ''}<Link b={x}>{PLATFORM[x.os].name}</Link></span>)}.</p></div>;
}
const List = ({ os }: { os: Os }) => <ol className="steps">{PLATFORM[os].steps.map(s => <li key={s.b}><b>{s.b}</b> {s.t}</li>)}</ol>;
export function Steps({ builds }: { builds: Build[] }) { const b = pick(builds, useOs()); return b.url ? <List os={b.os} /> : null; }
export function InstallDialog({ builds }: { builds: Build[] }) {
  const d = useRef<HTMLDialogElement>(null);
  const [os, setOs] = useState<Os>('mac');
  useEffect(() => { const open = (e: Event) => { setOs((e as CustomEvent<Os>).detail); if (!d.current?.open) d.current?.showModal(); }; addEventListener(EVENT, open); return () => removeEventListener(EVENT, open); }, []);
  return (
    <dialog ref={d} className="install" aria-labelledby="install-h" onClick={e => { if (e.target === d.current) d.current?.close(); }}>
      <div>
        <h2 id="install-h">Your download is starting.</h2><List os={os} />
        <div className="install-foot"><button className="btn" onClick={() => d.current?.close()}>Got it</button><a href={pick(builds, os).url ?? '#source'} download>Download didn’t start?</a></div>
      </div>
    </dialog>
  );
}
