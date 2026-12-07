// SuperHeat desktop app: main process.
// Serves the SuperHeat interface from the bundled app/ folder, launches desktop
// emulators (PCSX2, Dolphin, Azahar, xemu, Xenia) and looks up box art.
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { spawn, execFile } = require('child_process');
const emuInstall = require('./emu-install');
const system = require('./system');
const emuTune = require('./emu-tune');
const ctr = require('./ctr-tools');

const APP_DIR = path.join(__dirname, 'app');
const SCHEME = 'superheat';

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Keep reading the controller while a desktop emulator covers SuperHeat (for Select + Start to close it).
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-background-timer-throttling');

if (!app.requestSingleInstanceLock()) app.quit();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon'
};

let win = null;

/* ---------- app settings (start with the computer, full screen) ---------- */
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { autostart: false, fullscreen: false };
function loadSettings() {
  try { settings = Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'))); } catch (e) { /* first run */ }
}
function saveSettings() { try { fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2)); } catch (e) { /* ignore */ } }
const linuxAutostartFile = () => path.join(app.getPath('home'), '.config', 'autostart', 'superheat.desktop');
async function applyAutostart(on) {
  if (process.platform === 'linux') {
    const f = linuxAutostartFile();
    if (on) {
      const exe = process.env.APPIMAGE || process.execPath;
      await fsp.mkdir(path.dirname(f), { recursive: true });
      await fsp.writeFile(f, `[Desktop Entry]\nType=Application\nName=SuperHeat\nExec="${exe}" --autostart\nX-GNOME-Autostart-enabled=true\n`);
    } else await fsp.rm(f, { force: true });
  } else {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--autostart'] });
  }
}

function createWindow() {
  win = new BrowserWindow({
    fullscreen: !!settings.fullscreen || system.IS_OS,
    width: 1280, height: 800, minWidth: 900, minHeight: 600,
    backgroundColor: '#061545', title: 'SuperHeat', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon-256.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  win.removeMenu();
  win.loadURL(`${SCHEME}://app/index.html`);

  // Links open in the person's browser, never inside SuperHeat.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${SCHEME}://`)) { e.preventDefault(); if (/^https:\/\//i.test(url)) shell.openExternal(url); }
  });
  // F11 toggles full screen; Ctrl/Cmd+R reloads.
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if ((input.control || input.meta) && input.key.toLowerCase() === 'r') { win.reload(); e.preventDefault(); }
  });
}

app.whenReady().then(() => {
  loadSettings();
  protocol.handle(SCHEME, async (req) => {
    try {
      const u = new URL(req.url);
      let rel = decodeURIComponent(u.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const file = path.normalize(path.join(APP_DIR, rel));
      if (!file.startsWith(APP_DIR)) return new Response('Forbidden', { status: 403 });
      const data = await fsp.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch (e) {
      return new Response('Not found', { status: 404 });
    }
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

/* ---------- file pickers ---------- */
ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

// On macOS a picked .app bundle is turned into the program inside it.
async function resolveExe(p) {
  if (process.platform === 'darwin' && p.endsWith('.app')) {
    try {
      const plist = await fsp.readFile(path.join(p, 'Contents', 'Info.plist'), 'utf8');
      const m = plist.match(/<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/);
      if (m) return path.join(p, 'Contents', 'MacOS', m[1]);
    } catch (e) { /* fall through */ }
    const items = await fsp.readdir(path.join(p, 'Contents', 'MacOS')).catch(() => []);
    if (items.length) return path.join(p, 'Contents', 'MacOS', items[0]);
  }
  return p;
}

ipcMain.handle('pick-emulator', async () => {
  const opts = { properties: ['openFile'] };
  if (process.platform === 'win32') opts.filters = [{ name: 'Programs', extensions: ['exe'] }];
  if (process.platform === 'darwin') opts.defaultPath = '/Applications';
  const r = await dialog.showOpenDialog(win, opts);
  return r.canceled ? null : resolveExe(r.filePaths[0]);
});

/* ---------- scanning a games folder ---------- */
ipcMain.handle('scan', async (_e, dir, exts) => {
  const want = new Set((exts || []).map((x) => String(x).toLowerCase()));
  const out = [];
  async function walk(d, depth) {
    if (depth > 3 || out.length > 5000) return;
    const items = await fsp.readdir(d, { withFileTypes: true }).catch(() => []);
    for (const it of items) {
      if (it.name.startsWith('.')) continue;
      const full = path.join(d, it.name);
      if (it.isDirectory()) await walk(full, depth + 1);
      else if (it.isFile() && want.has(path.extname(it.name).slice(1).toLowerCase())) {
        const st = await fsp.stat(full).catch(() => null);
        out.push({ path: full, name: it.name, size: st ? st.size : 0 });
      }
    }
  }
  await walk(dir, 0);
  return out;
});

/* ---------- finding installed emulators ---------- */
const env = process.env;
const WIN = {
  pcsx2: [`${env.ProgramFiles}\\PCSX2\\pcsx2-qt.exe`, `${env.LOCALAPPDATA}\\Programs\\PCSX2\\pcsx2-qt.exe`, `${env.ProgramFiles}\\PCSX2\\pcsx2.exe`],
  dolphin: [`${env.ProgramFiles}\\Dolphin\\Dolphin.exe`, `${env.ProgramFiles}\\Dolphin-x64\\Dolphin.exe`, `${env.LOCALAPPDATA}\\Programs\\Dolphin\\Dolphin.exe`],
  azahar: [`${env.ProgramFiles}\\Azahar\\azahar.exe`, `${env.LOCALAPPDATA}\\Programs\\Azahar\\azahar.exe`, `${env.LOCALAPPDATA}\\Azahar\\azahar.exe`],
  xemu: [`${env.ProgramFiles}\\xemu\\xemu.exe`, `${env.LOCALAPPDATA}\\Programs\\xemu\\xemu.exe`, `${env.LOCALAPPDATA}\\xemu\\xemu.exe`],
  xenia: [`${env.ProgramFiles}\\Xenia\\xenia_canary.exe`, `${env.LOCALAPPDATA}\\Xenia\\xenia_canary.exe`]
};
const MAC = { pcsx2: 'PCSX2.app', dolphin: 'Dolphin.app', azahar: 'Azahar.app', xemu: 'xemu.app' };
const LINUX_BIN = { pcsx2: ['pcsx2-qt', 'pcsx2'], dolphin: ['dolphin-emu'], azahar: ['azahar'], xemu: ['xemu'] };
const FLATPAK = { pcsx2: 'net.pcsx2.PCSX2', dolphin: 'org.DolphinEmu.dolphin-emu', azahar: 'org.azahar_emu.Azahar', xemu: 'app.xemu.xemu' };

const exists = (p) => fsp.access(p).then(() => true, () => false);
const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 5000 }, (err, stdout) => res(err ? null : String(stdout).trim())));

ipcMain.handle('find-emulator', async (_e, key) => {
  if (process.platform === 'win32') {
    for (const p of WIN[key] || []) if (p && !p.includes('undefined') && await exists(p)) return p;
    return null;
  }
  if (process.platform === 'darwin') {
    if (!MAC[key]) return null;
    for (const base of ['/Applications', path.join(app.getPath('home'), 'Applications')]) {
      const p = path.join(base, MAC[key]);
      if (await exists(p)) return resolveExe(p);
    }
    return null;
  }
  for (const b of LINUX_BIN[key] || []) { const w = await run('which', [b]); if (w) return w; }
  if (FLATPAK[key] && await run('flatpak', ['info', FLATPAK[key]])) return `flatpak:${FLATPAK[key]}`;
  return null;
});

/* ---------- launching and closing desktop emulators ---------- */
const procs = new Map();
let nextId = 1;
ipcMain.handle('launch', async (_e, exe, args) => {
  if (typeof exe !== 'string' || !Array.isArray(args)) throw new Error('Bad launch request');
  let cmd = exe, argv = args.map(String), cwd;
  if (exe.startsWith('flatpak:')) { cmd = 'flatpak'; argv = ['run', exe.slice(8), ...argv]; }
  else { if (!(await exists(exe))) throw new Error('Emulator not found at ' + exe); cwd = path.dirname(exe); }
  const child = spawn(cmd, argv, { cwd, stdio: 'ignore', windowsHide: false });
  const id = nextId++;
  await new Promise((res, rej) => { child.once('spawn', res); child.once('error', rej); });
  procs.set(id, child);
  child.on('exit', (code) => { procs.delete(id); if (win && !win.isDestroyed()) { win.webContents.send('desk-exit', id, code); win.focus(); } });
  return id;
});
// Sets up an emulator so it opens straight into the game, full screen, with SuperHeat's controls.
ipcMain.handle('emu-prepare', async (_e, key, exe, game, opts) => {
  if (typeof key !== 'string' || typeof exe !== 'string' || typeof game !== 'string') throw new Error('Bad request');
  try { return await emuTune.prepare(app, key, exe, game, opts || {}); }
  catch (e) { console.error('emu-prepare', e); return null; }
});
// Closes the emulator the way its own close button would (so it saves), then forces it if it hangs.
ipcMain.handle('kill', async (_e, id) => {
  const child = procs.get(id);
  if (!child) return false;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T'], () => {});
  else child.kill('SIGTERM');
  setTimeout(() => {
    if (!procs.has(id)) return;
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
    else child.kill('SIGKILL');
  }, 6000);
  return true;
});

/* ---------- box art from the libretro thumbnail library (on GitHub) ---------- */
const repoOf = (system) => system.replace(/ - /g, '_-_').replace(/ /g, '_');
const RAW = (system, file) => `https://raw.githubusercontent.com/libretro-thumbnails/${repoOf(system)}/master/Named_Boxarts/${encodeURIComponent(file)}`;
const indexCache = new Map();
const norm = (s) => s.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/^the\s+|,\s*the\b/g, ' ').replace(/[^a-z0-9]+/g, '');
const safe = (n) => n.replace(/[&*/:`<>?\\|"]/g, '_');

async function artIndex(system) {
  if (indexCache.has(system)) return indexCache.get(system);
  const cacheFile = path.join(app.getPath('userData'), 'art-index', encodeURIComponent(system) + '.json');
  try {
    const st = await fsp.stat(cacheFile);
    if (Date.now() - st.mtimeMs < 14 * 864e5) { const list = JSON.parse(await fsp.readFile(cacheFile, 'utf8')); indexCache.set(system, list); return list; }
  } catch (e) { /* no cache yet */ }
  const res = await net.fetch(`https://api.github.com/repos/libretro-thumbnails/${repoOf(system)}/git/trees/master?recursive=1`, { headers: { 'User-Agent': 'SuperHeat', Accept: 'application/vnd.github+json' } });
  if (!res.ok) { indexCache.set(system, null); return null; }
  const data = await res.json();
  const list = (data.tree || []).map((t) => t.path).filter((p) => p.startsWith('Named_Boxarts/') && p.endsWith('.png')).map((p) => p.slice('Named_Boxarts/'.length));
  await fsp.mkdir(path.dirname(cacheFile), { recursive: true });
  await fsp.writeFile(cacheFile, JSON.stringify(list));
  indexCache.set(system, list);
  return list;
}

async function grab(system, file) {
  const res = await net.fetch(RAW(system, file));
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > 200 ? { data: buf.toString('base64'), type: 'image/png' } : null;
}

ipcMain.handle('fetch-art', async (_e, system, name) => {
  try {
    const list = await artIndex(system).catch(() => null);
    if (list && list.length) {
      let pick = list.find((f) => f === safe(name) + '.png');
      if (!pick) {
        const key = norm(name);
        const rank = (f) => (/\(USA/.test(f) ? 0 : /\(World/.test(f) ? 1 : /\(Europe/.test(f) ? 2 : 3);
        pick = list.filter((f) => norm(f.replace(/\.png$/i, '')) === key).sort((a, b) => rank(a) - rank(b))[0];
      }
      return pick ? await grab(system, pick) : null;
    }
    // No index available (offline or rate limited): try the usual file names directly.
    const base = safe(name.replace(/\s*[\[(].*$/, '').trim());
    for (const f of [safe(name), `${base} (USA)`, `${base} (World)`, `${base} (USA, Europe)`, `${base} (Europe)`, base]) {
      const r = await grab(system, f + '.png').catch(() => null);
      if (r) return r;
    }
    return null;
  } catch (e) {
    return null;
  }
});

/* ---------- settings, backups and quitting ---------- */
ipcMain.handle('get-settings', () => settings);
ipcMain.handle('set-settings', async (_e, patch) => {
  if (patch && typeof patch.autostart === 'boolean') { await applyAutostart(patch.autostart); settings.autostart = patch.autostart; }
  if (patch && typeof patch.fullscreen === 'boolean') { settings.fullscreen = patch.fullscreen; if (win) win.setFullScreen(patch.fullscreen); }
  saveSettings();
  return settings;
});
/* ---- updates: SuperHeat checks its own GitHub releases ---- */
const REPO = 'Jamezno99/SuperHeat';
const verParts = (v) => String(v).replace(/^v/i, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
function newer(a, b) { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }
function installKind() {
  if (process.platform === 'win32') return process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'installer';
  if (process.platform === 'darwin') return 'mac';
  if (system.IS_OS) return 'superheatos';
  return process.env.APPIMAGE ? 'appimage' : 'other';
}
const ASSET_FOR = {
  portable: /^SuperHeat-Portable-[\d.]+\.exe$/i,
  installer: /^SuperHeat-Setup-[\d.]+\.exe$/i,
  mac: /^SuperHeat-[\d.]+-mac\.dmg$/i,
  superheatos: /^SuperHeat-[\d.]+-linux-arm64\.deb$/i,
  appimage: process.arch === 'arm64' ? /^SuperHeat-[\d.]+-linux-arm64\.AppImage$/i : /^SuperHeat-[\d.]+-linux-x86_64\.AppImage$/i
};
let lastRelease = null;
ipcMain.handle('update-check', async () => {
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SuperHeat' } });
  if (!r.ok) throw new Error(r.status === 404 ? 'No releases yet' : 'GitHub said ' + r.status);
  const rel = await r.json();
  const kind = installKind(), want = ASSET_FOR[kind];
  const asset = want ? (rel.assets || []).find((a) => want.test(a.name)) : null;
  lastRelease = { tag: rel.tag_name, asset, page: rel.html_url };
  return { current: app.getVersion(), latest: String(rel.tag_name || '').replace(/^v/i, ''), newer: newer(rel.tag_name, app.getVersion()),
    page: rel.html_url, kind, asset: asset ? { name: asset.name, size: asset.size } : null, notes: String(rel.body || '').slice(0, 2000) };
});
ipcMain.handle('update-install', async () => {
  const rel = lastRelease;
  if (!rel || !rel.asset) throw new Error('Check for updates first');
  const kind = installKind(), a = rel.asset;
  const send = (p) => { if (win && !win.isDestroyed()) win.webContents.send('update-progress', p); };
  let dest;
  if (kind === 'portable') dest = path.join(path.dirname(process.env.PORTABLE_EXECUTABLE_FILE), a.name);
  else if (kind === 'appimage') dest = path.join(path.dirname(process.env.APPIMAGE), a.name);
  else if (kind === 'mac') dest = path.join(app.getPath('downloads'), a.name);
  else if (kind === 'superheatos') dest = path.join(os.homedir(), '.cache', 'superheat-updates', a.name);
  else dest = path.join(app.getPath('temp'), 'superheat-update', a.name);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const part = dest + '.download';
  await emuInstall.download(a.browser_download_url, part, net.fetch, (p) => send({ phase: 'downloading', pct: p }));
  const st = await fsp.stat(part);
  if (a.size && st.size !== a.size) { await fsp.rm(part, { force: true }); throw new Error('The download was incomplete. Try again.'); }
  await fsp.rm(dest, { force: true }).catch(() => {});
  await fsp.rename(part, dest);
  send({ phase: 'installing' });
  if (kind === 'mac') { await shell.openPath(dest); return { done: 'opened', file: dest }; }
  if (kind === 'superheatos') {
    // a small root helper installs the .deb; the session restarts SuperHeat when it exits
    await new Promise((res, rej) => execFile('sudo', ['-n', '/usr/local/bin/superheat-update', dest], { timeout: 600000 }, (err, out, e2) => err ? rej(new Error(String(e2 || err.message).trim().split('\n').pop() || 'The update did not install')) : res()));
    setTimeout(() => app.quit(), 600);
    return { done: 'restarting', file: dest };
  }
  if (kind === 'appimage') await fsp.chmod(dest, 0o755);
  // installer: silent install, then the installer starts the new version (--force-run)
  const args = kind === 'installer' ? ['/S', '--updated', '--force-run'] : [];
  const child = spawn(dest, args, { detached: true, stdio: 'ignore' });
  await new Promise((res, rej) => { child.once('spawn', res); child.once('error', () => rej(new Error('Could not start the update'))); });
  child.unref();
  setTimeout(() => app.quit(), 600);
  return { done: 'restarting', file: dest, old: kind === 'portable' ? process.env.PORTABLE_EXECUTABLE_FILE : kind === 'appimage' ? process.env.APPIMAGE : null };
});
ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('save-file', async (_e, data, name, label, ext) => {
  ext = String(ext || '').replace(/[^a-z0-9]/gi, '').slice(0, 10) || 'bin';
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('downloads'), path.basename(String(name || 'download.' + ext))),
    filters: [{ name: String(label || ext).slice(0, 40), extensions: [ext] }]
  });
  if (r.canceled || !r.filePath) return null;
  await fsp.writeFile(r.filePath, Buffer.from(data));
  return r.filePath;
});
ipcMain.handle('save-backup', async (_e, data, name) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), String(name || 'SuperHeat Backup.superheat')),
    filters: [{ name: 'SuperHeat backup', extensions: ['superheat'] }]
  });
  if (r.canceled || !r.filePath) return null;
  await fsp.writeFile(r.filePath, Buffer.from(data));
  return r.filePath;
});
ipcMain.handle('open-backup', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'SuperHeat backup', extensions: ['superheat', 'zip'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const buf = await fsp.readFile(r.filePaths[0]);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});
ipcMain.handle('quit', () => app.quit());

/* ---------- built-in emulator installs ---------- */
const EMU_ROOT = () => path.join(app.getPath('userData'), 'emulators');
system.register(ipcMain, { sevenZip: (() => { try { return require('7zip-bin').path7za.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep); } catch (e) { return '7za'; } })(), send: (p) => { if (win && !win.isDestroyed()) win.webContents.send('emu-progress', 'files', p); } });
const sevenZipPath = () => { try { return require('7zip-bin').path7za.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep); } catch (e) { return '7za'; } };
const installing = new Set();
ipcMain.handle('emu-install', async (_e, key) => {
  if (installing.has(key)) throw new Error('Already installing');
  installing.add(key);
  try {
    return await emuInstall.installEmulator(key, {
      root: EMU_ROOT(), platform: process.platform, arch: process.arch, fetchFn: net.fetch, sevenZip: sevenZipPath(), resolveApp: resolveExe,
      onProgress: (p) => { if (win && !win.isDestroyed()) win.webContents.send('emu-progress', key, p); }
    });
  } finally { installing.delete(key); }
});
ipcMain.handle('emu-remove', async (_e, key) => {
  if (!emuInstall.SOURCES[key]) return false;
  await fsp.rm(path.join(EMU_ROOT(), key), { recursive: true, force: true });
  if (emuInstall.SOURCES[key].flatpak && process.platform === 'linux') execFile('flatpak', ['uninstall', '--user', '-y', emuInstall.SOURCES[key].flatpak], () => {});
  return true;
});
ipcMain.handle('emu-root', () => EMU_ROOT());
ipcMain.handle('rando-install', async () => {
  if (installing.has('upr')) throw new Error('Already installing');
  installing.add('upr');
  try {
    return await emuInstall.installRandomizer({
      root: EMU_ROOT(), platform: process.platform, arch: process.arch, fetchFn: net.fetch, sevenZip: sevenZipPath(),
      onProgress: (p) => { if (win && !win.isDestroyed()) win.webContents.send('emu-progress', 'upr', p); }
    });
  } finally { installing.delete('upr'); }
});
/* ---------- .cxi -> .3ds / .cia ---------- */
const CXI = require('./app/lib/cxi.js');
const cxiSend = (p) => { if (win && !win.isDestroyed()) win.webContents.send('emu-progress', 'cxi', p); };
ipcMain.handle('cxi-pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: '3DS game (.cxi, .cia, .3ds)', extensions: ['cxi', 'cia', '3ds', 'cci'] }] });
  return r.canceled ? [] : r.filePaths;
});
// Works out how to turn a .cxi or a .cia into a .3ds: the card header, and which bytes of the source go where.
async function cardPlan(src) {
  const fh = await fsp.open(src, 'r');
  const read = async (at, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fh.read(b, 0, n, at); return new Uint8Array(b.subarray(0, bytesRead)); };
  try {
    const size = (await fh.stat()).size;
    if (/\.cxi$/i.test(src)) {
      const head = CXI.header(await read(0, 0x600), size);
      return { head, copy: [{ from: 0, size: head.info.size }], kind: 'cxi' };
    }
    const layout = CXI.ciaLayout(await read(0, CXI.CIA_HEAD), size);
    const meta = CXI.ciaContents(layout, await read(layout.tmdOffset, layout.tmdSize));
    const parts = CXI.ciaCheck(meta);
    const heads = [];
    for (const c of parts) heads.push({ index: c.index, h: await read(c.offset, 0x600), size: c.size });
    const head = CXI.build(heads);
    head.info.ciaVersion = meta.versionText;
    return { head, copy: head.parts.map((p) => ({ from: parts.find((c) => c.index === p.index).offset, size: p.size })), kind: 'cia' };
  } finally { await fh.close(); }
}
const CARD_SRC = /\.(cxi|cia|3ds|cci)$/i;
// A .3ds only turns into a .cia (with makerom), so it only needs its game's details.
async function cardInfo(src) {
  const fh = await fsp.open(src, 'r');
  const read = async (at, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fh.read(b, 0, n, at); return new Uint8Array(b.subarray(0, bytesRead)); };
  try {
    const size = (await fh.stat()).size, lay = CXI.cardLayout(await read(0, 0x200), size);
    return { ...CXI.parse(await read(lay.gameOffset, 0x600), lay.gameSize), kind: '3ds', size };
  } finally { await fh.close(); }
}
ipcMain.handle('cxi-info', async (_e, src) => {
  if (typeof src !== 'string' || !CARD_SRC.test(src)) throw new Error('Not a .cxi, .cia or .3ds file');
  if (/\.(3ds|cci)$/i.test(src)) return cardInfo(src);
  const plan = await cardPlan(src);
  return { ...plan.head.info, kind: plan.kind, size: plan.copy.reduce((s, c) => s + c.size, 0) };
});
ipcMain.handle('makerom-state', async () => {
  const dir = path.join(EMU_ROOT(), 'makerom');
  const exe = (await emuInstall.walk(dir, 3).catch(() => [])).find((f) => /^makerom(\.exe)?$/i.test(path.basename(f)));
  return exe || null;
});
ipcMain.handle('makerom-remove', async () => { await fsp.rm(path.join(EMU_ROOT(), 'makerom'), { recursive: true, force: true }); return true; });
let cxiBusy = false;
ipcMain.handle('cxi-convert', async (_e, src, fmt) => {
  if (typeof src !== 'string' || !CARD_SRC.test(src) || !['3ds', 'cia'].includes(fmt)) throw new Error('Bad request');
  if (/\.cia$/i.test(src) && fmt !== '3ds') throw new Error('This file is already a .cia');
  const fromCard = /\.(3ds|cci)$/i.test(src);
  if (fromCard && fmt !== 'cia') throw new Error('This file is already a .3ds');
  if (cxiBusy) throw new Error('Already converting a game');
  cxiBusy = true;
  try {
    const plan = fromCard ? { head: { info: await cardInfo(src) } } : await cardPlan(src), head = plan.head;
    if (fromCard && head.info.encrypted) throw new Error('This .3ds is encrypted. In GodMode9, press A on it and choose "Decrypt file" first, or use GodMode9\'s "Build CIA from file"');
    const base = path.basename(src).replace(CARD_SRC, '');
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(path.dirname(src), base + '.' + fmt),
      filters: [{ name: fmt === 'cia' ? '3DS installable (.cia)' : '3DS card image (.3ds)', extensions: [fmt] }]
    });
    if (r.canceled || !r.filePath) return null;
    const out = r.filePath;
    if (path.resolve(out) === path.resolve(src)) throw new Error('Pick a different file name');
    if (fmt === '3ds') {
      cxiSend({ phase: 'writing', pct: 0 });
      const ws = fs.createWriteStream(out);
      const done = new Promise((res, rej) => { ws.on('finish', res); ws.on('error', rej); });
      ws.write(Buffer.from(head.bytes));
      // Copies each part (the game, then its manual and Download Play data for a .cia) one after another.
      const total = plan.copy.reduce((s, c) => s + c.size, 0);
      let got = 0, last = 0;
      try {
        for (const part of plan.copy) {
          const rs = fs.createReadStream(src, { start: part.from, end: part.from + part.size - 1, highWaterMark: 1 << 22 });
          for await (const c of rs) {
            if (!ws.write(c)) await new Promise((res) => ws.once('drain', res));
            got += c.length; const t = Date.now(); if (t - last > 200) { last = t; cxiSend({ phase: 'writing', pct: got / total }); }
          }
        }
        ws.end();
      } catch (e) { ws.destroy(e); }
      await done;
    } else {
      let exe = null;
      const dir = path.join(EMU_ROOT(), 'makerom');
      exe = (await emuInstall.walk(dir, 3).catch(() => [])).find((f) => /^makerom(\.exe)?$/i.test(path.basename(f)));
      if (!exe) exe = await emuInstall.installMakerom({ root: EMU_ROOT(), platform: process.platform, arch: process.arch, fetchFn: net.fetch, sevenZip: sevenZipPath(), onProgress: (p) => cxiSend({ ...p, tool: true }) });
      cxiSend({ phase: 'building' });
      // makerom reads "file:index:id", so give it the plain file name (a Windows drive letter has a colon too)
      const args = fromCard ? ['-ccitocia', path.basename(src), '-ignoresign', '-o', out]
        : ['-f', 'cia', '-ignoresign', '-target', 'p', '-o', out, '-i', path.basename(src) + ':0:0'];
      await new Promise((res, rej) => execFile(exe, args, { cwd: path.dirname(src), maxBuffer: 1 << 24, windowsHide: true }, (err, so, se) => {
        if (err) { const msg = String(se || so || err.message).split(/\r?\n/).filter((l) => /error|fail|invalid/i.test(l)).slice(-2).join(' ').trim(); rej(new Error(msg || 'makerom could not build the .cia')); }
        else res();
      }));
      if (!(await exists(out))) throw new Error('makerom finished but no .cia was written');
    }
    cxiSend({ phase: 'done' });
    return { out, info: head.info };
  } catch (e) { cxiSend({ phase: 'error' }); throw e; }
  finally { cxiBusy = false; }
});
ipcMain.handle('rando-launch', async (_e, java, jar) => {
  if (typeof java !== 'string' || typeof jar !== 'string' || !/PokeRandoZX\.jar$/i.test(jar)) throw new Error('Bad request');
  if (!(await exists(jar))) throw new Error('Universal Pokémon Randomizer is not installed');
  if (path.isAbsolute(java) && !(await exists(java))) throw new Error('Java not found');
  // the randomizer asks to be started this way (it is what its own launcher does)
  const child = spawn(java, ['-Xmx2048M', '-jar', jar, 'please-use-the-launcher'], { cwd: path.dirname(jar), stdio: 'ignore', detached: true });
  await new Promise((res, rej) => { child.once('spawn', res); child.once('error', () => rej(new Error('Could not start Java'))); });
  child.unref();
  return true;
});
/* ---------- one-click 3DS randomizing and 3DS SD cards ---------- */
const ctrSend = (p) => { if (win && !win.isDestroyed()) win.webContents.send('emu-progress', 'ctr', p); };
const str = (v) => typeof v === 'string' && v.length < 4096;
ipcMain.handle('ctr-pick', async (_e, kind) => {
  const f = { settings: [{ name: 'Randomizer settings (.rnqs)', extensions: ['rnqs'] }], update: [{ name: '3DS game update (.cia)', extensions: ['cia'] }],
    cia: [{ name: '3DS games to install (.cia)', extensions: ['cia'] }] }[kind];
  if (!f) throw new Error('Bad request');
  const r = await dialog.showOpenDialog(win, { properties: kind === 'cia' ? ['openFile', 'multiSelections'] : ['openFile'], filters: f });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('ctr-randomize', async (_e, o) => {
  if (!o || ![o.java, o.jar, o.game, o.settings].every(str) || (o.update && !str(o.update)) || (o.azahar && !str(o.azahar)) || (o.sd && !str(o.sd))) throw new Error('Bad request');
  if (!/PokeRandoZX\.jar$/i.test(o.jar) || !/\.(3ds|cci|cxi|cia)$/i.test(o.game) || (o.update && !/\.cia$/i.test(o.update))) throw new Error('Bad request');
  try {
    return await ctr.randomize3ds({ java: o.java, jar: o.jar, game: o.game, update: o.update || null, settings: o.settings,
      workRoot: path.join(EMU_ROOT(), 'upr'), azahar: o.azahar || null, sd: o.sd || null }, ctrSend);
  } catch (e) { ctrSend({ phase: 'error' }); throw e; }
});
ipcMain.handle('ctr-last', (_e, tid) => (str(tid) ? ctr.lastResult(path.join(EMU_ROOT(), 'upr'), tid) : null));
ipcMain.handle('ctr-log', async (_e, tid) => {
  if (!str(tid) || !/^[0-9A-F]{16}$/i.test(tid)) return '';
  return fsp.readFile(path.join(EMU_ROOT(), 'upr', 'out', tid.toUpperCase() + '.log'), 'utf8').catch(() => '');
});
ipcMain.handle('ctr-mod-state', (_e, exe, tid) => (str(exe) && str(tid) ? ctr.azaharModState(exe, tid) : null));
ipcMain.handle('ctr-mod-toggle', (_e, exe, tid, on) => { if (!str(exe) || !str(tid)) throw new Error('Bad request'); return ctr.azaharModToggle(exe, tid, !!on); });
ipcMain.handle('ctr-titles', (_e, exe, tid) => { if (!str(exe) || !str(tid)) throw new Error('Bad request'); return ctr.azaharTitles(exe, tid); });
ipcMain.handle('ctr-title-remove', (_e, exe, tid, kind) => { if (!str(exe) || !str(tid)) throw new Error('Bad request'); return ctr.azaharRemoveTitle(exe, tid, kind); });
ipcMain.handle('ctr-title-add', (_e, exe, tid, cia) => { if (![exe, tid, cia].every(str)) throw new Error('Bad request'); return ctr.azaharAddTitle(exe, tid, cia, CXI); });
ipcMain.handle('sd-list', () => ctr.sdList());
ipcMain.handle('sd-patching', (_e, root, on) => { if (!str(root)) throw new Error('Bad request'); return ctr.sdSetPatching(root, !!on); });
ipcMain.handle('sd-title-toggle', (_e, root, tid, on) => { if (!str(root) || !str(tid)) throw new Error('Bad request'); return ctr.sdToggleTitle(root, tid, !!on); });
ipcMain.handle('sd-title-remove', (_e, root, tid) => { if (!str(root) || !str(tid)) throw new Error('Bad request'); return ctr.sdRemoveTitle(root, tid); });
ipcMain.handle('sd-title-send', async (_e, root, tid) => {
  if (!str(root) || !str(tid)) throw new Error('Bad request');
  const last = await ctr.lastResult(path.join(EMU_ROOT(), 'upr'), tid);
  if (!last) throw new Error('Randomize this game first');
  try { await ctr.sdInstallTitle(root, last.folder, tid, (p) => ctrSend({ phase: 'sd', pct: p })); ctrSend({ phase: 'done' }); }
  catch (e) { ctrSend({ phase: 'error' }); throw e; }
  return ctr.sdInfo(root);
});
ipcMain.handle('sd-cias', async (_e, root, files) => {
  if (!str(root) || !Array.isArray(files) || !files.every(str)) throw new Error('Bad request');
  try { const r = await ctr.sdCopyCias(root, files, (p, name) => ctrSend({ phase: 'cia', pct: p, name })); ctrSend({ phase: 'done' }); return r; }
  catch (e) { ctrSend({ phase: 'error' }); throw e; }
});
ipcMain.handle('sd-cia-remove', (_e, root, name) => { if (!str(root)) throw new Error('Bad request'); return ctr.sdRemoveCia(root, name); });
ipcMain.handle('rando-remove', async () => {
  await fsp.rm(path.join(EMU_ROOT(), 'upr'), { recursive: true, force: true });
  await fsp.rm(path.join(EMU_ROOT(), 'java'), { recursive: true, force: true });
  return true;
});
