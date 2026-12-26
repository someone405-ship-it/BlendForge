// BlendForge desktop shell (Electron) — original wrapper that serves the
// BlendForge web build over a local loopback server and opens it in a
// native window. No remote content is loaded at startup.
let app = null, BrowserWindow = null, shell = null;
try {
  ({ app, BrowserWindow, shell } = require('electron'));
} catch { app = null; }
const fs = require('fs');
const path = require('path');
const { startServer } = require('./serve');

let win = null;
let httpHandle = null;

function resolveDistDir() {
  const packaged = path.join(__dirname, 'dist');
  if (fs.existsSync(path.join(packaged, 'index.html'))) return packaged;
  return path.join(__dirname, '..', 'dist'); // dev layout: repo-root build
}

async function createWindow() {
  httpHandle = await startServer(resolveDistDir());
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'BlendForge',
    autoHideMenuBar: true,
    backgroundColor: '#0d1017',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(httpHandle.url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(httpHandle.url)) { e.preventDefault(); shell.openExternal(url); }
  });
  win.on('closed', () => { win = null; });
  await win.loadURL(httpHandle.url);
}

if (app && BrowserWindow) {
  app.whenReady().then(createWindow).catch(err => { console.error(err); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => { if (!win) createWindow().catch(() => {}); });
}

module.exports = { startServer, resolveDistDir };
