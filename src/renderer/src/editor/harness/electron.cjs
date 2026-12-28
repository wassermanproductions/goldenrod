/* Loads the editor harness in the app's own Chromium without showing a window. Used by tests/e2e/editor.spec.ts. */
const { app, BrowserWindow } = require('electron')
app.setPath('userData', process.env.HARNESS_DATA)
app.dock?.hide()
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 1200, height: 1000, webPreferences: { offscreen: true, backgroundThrottling: false } })
  w.webContents.setFrameRate(60)
  void w.loadURL(process.env.HARNESS_URL)
})
app.on('window-all-closed', () => app.quit())
