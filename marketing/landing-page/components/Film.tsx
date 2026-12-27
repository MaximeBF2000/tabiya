'use client';
import { useRef, useState, type ReactNode } from 'react';
export function Film({ children }: { children: ReactNode }) {
  const v = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const play = () => { setOn(true); requestAnimationFrame(() => { v.current?.focus(); v.current?.play().catch(() => {}); }); };
  return (
    <div className="film-frame">
      <video ref={v} src="/media/tabiya-film.mp4" width={1920} height={1080} preload="none" controls playsInline hidden={!on} aria-label="Tabiya launch film" />
      {!on && <button type="button" onClick={play} aria-label="Play the film, 46 seconds, with sound">{children}<span><svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M8 4.5v15L20 12z" /></svg>Play the film <em>46 s, with sound</em></span></button>}
    </div>
  );
}
