'use client';
import { useState } from 'react';
export function Copy({ text }: { text: string }) {
  const [ok, set] = useState(false);
  return <button type="button" className="copy" onClick={async () => { try { await navigator.clipboard.writeText(text); set(true); setTimeout(() => set(false), 1800); } catch { /* the text can still be selected */ } }}><span aria-live="polite">{ok ? 'Copied' : 'Copy'}</span></button>;
}
