// Copies the installers of the last build to `release`, under the names the website expects.
// node scripts/collect.mjs linux-x64
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
const root = path.join(import.meta.dirname, '..'), target = process.argv[2]
if (!/^(macos|windows|linux)-(x64|arm64)$/.test(target ?? '')) throw new Error('Say which build this is, for example linux-x64')
const { version } = JSON.parse(readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
const from = path.join(root, 'src-tauri/target/release/bundle'), to = path.join(root, 'release')
mkdirSync(to, { recursive: true })
let n = 0
for (const [folder, ext] of [['dmg', '.dmg'], ['nsis', '.exe'], ['deb', '.deb'], ['appimage', '.AppImage']]) {
  const dir = path.join(from, folder); if (!existsSync(dir)) continue
  const f = readdirSync(dir).find((x) => x.endsWith(ext) && x.includes(version)); if (!f) continue
  const name = `Tabiya-${version}-${target}${ext}`; cpSync(path.join(dir, f), path.join(to, name)); console.log(name); n++
}
if (!n) throw new Error(`No installer of version ${version} in ${from}`)
