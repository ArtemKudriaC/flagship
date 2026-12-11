import { createRoot } from 'react-dom/client'
import './base.css'
import './tokens.css'
import './shell/shell.css'
import './ui'
import { App } from './App'
import { connect, exposeForTests } from './store'

window.addEventListener('blur', () => document.documentElement.classList.add('window-blurred'))
window.addEventListener('focus', () => document.documentElement.classList.remove('window-blurred'))

createRoot(document.getElementById('root')!).render(<App />)
exposeForTests()
connect()
