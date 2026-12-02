/* ChordLab desktop shell (Electron). Serves the built web UI from a private app:// origin so AudioWorklet,
 * module workers and the neural model load exactly as in a browser, and wires up system-audio loopback capture. */
const { app, BrowserWindow, protocol, session, desktopCapturer, net, Menu, shell, dialog, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const logFile = () => path.join(app.getPath('userData'), 'chordlab-log.txt');
function log(msg) { try { fs.appendFileSync(logFile(), `${new Date().toISOString()} ${msg}\n`); } catch { /* ignore */ } }
function fatal(title, err) {
  const text = `${title}\n\n${err && err.stack ? err.stack : String(err)}\n\nLog file: ${logFile()}`;
  log(text);
  try { dialog.showErrorBox('ChordLab — problem', text); } catch { /* ignore */ }
}
process.on('uncaughtException', (e) => fatal('Unexpected error', e));
// background failures (e.g. an update download) are logged, never shown as a popup
process.on('unhandledRejection', (e) => log(`unhandledRejection ${e && e.stack ? e.stack : e}`));

const DIST = path.join(__dirname, '..', 'dist');
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// ---------------------------------------------------------------- auto-update (GitHub Releases)
const REPO = { owner: 'zenovongabor-lab', repo: 'Gym-app' };
let updaterWin = null;
let updaterState = { state: app.isPackaged ? 'idle' : 'dev' };
function sendStatus(s) { updaterState = s; try { updaterWin?.webContents.send('updater:status', s); } catch { /* window gone */ } }
function setupUpdater() {
  const tokenFile = path.join(app.getPath('userData'), 'update-token.txt');
  const readToken = () => { try { return fs.readFileSync(tokenFile, 'utf8').trim(); } catch { return ''; } };
  ipcMain.handle('updater:info', () => ({ version: app.getVersion(), packaged: app.isPackaged, hasToken: !!readToken(), status: updaterState }));
  if (!app.isPackaged) { ipcMain.handle('updater:check', () => {}); ipcMain.handle('updater:install', () => {}); ipcMain.handle('updater:setToken', () => {}); return; }
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: log, warn: log, error: log, debug: () => {} };
  const applyToken = () => {
    const token = readToken();
    if (token) autoUpdater.setFeedURL({ provider: 'github', ...REPO, private: true, token });
  };
  autoUpdater.on('checking-for-update', () => sendStatus({ state: 'checking' }));
  autoUpdater.on('update-available', (i) => sendStatus({ state: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => sendStatus({ state: 'current' }));
  autoUpdater.on('download-progress', (p) => sendStatus({ state: 'downloading', version: updaterState.version, percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => sendStatus({ state: 'ready', version: i.version }));
  autoUpdater.on('error', (e) => {
    const msg = String(e && e.message || e);
    sendStatus({ state: 'error', message: /404|401|403|Not Found|private|token/i.test(msg) ? 'Cannot read releases. The repo is private: paste a read-only access token (File ▸ Updates).' : msg.slice(0, 200) });
  });
  const check = () => { applyToken(); autoUpdater.checkForUpdates().catch((e) => log(`check failed ${e}`)); };
  ipcMain.handle('updater:check', check);
  ipcMain.handle('updater:install', () => { updaterWin?.webContents.send('updater:status', { state: 'installing' }); setImmediate(() => autoUpdater.quitAndInstall(false, true)); });
  ipcMain.handle('updater:setToken', (_e, t) => { fs.writeFileSync(tokenFile, String(t || '').trim()); check(); });
  setTimeout(check, 4000);
  setInterval(check, 30 * 60 * 1000);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1100, minHeight: 700, backgroundColor: '#0c0d10', title: 'ChordLab',
    autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  updaterWin = win;
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => fatal('The window failed to load', `${code} ${desc} ${url}`));
  win.webContents.on('render-process-gone', (_e, d) => fatal('The window crashed', JSON.stringify(d)));
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) log(`[renderer] ${msg}`); });
  win.loadURL('app://chordlab/index.html').catch((e) => fatal('Could not open the app', e));
  if (process.env.CHORDLAB_SELFTEST) {
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('[renderer]', msg); });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const fs = require('node:fs');
      const title = await win.webContents.executeJavaScript('document.title + " | record=" + !!document.querySelector("[data-testid=record]") + " | bridge=" + !!window.chordlabDesktop + " | updatesBtn=" + (document.querySelector("[data-testid=updates]")?.textContent || "none")');
      console.log('SELFTEST', title);
      fs.writeFileSync(process.env.CHORDLAB_SELFTEST, (await win.webContents.capturePage()).toPNG());
      app.quit();
    }, 3500));
  }
}

app.whenReady().then(() => {
  log(`start v${app.getVersion()} electron ${process.versions.electron} ${process.platform}`);
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(DIST, p));
    if (!file.startsWith(DIST)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString()).then((r) => {
      const h = new Headers(r.headers);
      h.set('Cross-Origin-Opener-Policy', 'same-origin');
      h.set('Cross-Origin-Embedder-Policy', 'require-corp');
      h.set('Cross-Origin-Resource-Policy', 'same-origin');
      return new Response(r.body, { status: r.status, headers: h });
    });
  });

  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(['media', 'audioCapture', 'display-capture'].includes(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ['media', 'audioCapture', 'display-capture'].includes(permission));
  // "Capture audio" => whole-system audio loopback (Windows): hear Spotify on your headphones AND analyse it. No picker needed.
  ses.setDisplayMediaRequestHandler(async (_req, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      callback({ video: sources[0], audio: 'loopback' });
    } catch { callback({}); }
  }, { useSystemPicker: false });

  Menu.setApplicationMenu(null);
  setupUpdater();
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
