import { app, BrowserWindow, dialog, ipcMain, MessageChannelMain, session, shell, systemPreferences, utilityProcess } from 'electron'
import path from 'node:path'
import { restartDelay } from './restart'
import { startUpdates } from './updates'

const e2e = process.env.FLAGSHIP_E2E === '1'
const quiet = e2e && process.env.FLAGSHIP_E2E_SHOW !== '1'
if (quiet && process.platform === 'darwin') app.dock?.hide()
if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'Flagship-dev'))
if (e2e) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
}
let win: BrowserWindow | null = null
let data: Electron.UtilityProcess | null = null
let quitting = false
let rendererReady = false
const crashes: number[] = []

function notifyDown(): void {
  win?.webContents.send('flagship-data-down')
}

function onDataExit(child: Electron.UtilityProcess): void {
  if (data !== child) return
  data = null
  notifyDown()
  if (quitting) return
  const delay = restartDelay(crashes, Date.now())
  if (delay === null) return
  setTimeout(() => {
    if (!quitting && !data) startData()
  }, delay)
}

function startData(): void {
  const child = utilityProcess.fork(path.join(__dirname, 'data.cjs'), [], {
    serviceName: 'flagship-data',
    env: { ...process.env, FLAGSHIP_SOURCE: process.env.FLAGSHIP_SOURCE ?? (app.isPackaged ? 'squad' : 'fake'), FLAGSHIP_USER_DATA: app.getPath('userData') } as Record<string, string>,
  })
  data = child
  child.on('message', (m) => {
    if (m?.type === 'fatal') {
      console.error('data layer failed:', m.message)
      child.kill()
    }
    if (m?.type === 'open-file') void openFile(m)
  })
  child.once('exit', () => onDataExit(child))
  if (rendererReady) connect()
}

async function openFile(m: { id: number; path: string; mode: 'open' | 'reveal' | 'save' }): Promise<void> {
  const done = (extra: { chosen?: string; error?: string }) => data?.postMessage({ type: 'open-file-done', id: m.id, ...extra })
  if (typeof m.path !== 'string' || !path.isAbsolute(m.path)) return done({ error: 'The path is not absolute' })
  if (m.mode === 'reveal') {
    shell.showItemInFolder(m.path)
    return done({})
  }
  if (m.mode === 'open') {
    const error = await shell.openPath(m.path)
    return done(error ? { error } : {})
  }
  if (!win) return done({ error: 'No window' })
  const r = await dialog.showSaveDialog(win, { defaultPath: path.basename(m.path) })
  done(r.canceled || !r.filePath ? {} : { chosen: r.filePath })
}

function connect(): void {
  if (!win || !data) return
  const { port1, port2 } = new MessageChannelMain()
  data.postMessage({ type: 'port' }, [port1])
  win.webContents.postMessage('flagship-port', null, [port2])
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 760,
    useContentSize: true,
    show: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#fafafa',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: e2e ? ['--flagship-e2e'] : [],
      backgroundThrottling: !quiet,
    },
  })
  if (process.platform === 'darwin') win.setWindowButtonVisibility(false)
  win.once('ready-to-show', () => {
    if (!quiet) return win?.show()
    win?.setOpacity(0)
    win?.setIgnoreMouseEvents(true)
    win?.showInactive()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!e2e && isWebUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !url.startsWith(process.env.ELECTRON_RENDERER_URL ?? 'file://')) e.preventDefault()
  })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  win.on('closed', () => {
    win = null
    rendererReady = false
  })
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (permission !== 'media' || wc !== win?.webContents) return callback(false)
    const audioOnly = !('mediaTypes' in details) || (details.mediaTypes ?? []).every((t) => t === 'audio')
    if (!audioOnly) return callback(false)
    if (e2e || process.platform !== 'darwin') return callback(true)
    void systemPreferences.askForMediaAccess('microphone').then(callback)
  })
  startData()
  ipcMain.on('flagship-ready', (e) => {
    if (!win || e.sender !== win.webContents) return
    rendererReady = true
    if (data) connect()
    else notifyDown()
  })
  ipcMain.on('flagship-window', (e, action: unknown) => {
    const w = win
    if (!w || e.sender !== w.webContents) return
    if (action === 'close') w.close()
    else if (action === 'minimize') w.minimize()
    else if (action === 'zoom') w.setFullScreen(!w.isFullScreen())
  })
  ipcMain.handle('flagship-choose-folder', async (e) => {
    if (!win || e.sender !== win.webContents) return null
    if (e2e) return '~/IdeaProjects/perlina'
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    const home = app.getPath('home')
    return r.filePaths[0].startsWith(home) ? `~${r.filePaths[0].slice(home.length)}` : r.filePaths[0]
  })
  startUpdates()
  createWindow()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())

app.on('before-quit', (e) => {
  if (quitting || !data) return
  quitting = true
  e.preventDefault()
  const done = () => app.exit(0)
  const t = setTimeout(done, 500)
  data.once('message', (m) => {
    if (m?.type === 'quit-ack') {
      clearTimeout(t)
      done()
    }
  })
  data.postMessage({ type: 'quit' })
})
