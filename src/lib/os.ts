/** Shortcuts use Command on a Mac and Ctrl everywhere else. */
export const isMac = /Mac/.test(navigator.platform)
export const mod = (e: KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey && !e.altKey) // AltGr reports Ctrl+Alt on Windows
export const keys = (k: string) => (isMac ? `⌘${k}` : `Ctrl+${k}`)
