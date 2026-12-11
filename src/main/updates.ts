import { app, autoUpdater, BrowserWindow, ipcMain, net } from 'electron'
import type { UpdateState } from '../shared/updates'
import { feedUrl, isNewerVersion } from './feed'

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

const feed = (): string => feedUrl(process.env, app.isPackaged)

function readFeed(): Promise<string | null> {
  return new Promise((resolve) => {
    const req = net.request(feed())
    let body = ''
    req.on('response', (res) => {
      res.on('data', (c) => (body += c))
      res.on('end', () => {
        try {
          const next = JSON.parse(body).currentRelease
          resolve(typeof next === 'string' ? next : null)
        } catch {
          resolve(null)
        }
      })
      res.on('error', () => resolve(null))
    })
    req.on('error', () => resolve(null))
    req.end()
  })
}

function readNextVersion(): void {
  void readFeed().then((next) => {
    if (next && state.status !== 'ready') set({ next })
  })
}

async function checkFeed(): Promise<void> {
  const next = await readFeed()
  if (next === null) return failure(new Error('The update feed could not be read'))
  if (!isNewerVersion(app.getVersion(), next)) return set({ status: 'none' })
  try {
    autoUpdater.setFeedURL({ url: feed(), serverType: 'json' })
    autoUpdater.checkForUpdates()
  } catch (e) {
    failure(e)
  }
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
  void checkFeed()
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
