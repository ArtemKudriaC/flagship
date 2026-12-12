import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { UpdateState } from '../shared/updates'

ipcRenderer.on('flagship-port', (e) => {
  window.postMessage('flagship-port', '*', e.ports)
})

ipcRenderer.on('flagship-data-down', () => {
  window.postMessage('flagship-data-down', '*')
})

contextBridge.exposeInMainWorld('flagship', {
  ready: () => ipcRenderer.send('flagship-ready'),
  pathOf: (file: File): string => webUtils.getPathForFile(file),
  chooseFolder: (): Promise<string | null> => ipcRenderer.invoke('flagship-choose-folder'),
  updates: {
    state: (): Promise<UpdateState> => ipcRenderer.invoke('flagship-updates-state'),
    check: (): Promise<UpdateState> => ipcRenderer.invoke('flagship-updates-check'),
    install: (): Promise<UpdateState> => ipcRenderer.invoke('flagship-updates-install'),
    onChange: (cb: (s: UpdateState) => void): (() => void) => {
      const h = (_e: unknown, s: UpdateState) => cb(s)
      ipcRenderer.on('flagship-updates-changed', h)
      return () => ipcRenderer.removeListener('flagship-updates-changed', h)
    },
  },
  windowAction: (action: 'close' | 'minimize' | 'zoom'): void => ipcRenderer.send('flagship-window', action),
  e2e: process.argv.includes('--flagship-e2e'),
})
