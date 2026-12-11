import { contextBridge, ipcRenderer } from 'electron'

ipcRenderer.on('flagship-port', (e) => {
  window.postMessage('flagship-port', '*', e.ports)
})

contextBridge.exposeInMainWorld('flagship', {
  ready: () => ipcRenderer.send('flagship-ready'),
  e2e: process.argv.includes('--flagship-e2e'),
})
