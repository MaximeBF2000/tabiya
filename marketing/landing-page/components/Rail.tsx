'use client';
import { useEffect, useState } from 'react';
const SQUARES = ['e8', 'e7', 'e6', 'e5', 'e4', 'e3', 'e2'];
export const Pawn = () => <svg viewBox="0 0 40 52" aria-hidden="true"><path d="M20 3a8.6 8.6 0 0 0-5.6 15.1H11a2 2 0 0 0 0 4h4.4c-.5 7.3-3.2 12.2-7.4 17.9h24c-4.2-5.7-6.9-10.6-7.4-17.9H29a2 2 0 0 0 0-4h-3.4A8.6 8.6 0 0 0 20 3z" fill="#f4eedf" /><rect x="5" y="41.5" width="30" height="7" rx="3" fill="#ef5a2c" /></svg>;
const Queen = () => <svg viewBox="0 0 40 52" aria-hidden="true"><path d="M20 2a3.2 3.2 0 0 0-1.7 5.9L15 14l-5.3-4.4a2.8 2.8 0 1 0-2.5 1.3L11.4 22H10a2 2 0 0 0 0 4h3.9c-.4 5.7-2.6 9.5-5.9 14h24c-3.3-4.5-5.5-8.3-5.9-14H30a2 2 0 0 0 0-4h-1.4l4.2-11.1a2.8 2.8 0 1 0-2.5-1.3L25 14l-3.3-6.1A3.2 3.2 0 0 0 20 2z" fill="#f4eedf" /><rect x="5" y="41.5" width="30" height="7" rx="3" fill="#ef5a2c" /></svg>;
/** The pawn from the film walks up the e-file as you scroll. Decoration: hidden from screen readers and on small screens. */
export function Rail() {
  const [at, set] = useState(6);
  useEffect(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-square]')];
    const look = () => { let s = 'e2'; for (const r of rows) if (r.getBoundingClientRect().top < innerHeight * .55) s = r.dataset.square!; set(SQUARES.indexOf(s)); };
    let raf = 0; const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(look); };
    addEventListener('scroll', on, { passive: true }); addEventListener('resize', on); look();
    return () => { removeEventListener('scroll', on); removeEventListener('resize', on); cancelAnimationFrame(raf); };
  }, []);
  return <div className="rail" aria-hidden="true">{SQUARES.map((s, i) => <i key={s} className={i >= at ? 'past' : ''}>{s}</i>)}<b style={{ transform: `translateY(${at * 100}%)` }}><span key={at}>{at === 0 ? <Queen /> : <Pawn />}</span></b></div>;
}
