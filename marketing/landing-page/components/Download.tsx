'use client';
import { useEffect, useRef, type ReactNode } from 'react';

const EVENT = 'tabiya-download';
/** A plain link to the file. With scripts, the click also shows the install steps. */
export function DownloadLink({ href, className, children, id }: { href: string; className?: string; children: ReactNode; id?: string }) {
  return <a id={id} className={className} href={href} download onClick={() => dispatchEvent(new Event(EVENT))}>{children}</a>;
}
export function InstallDialog({ children, href }: { children: ReactNode; href: string }) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => { const open = () => { if (!d.current?.open) d.current?.showModal(); }; addEventListener(EVENT, open); return () => removeEventListener(EVENT, open); }, []);
  return (
    <dialog ref={d} className="install" aria-labelledby="install-h" onClick={e => { if (e.target === d.current) d.current?.close(); }}>
      <div>
        {children}
        <div className="install-foot"><button className="btn" onClick={() => d.current?.close()}>Got it</button><a href={href} download>Download didn’t start?</a></div>
      </div>
    </dialog>
  );
}
