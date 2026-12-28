import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { DESCRIPTION, SITE, TITLE } from '@/lib/site';
import './globals.css';

const sans = localFont({ src: '../fonts/schibsted.woff2', weight: '400 900', variable: '--sans', display: 'swap', adjustFontFallback: 'Arial' });
const og = { url: '/og.jpg', width: 1200, height: 630, alt: 'A white chess pawn with an orange base on a teal board, next to the words: The chess coach that shows you why.' };
export const metadata: Metadata = {
  metadataBase: new URL(SITE), title: TITLE, description: DESCRIPTION, applicationName: 'Tabiya',
  keywords: ['offline chess trainer', 'chess trainer Mac', 'chess trainer Windows', 'chess trainer Linux', 'chess coach app', 'unlimited chess puzzles', 'chess game review', 'offline Stockfish app', 'Maia chess bots'],
  alternates: { canonical: '/' },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-video-preview': -1, 'max-snippet': -1 } },
  openGraph: { type: 'website', url: '/', siteName: 'Tabiya', locale: 'en_US', title: TITLE, description: DESCRIPTION, images: [og] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [og] },
  icons: { icon: [{ url: '/favicon.ico', sizes: '48x48' }, { url: '/icon.svg', type: 'image/svg+xml' }], apple: '/apple-icon.png' },
  category: 'games',
};
export const viewport: Viewport = { themeColor: '#15343e', width: 'device-width', initialScale: 1 };
export default function Root({ children }: { children: ReactNode }) { return <html lang="en" className={sans.variable}><body>{children}</body></html>; }
