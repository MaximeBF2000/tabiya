import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
export const metadata: Metadata = { title: 'Page not found | Tabiya', robots: { index: false } };
export default function NotFound() {
  return <main className="lost"><div><h1>Illegal move.</h1><p>There is no page on this square.</p><Link className="btn" href="/">Take it back</Link></div><Image src="/img/pawn.webp" alt="A white pawn with an orange base, on its starting square" width={900} height={1080} sizes="(min-width: 900px) 45vw, 90vw" priority /></main>;
}
