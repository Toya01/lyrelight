const { app, BrowserWindow, Tray, Menu, screen, nativeImage, clipboard, shell, session, desktopCapturer } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { fetchLyrics, fetchArt } = require('./lyrics');
const { translateLyrics } = require('./translate');
const license = require('./license');

const DEFAULTS = { style: 'constellation', fontSize: 44, position: 'bottom', color: '#ffffff', accent: '#1ed760', overlay: false, font: 'Modern', grain: true, shake: true, shakeIntensity: 35, translate: true, edge: true, edgeColor: 'pink', pinnedStyle: null };
const STYLES = { constellation: 'Constellation (stars)', branches: 'Branches (growing stem)', glow: 'Glow (cover-colour light)', karaoke: 'Karaoke (word fill)', kinetic: 'Kinetic (pop in)', minimal: 'Minimal (one line)', messages: 'Native Design (message thread)' };
const OFFSET_FILE = () => path.join(app.getPath('userData'), 'offsets.json');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');

let rec = null, sysAudio = true; const caps = {};   // active recording: { stream, file }
let win, appWin, tray, settings = { ...DEFAULTS }, offsets = {};
let track = null;       // { key, title, artist, playing, posMs, updated, endMs, lyrics, status }
let ps;

const load = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const save = (f, v) => { try { fs.writeFileSync(f, JSON.stringify(v, null, 2)); } catch {} };

function placeWindow() {
  if (!win || win.isDestroyed()) return;
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  const h = 360;
  const top = settings.position === 'top' ? y + 20 : settings.position === 'center' ? y + (height - h) / 2 : y + height - h - 20;
  win.setBounds({ x: x + Math.round(width * 0.1), y: Math.round(top), width: Math.round(width * 0.8), height: h });
}

// The desktop overlay window is only built when someone turns it on (keeps startup light).
function ensureOverlay() { if (!win || win.isDestroyed()) createWindow(); return win; }
function createWindow() {
  win = new BrowserWindow({
    transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, focusable: false,
    resizable: false, hasShadow: false, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  placeWindow();
  win.once('ready-to-show', () => { if (settings.overlay) win.showInactive(); });
}

function createAppWindow() {
  if (appWin && !appWin.isDestroyed()) { appWin.show(); appWin.focus(); return; }
  appWin = new BrowserWindow({
    width: 1180, height: 760, minWidth: 760, minHeight: 560, backgroundColor: '#000000', title: 'Lyrelight', show: false,
    autoHideMenuBar: true, icon: path.join(__dirname, 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  appWin.setMenuBarVisibility(false);
  wireFs();
  appWin.once('ready-to-show', () => appWin.show());   // no blank white frame while the page loads
  appWin.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { app: '1' } });
  appWin.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F11') { toggleFs(); e.preventDefault(); }
    else if (i.key === 'Escape' && !rec && appWin.isFullScreen()) { appWin.setFullScreen(false); e.preventDefault(); }
  });
}
function wireFs() { appWin.on('enter-full-screen', () => send('fs', true)); appWin.on('leave-full-screen', () => send('fs', false)); }
let licWin;
function openLicense() {
  if (licWin && !licWin.isDestroyed()) { licWin.focus(); return; }
  licWin = new BrowserWindow({
    width: 570, height: 453, parent: appWin && !appWin.isDestroyed() ? appWin : undefined, modal: !!appWin,
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false, backgroundColor: '#0a1420',
    title: 'Lyrelight License', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  licWin.setMenuBarVisibility(false);
  licWin.loadFile(path.join(__dirname, 'renderer', 'license.html'));
}
function toggleFs() { if (appWin && !appWin.isDestroyed()) appWin.setFullScreen(!appWin.isFullScreen()); }

const send = (ch, d) => [win, appWin].forEach((w) => w && !w.isDestroyed() && w.webContents.send(ch, d));
const pushTrack = () => send('track', track && { ...track, offset: 0 });   // lyrics timing is always exact: 0 ms
const pushSettings = () => send('settings', { ...settings, unlocked: license.isUnlocked() });

function setSetting(k, v) { settings[k] = v; save(SETTINGS_FILE(), settings); if (k === 'position') placeWindow(); pushSettings(); buildMenu(); }

function nudge(ms) {
  if (!track) return;
  offsets[track.key] = (offsets[track.key] || 0) + ms;
  save(OFFSET_FILE(), offsets);
  pushTrack(); buildMenu();
}

function buildMenu() {
  const off = track ? offsets[track.key] || 0 : 0;
  const radio = (label, key, val) => ({ label, type: 'radio', checked: settings[key] === val, click: () => setSetting(key, val) });
  const menu = Menu.buildFromTemplate([
    { label: track ? `${track.title} — ${track.artist}` : 'Nothing playing', enabled: false },
    { label: track ? (track.status === 'found' ? 'Lyrics: synced ✓' : track.status === 'loading' ? 'Lyrics: loading…' : 'Lyrics: not found') : '', enabled: false, visible: !!track },
    { type: 'separator' },
    { label: 'Open app window', click: createAppWindow },
    { label: 'Full screen (F11)', click: () => { createAppWindow(); toggleFs(); } },
    { label: 'Desktop overlay', type: 'checkbox', checked: settings.overlay, click: (i) => { setSetting('overlay', i.checked); if (i.checked) ensureOverlay().showInactive(); else if (win && !win.isDestroyed()) win.hide(); } },
    { label: 'Style', submenu: Object.entries(STYLES).map(([k, l]) => radio(l, 'style', k)) },
    { label: 'Size', submenu: [16, 20, 24, 30, 38, 44, 54, 66, 80].map((s) => ({ label: `${s}px`, type: 'radio', checked: settings.fontSize === s, click: () => setSetting('fontSize', s) })) },
    { label: 'Position', submenu: [radio('Top', 'position', 'top'), radio('Center', 'position', 'center'), radio('Bottom', 'position', 'bottom')] },
    { label: 'Accent color', submenu: [['Green', '#1ed760'], ['Pink', '#ff4d8d'], ['Blue', '#4da3ff'], ['Yellow', '#ffd23f'], ['White', '#ffffff']].map(([l, c]) => ({ label: l, type: 'radio', checked: settings.accent === c, click: () => setSetting('accent', c) })) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

// Adds a translated word under each lyric word when the song isn't in English.
function translateTrack() {
  if (!track || !track.lyrics || settings.translate === false || track.translated) return;
  const key = track.key; track.translated = true;
  translateLyrics(track.lyrics, 'en').then(() => { if (track && track.key === key) pushTrack(); }).catch(() => { if (track && track.key === key) track.translated = false; });
}

function startPoller() {
  ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'smtc.ps1').replace('app.asar','app.asar.unpacked')], { windowsHide: true });
  let buf = '';
  ps.stdout.setEncoding('utf8');
  ps.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line) { try { onMedia(JSON.parse(line)); } catch {} }
    }
  });
  ps.on('exit', () => { if (!app.isQuitting) setTimeout(startPoller, 2000); });
}

function onMedia(m) {
  if (m.none || m.error || !m.title) {
    if (track) { track = null; pushTrack(); buildMenu(); }
    return;
  }
  const key = `${m.artist} - ${m.title}`.toLowerCase();
  const isNew = !track || track.key !== key;
  if (isNew) {
    track = { key, title: m.title, artist: m.artist, album: m.album, lyrics: null, status: 'loading' };
    buildMenu();
    fetchArt({ title: m.title, artist: m.artist }).then((art) => { if (track && track.key === key) { track.art = art; pushTrack(); } });
    const durationSec = m.endMs ? Math.round(m.endMs / 1000) : undefined;
    fetchLyrics({ title: m.title, artist: m.artist, album: m.album, durationSec }).then((lyrics) => {
      if (track && track.key === key) { track.lyrics = lyrics; track.status = lyrics ? 'found' : 'missing'; pushTrack(); buildMenu(); translateTrack(); }
    });
  }
  Object.assign(track, { app: m.app, playing: m.playing, posMs: m.posMs, endMs: m.endMs, updated: m.updated, receivedAt: Date.now() });
  pushTrack();
}

const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
app.whenReady().then(() => {
  settings = { ...DEFAULTS, ...load(SETTINGS_FILE(), {}) };
  settings.overlay = false;                                   // lyrics never appear outside the app unless you turn the overlay on from the tray
  if (settings.pinnedStyle && STYLES[settings.pinnedStyle]) settings.style = settings.pinnedStyle;   // a pinned style is what the app opens with
  offsets = load(OFFSET_FILE(), {});
  if (settings.overlay) createWindow();
  createAppWindow();
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 32, height: 32 }));
  tray.setToolTip('Lyrelight');
  tray.on('click', createAppWindow);
  buildMenu();
  const { ipcMain } = require('electron');
  // Screen recording: the app window (plus the system's audio, i.e. the song) is captured by the page itself;
  // main only hands over the window as the capture source and writes the chunks to a file.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, cb) => {
    try {
      if (!appWin || appWin.isDestroyed() || !request.frame || require('electron').webContents.fromFrame(request.frame) !== appWin.webContents) return cb({});
      const src = (await desktopCapturer.getSources({ types: ['window'] })).find((x) => x.id === appWin.getMediaSourceId());
      if (!src) return cb({});
      cb(sysAudio ? { video: src, audio: 'loopback' } : { video: src });
    } catch { cb({}); }
  }, { useSystemPicker: false });
  ipcMain.handle('rec-start', (_e, ext) => {
    if (!license.isUnlocked() || rec) return null;
    let dir = null;
    for (const d of [path.join(app.getPath('downloads'), 'video'), path.join(app.getPath('videos'), 'Lyrelight'), path.join(app.getPath('documents'), 'Lyrelight')]) { try { fs.mkdirSync(d, { recursive: true }); dir = d; break; } catch { /* try the next folder */ } }
    if (!dir) return null;
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const song = (track && track.title ? track.title : 'Lyrelight').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Lyrelight';
    const file = path.join(dir, `${song} - ${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.${ext === 'mp4' ? 'mp4' : 'webm'}`);
    rec = { stream: fs.createWriteStream(file), file };
    if (appWin && !appWin.isDestroyed()) appWin.setTitle('Lyrelight  ● Recording');
    return file;
  });
  // One-app audio (Spotify / Apple Music only): a small PowerShell helper streams that app's sound as raw PCM
  // Each user ('rec' = recording, 'viz' = the border lighting) gets its own helper process
  const stopCap = (who) => { const c = caps[who]; if (c) { try { c.kill(); } catch { /* already gone */ } delete caps[who]; } };
  ipcMain.handle('audio-start', (_e, who, appName) => new Promise((resolve) => {
    if (who !== 'rec' && who !== 'viz') return resolve(false);
    stopCap(who);
    let done = false, pending = Buffer.alloc(0);
    const fin = (ok) => { if (done) return; done = true; if (who === 'rec') sysAudio = !ok; if (!ok) stopCap(who); resolve(ok); };
    const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'loopback.ps1').replace('app.asar','app.asar.unpacked'), '-App', String(appName || 'Spotify')], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    caps[who] = ps;
    ps.stderr.on('data', (d) => { if (/READY/.test(String(d))) fin(true); });
    ps.stdout.on('data', (d) => {
      pending = Buffer.concat([pending, d]); const n = pending.length - (pending.length % 8);   // whole stereo float frames only
      if (n && caps[who] === ps && appWin && !appWin.isDestroyed()) appWin.webContents.send('audio-data', who, pending.subarray(0, n));
      pending = pending.subarray(n);
    });
    ps.on('exit', () => { if (caps[who] === ps) delete caps[who]; fin(false); });
    ps.on('error', () => fin(false));
    setTimeout(() => fin(false), 12000);
  }));
  ipcMain.on('audio-stop', (_e, who) => { stopCap(who); if (who === 'rec') sysAudio = true; });
  app.on('before-quit', () => { stopCap('rec'); stopCap('viz'); });
  ipcMain.on('rec-chunk', (_e, buf) => { if (rec) rec.stream.write(Buffer.from(buf)); });
  ipcMain.handle('rec-stop', () => new Promise((resolve) => {
    if (!rec) return resolve(null);
    const { stream, file } = rec; rec = null;
    if (appWin && !appWin.isDestroyed()) appWin.setTitle('Lyrelight');
    stream.end(() => { shell.showItemInFolder(file); resolve(file); });
  }));
  ipcMain.on('ready', () => { pushSettings(); pushTrack(); });
  ipcMain.on('toggle-fs', toggleFs);
  ipcMain.on('set-setting', (_e, k, v) => { if (!(k in DEFAULTS)) return; setSetting(k, v); if (k === 'overlay') { if (v) ensureOverlay().showInactive(); else if (win && !win.isDestroyed()) win.hide(); } if (k === 'translate' && v) translateTrack(); });
  ipcMain.handle('redeem', async (_e, code) => { const r = await license.redeem(code); if (r.ok) pushSettings(); return r; });
  ipcMain.on('open-license', openLicense);
  ipcMain.on('close-license', () => { if (licWin && !licWin.isDestroyed()) licWin.close(); });
  ipcMain.handle('clipboard-read', () => clipboard.readText());
  ipcMain.handle('get-key', () => { if (!license.BUY_URL) return false; shell.openExternal(license.BUY_URL); return true; });
  ipcMain.on('refresh', () => { track = null; pushTrack(); buildMenu(); });
  screen.on('display-metrics-changed', placeWindow);
  // start reading the media session only once the window has painted, so the PowerShell spawn doesn't compete with first render
  appWin.webContents.once('did-finish-load', () => setTimeout(startPoller, 600));
});
app.on('before-quit', () => { app.isQuitting = true; if (ps) ps.kill(); });
app.on('window-all-closed', (e) => e.preventDefault()); // keep running in tray
app.on('second-instance', createAppWindow);
