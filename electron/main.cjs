/* ChordLab desktop shell (Electron). Serves the built web UI from a private app:// origin so AudioWorklet,
 * module workers and the neural model load exactly as in a browser, and wires up system-audio loopback capture. */
const { app, BrowserWindow, protocol, session, desktopCapturer, net, Menu, shell, dialog } = require('electron');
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
process.on('unhandledRejection', (e) => fatal('Unexpected error (promise)', e));

const DIST = path.join(__dirname, '..', 'dist');
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1100, minHeight: 700, backgroundColor: '#0c0d10', title: 'ChordLab',
    autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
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
      const title = await win.webContents.executeJavaScript('document.title + " | " + !!document.querySelector("[data-testid=record]")');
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
    return net.fetch(pathToFileURL(file).toString());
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
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
