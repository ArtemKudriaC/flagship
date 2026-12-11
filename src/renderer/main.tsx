import { createRoot } from 'react-dom/client'
import './base.css'
import './tokens.css'
import './shell/shell.css'
import './ui'
import { App } from './App'
import { connect, exposeForTests } from './store'

if ((window as unknown as { flagship?: { native?: boolean } }).flagship && navigator.userAgent.includes('Mac')) {
  const fl = (window as unknown as { flagship: { e2e?: boolean } }).flagship
  if (!fl.e2e) document.documentElement.classList.add('native-lights')
}

createRoot(document.getElementById('root')!).render(<App />)
exposeForTests()
connect()
