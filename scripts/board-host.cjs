const { app, BrowserWindow } = require('electron')

app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, show: false, webPreferences: { sandbox: false } })
  w.loadURL('about:blank')
})
app.on('window-all-closed', () => app.quit())
