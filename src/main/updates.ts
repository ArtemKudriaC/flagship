import { app, autoUpdater, BrowserWindow, ipcMain, net } from 'electron'
import type { UpdateState } from '../shared/updates'

const DEFAULT_FEED = 'https://github.com/ArtemKudriaC/flagship-releases/releases/latest/download/releases.json'
const NEEDS_SIGNED = 'Updates need a signed build'
const FIRST_CHECK_MS = 10_000
const EVERY_MS = 24 * 60 * 60 * 1000
const e2e = process.env.FLAGSHIP_E2E === '1'

let state: UpdateState = { status: 'idle', version: app.getVersion() }

function set(change: Partial<UpdateState>): void {
  state = { ...state, ...change }
  if (state.status !== 'error') delete state.error
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('flagship-updates-changed', state)
}

function failure(e: unknown): void {
  const line = (e instanceof Error ? e.message : String(e)).split('\n')[0].trim()
  const error = /code signature for running application/i.test(line)
    ? NEEDS_SIGNED
    : /did not pass validation/i.test(line)
      ? 'The update failed its signature check'
      : line.slice(0, 140)
  set({ status: 'error', error })
}

function feedUrl(): string {
  return process.env.FLAGSHIP_UPDATE_FEED || DEFAULT_FEED
}

function readNextVersion(): void {
  const req = net.request(feedUrl())
  let body = ''
  req.on('response', (res) => {
    res.on('data', (c) => (body += c))
    res.on('end', () => {
      try {
        const next = JSON.parse(body).currentRelease
        if (typeof next === 'string' && state.status !== 'ready') set({ next })
      } catch {
        return
      }
    })
  })
  req.on('error', () => undefined)
  req.end()
}

export function check(): UpdateState {
  if (['checking', 'available', 'downloading', 'ready'].includes(state.status)) return state
  set({ status: 'checking', next: undefined })
  if (e2e) {
    setTimeout(() => set({ status: 'none' }), 40)
    return state
  }
  if (!app.isPackaged) {
    failure(new Error('code signature for running application'))
    return state
  }
  try {
    autoUpdater.setFeedURL({ url: feedUrl(), serverType: 'json' })
    autoUpdater.checkForUpdates()
  } catch (e) {
    failure(e)
  }
  return state
}

export function install(): UpdateState {
  if (state.status === 'ready') autoUpdater.quitAndInstall()
  return state
}

export function startUpdates(): void {
  const own = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender) !== null
  ipcMain.handle('flagship-updates-state', (e) => (own(e) ? state : null))
  ipcMain.handle('flagship-updates-check', (e) => (own(e) ? check() : null))
  ipcMain.handle('flagship-updates-install', (e) => (own(e) ? install() : null))
  if (e2e || !app.isPackaged) return
  autoUpdater.on('update-available', () => {
    set({ status: 'available' })
    readNextVersion()
    setTimeout(() => state.status === 'available' && set({ status: 'downloading' }), 0)
  })
  autoUpdater.on('update-not-available', () => set({ status: 'none' }))
  autoUpdater.on('update-downloaded', (_e, _notes, name) => set({ status: 'ready', next: name || state.next }))
  autoUpdater.on('error', failure)
  setTimeout(check, FIRST_CHECK_MS).unref()
  setInterval(check, EVERY_MS).unref()
}
