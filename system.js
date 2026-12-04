// SuperHeat desktop app: the System screen.
// Wi-Fi (NetworkManager), Bluetooth (BlueZ), sound (PipeWire), power and Firefox are for SuperHeat OS
// on a Raspberry Pi. The file manager works in the desktop app on every computer.
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { execFile, spawn } = require('child_process');

const IS_OS = fs.existsSync('/etc/superheat-os');

function sh(cmd, args, timeout = 20000) {
  return new Promise((res, rej) => execFile(cmd, args, { timeout, maxBuffer: 1 << 22 }, (err, out, errOut) => {
    if (err) { const m = String(errOut || out || err.message).trim().split(/\r?\n/).pop(); rej(new Error(m || err.message)); } else res(String(out));
  }));
}

/* ---------- parsing (pure, tested separately) ---------- */
// nmcli -t uses ':' between fields and '\:' inside values
function splitTerse(line) {
  const out = []; let cur = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && i + 1 < line.length) { cur += line[++i]; continue; }
    if (c === ':') { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur); return out;
}
function parseWifiList(text) {
  const seen = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const [inUse, ssid, signal, security] = splitTerse(line);
    if (!ssid) continue;
    const n = { ssid, signal: +signal || 0, secure: !!(security && security !== '--'), active: inUse === '*' };
    const o = seen.get(ssid);
    if (!o || n.active || (!o.active && n.signal > o.signal)) seen.set(ssid, n);
  }
  return [...seen.values()].sort((a, b) => (b.active - a.active) || (b.signal - a.signal));
}
function parseBtDevices(text) {
  const out = [];
  for (const line of text.split('\n')) { const m = line.match(/^Device\s+([0-9A-F:]{17})\s+(.*)$/i); if (m) out.push({ mac: m[1].toUpperCase(), name: m[2].trim() }); }
  return out;
}
function parseBtInfo(text) {
  const get = (k) => { const m = text.match(new RegExp('^\\s*' + k + ':\\s*(.*)$', 'mi')); return m ? m[1].trim() : ''; };
  const icon = get('Icon');
  const kind = /audio|headset|headphone|speaker/i.test(icon) ? 'audio' : /input-gaming|joystick|gamepad/i.test(icon) ? 'controller'
    : /keyboard/i.test(icon) ? 'keyboard' : /mouse|tablet/i.test(icon) ? 'mouse' : /input/i.test(icon) ? 'controller' : 'other';
  return { name: get('Alias') || get('Name'), paired: get('Paired') === 'yes', connected: get('Connected') === 'yes', trusted: get('Trusted') === 'yes', icon, kind };
}
function parseVolume(text) { const m = String(text).match(/Volume:\s*([\d.]+)(\s*\[MUTED\])?/); return m ? { level: Math.round(+m[1] * 100), muted: !!m[2] } : null; }

/* ---------- Bluetooth: one interactive bluetoothctl session for pairing (it needs an agent) ---------- */
function btSession(cmds, { until, timeout = 30000 } = {}) {
  return new Promise((resolve) => {
    const p = spawn('bluetoothctl', [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '', done = false;
    const finish = (ok) => { if (done) return; done = true; try { p.stdin.write('quit\n'); } catch (e) {} setTimeout(() => { try { p.kill(); } catch (e) {} }, 500); resolve({ ok, log: buf.replace(/\x1b\[[0-9;]*m/g, '') }); };
    p.stdout.on('data', (d) => { buf += d; if (until && until.test(buf.replace(/\x1b\[[0-9;]*m/g, ''))) finish(true); });
    p.on('error', () => finish(false)); p.on('exit', () => finish(!until));
    setTimeout(() => finish(false), timeout);
    let i = 0; const next = () => { if (done || i >= cmds.length) return; p.stdin.write(cmds[i++] + '\n'); setTimeout(next, 400); }; next();
  });
}

/* ---------- files: limited to the home folder and removable drives ---------- */
function roots() {
  const home = os.homedir(), r = [{ name: 'Home', path: home }];
  for (const n of ['Downloads', 'Documents', 'Desktop']) { const p = path.join(home, n); if (fs.existsSync(p)) r.push({ name: n, path: p }); }
  if (process.platform === 'linux') {
    for (const base of [path.join('/media', os.userInfo().username), '/media', '/mnt']) {
      try { for (const d of fs.readdirSync(base, { withFileTypes: true })) if (d.isDirectory()) { const p = path.join(base, d.name); if (!r.some((x) => x.path === p) && fs.readdirSync(p).length) r.push({ name: d.name, path: p, drive: true }); } } catch (e) {}
    }
  } else if (process.platform === 'win32') {
    for (const L of 'DEFGHIJKLMNOPQRSTUVWXYZ') { const p = L + ':\\'; try { fs.accessSync(p); r.push({ name: L + ': drive', path: p, drive: true }); } catch (e) {} }
  } else if (process.platform === 'darwin') {
    try { for (const d of fs.readdirSync('/Volumes')) if (d !== 'Macintosh HD') r.push({ name: d, path: path.join('/Volumes', d), drive: true }); } catch (e) {}
  }
  return r;
}
function allowed(p) {
  if (typeof p !== 'string' || !p) return false;
  const real = path.resolve(p);
  return roots().some((r) => { const rel = path.relative(r.path, real); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); });
}
function must(p) { if (!allowed(p)) throw new Error('SuperHeat can only change files in your home folder and on USB drives'); return path.resolve(p); }
async function uniqueName(dir, name) {
  let n = name, i = 2; const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  while (fs.existsSync(path.join(dir, n))) n = `${base} (${i++})${ext}`;
  return path.join(dir, n);
}

function register(ipcMain, { sevenZip, send }) {
  ipcMain.on('sys-is-os', (e) => { e.returnValue = IS_OS; });
  ipcMain.handle('sys-info', async () => {
    const info = { os: IS_OS, platform: process.platform, firefox: false };
    if (IS_OS) info.firefox = fs.existsSync('/usr/bin/firefox') || fs.existsSync('/usr/bin/firefox-esr');
    try { info.version = fs.readFileSync('/etc/superheat-os', 'utf8').trim(); } catch (e) {}
    return info;
  });

  /* Wi-Fi */
  ipcMain.handle('wifi-list', async (_e, rescan) => {
    const radio = (await sh('nmcli', ['radio', 'wifi']).catch(() => 'disabled')).trim();
    if (radio !== 'enabled') return { on: false, nets: [] };
    const out = await sh('nmcli', ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list', '--rescan', rescan ? 'yes' : 'auto']);
    return { on: true, nets: parseWifiList(out) };
  });
  ipcMain.handle('wifi-radio', async (_e, on) => { await sh('nmcli', ['radio', 'wifi', on ? 'on' : 'off']); return true; });
  ipcMain.handle('wifi-connect', async (_e, ssid, pass) => {
    if (typeof ssid !== 'string' || !ssid) throw new Error('Pick a network');
    const args = ['device', 'wifi', 'connect', ssid]; if (pass) args.push('password', String(pass));
    await sh('nmcli', args, 45000); return true;
  });
  ipcMain.handle('wifi-forget', async (_e, ssid) => { await sh('nmcli', ['connection', 'delete', 'id', String(ssid)]); return true; });

  /* Bluetooth */
  ipcMain.handle('bt-list', async () => {
    const powered = /Powered:\s*yes/.test(await sh('bluetoothctl', ['show']).catch(() => ''));
    if (!powered) return { on: false, devices: [] };
    const devs = parseBtDevices(await sh('bluetoothctl', ['devices']).catch(() => ''));
    const out = [];
    for (const d of devs.slice(0, 40)) { const i = parseBtInfo(await sh('bluetoothctl', ['info', d.mac], 5000).catch(() => '')); out.push(Object.assign({ mac: d.mac }, i, { name: i.name || d.name })); }
    return { on: true, devices: out.filter((d) => d.paired || (d.name && !/^([0-9A-F]{2}-){5}[0-9A-F]{2}$/i.test(d.name))) };
  });
  ipcMain.handle('bt-power', async (_e, on) => { await sh('bluetoothctl', ['power', on ? 'on' : 'off']); return true; });
  ipcMain.handle('bt-scan', async (_e, secs) => { await sh('bluetoothctl', ['--timeout', String(Math.min(30, secs || 12)), 'scan', 'on'], 40000).catch(() => {}); return true; });
  ipcMain.handle('bt-pair', async (_e, mac) => {
    if (!/^[0-9A-F:]{17}$/i.test(mac)) throw new Error('Bad device');
    const r = await btSession(['agent NoInputNoOutput', 'default-agent', 'pair ' + mac], { until: /Pairing successful|AlreadyExists|Failed to pair/, timeout: 30000 });
    if (/Failed to pair/.test(r.log) || !r.ok) throw new Error('Pairing didn\'t work. Put the device in pairing mode and try again.');
    await sh('bluetoothctl', ['trust', mac]).catch(() => {});
    await sh('bluetoothctl', ['connect', mac], 20000).catch(() => {});
    return true;
  });
  ipcMain.handle('bt-connect', async (_e, mac, on) => { if (!/^[0-9A-F:]{17}$/i.test(mac)) throw new Error('Bad device'); await sh('bluetoothctl', [on ? 'connect' : 'disconnect', mac], 20000); return true; });
  ipcMain.handle('bt-remove', async (_e, mac) => { if (!/^[0-9A-F:]{17}$/i.test(mac)) throw new Error('Bad device'); await sh('bluetoothctl', ['remove', mac]); return true; });

  /* sound */
  ipcMain.handle('vol-get', async () => parseVolume(await sh('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']).catch(() => '')));
  ipcMain.handle('vol-set', async (_e, level, mute) => {
    if (typeof mute === 'boolean') await sh('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', mute ? '1' : '0']);
    if (typeof level === 'number') await sh('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', (Math.max(0, Math.min(100, level)) / 100).toFixed(2)]);
    return parseVolume(await sh('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']).catch(() => ''));
  });

  /* power and Firefox (SuperHeat OS only) */
  ipcMain.handle('sys-power', async (_e, what) => {
    if (!IS_OS) throw new Error('Only on SuperHeat OS');
    if (!['poweroff', 'reboot'].includes(what)) throw new Error('Bad request');
    await sh('systemctl', [what]); return true;
  });
  ipcMain.handle('firefox-open', async (_e, url) => {
    if (!IS_OS) throw new Error('Only on SuperHeat OS');
    const exe = fs.existsSync('/usr/bin/firefox') ? '/usr/bin/firefox' : '/usr/bin/firefox-esr';
    const args = typeof url === 'string' && /^https?:\/\//i.test(url) ? [url] : [];
    const p = spawn(exe, args, { detached: true, stdio: 'ignore', env: Object.assign({}, process.env, { MOZ_ENABLE_WAYLAND: '1' }) });
    p.unref(); return true;
  });

  /* files */
  ipcMain.handle('fs-roots', async () => roots());
  ipcMain.handle('fs-list', async (_e, dir) => {
    const d = must(dir), items = [];
    for (const ent of await fsp.readdir(d, { withFileTypes: true })) {
      if (ent.name.startsWith('.')) continue;
      const p = path.join(d, ent.name);
      try { const st = await fsp.stat(p); items.push({ name: ent.name, path: p, dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs }); } catch (e) {}
    }
    items.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    const up = path.dirname(d); return { dir: d, up: up !== d && allowed(up) ? up : null, items };
  });
  ipcMain.handle('fs-mkdir', async (_e, dir, name) => { const p = must(path.join(must(dir), String(name).replace(/[\\/:*?"<>|]/g, '_'))); await fsp.mkdir(p); return p; });
  ipcMain.handle('fs-rename', async (_e, p, name) => {
    const src = must(p), dst = must(path.join(path.dirname(src), String(name).replace(/[\\/:*?"<>|]/g, '_')));
    if (fs.existsSync(dst)) throw new Error('Something with that name is already there');
    await fsp.rename(src, dst); return dst;
  });
  ipcMain.handle('fs-delete', async (_e, paths) => {
    for (const p of [].concat(paths)) { const t = must(p); if (roots().some((r) => path.resolve(r.path) === t)) throw new Error("Can't delete a whole drive or your home folder"); await fsp.rm(t, { recursive: true, force: true }); }
    return true;
  });
  ipcMain.handle('fs-copy', async (_e, paths, destDir, move) => {
    const dd = must(destDir);
    for (const p of [].concat(paths)) {
      const src = must(p); if (dd === src || dd.startsWith(src + path.sep)) throw new Error("Can't put a folder inside itself");
      const dst = await uniqueName(dd, path.basename(src));
      if (move) { try { await fsp.rename(src, dst); continue; } catch (e) { /* across drives: copy then delete */ } }
      await fsp.cp(src, dst, { recursive: true, errorOnExist: true });
      if (move) await fsp.rm(src, { recursive: true, force: true });
    }
    return true;
  });
  ipcMain.handle('fs-extract', async (_e, archive, destDir) => {
    const a = must(archive), base = path.basename(a).replace(/\.(zip|7z|rar|tar|gz|tgz|bz2|xz)$/i, '');
    const dst = await uniqueName(must(destDir || path.dirname(a)), base);
    await fsp.mkdir(dst, { recursive: true });
    await new Promise((res, rej) => {
      const p = spawn(sevenZip, ['x', '-y', '-bsp1', '-o' + dst, a]);
      let err = '';
      p.stdout.on('data', (d) => { const m = String(d).match(/(\d+)%/g); if (m) send({ phase: 'extracting', pct: +m[m.length - 1].replace('%', '') / 100 }); });
      p.stderr.on('data', (d) => { err += d; });
      p.on('error', rej);
      p.on('exit', (c) => (c === 0 ? res() : rej(new Error(/Wrong password|encrypted/i.test(err) ? 'This archive has a password' : /Can not open|not archive/i.test(err) ? "That isn't an archive SuperHeat can open" : 'Could not extract it'))));
    });
    send({ phase: 'done' });
    return dst;
  });
  ipcMain.handle('fs-read', async (_e, p) => {
    const f = must(p), st = await fsp.stat(f);
    if (st.size > 1024 * 1024 * 1024) throw new Error('That file is too big to add (over 1 GB)');
    return fsp.readFile(f);
  });
  ipcMain.handle('fs-free', async (_e, dir) => { try { const s = await fsp.statfs(must(dir)); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch (e) { return null; } });
}

module.exports = { register, parseWifiList, parseBtDevices, parseBtInfo, parseVolume, splitTerse, IS_OS };
