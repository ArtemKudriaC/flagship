import { contextBridge, ipcRenderer } from 'electron'

ipcRenderer.on('flagship-port', (e) => {
  window.postMessage('flagship-port', '*', e.ports)
})

contextBridge.exposeInMainWorld('flagship', {
  ready: () => ipcRenderer.send('flagship-ready'),
  chooseFolder: (): Promise<string | null> => ipcRenderer.invoke('flagship-choose-folder'),
  e2e: process.argv.includes('--flagship-e2e'),
})
