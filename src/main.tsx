import { createRoot } from 'react-dom/client'
import '@fontsource-variable/schibsted-grotesk'
import 'chessground/assets/chessground.base.css'
import './styles.css'
import App from './App'
import { isMac } from './lib/os'
document.documentElement.dataset.os = isMac ? 'mac' : 'other'
createRoot(document.getElementById('root')!).render(<App />)
