// 3DS helpers for the desktop app:
//  - one-click randomizing of the 3DS Pokémon games with Universal Pokémon Randomizer ZX's command line,
//    sending the result to Azahar (this PC) and/or a 3DS SD card (Luma3DS game patching)
//  - finding a 3DS SD card, checking it, and copying games and randomized versions onto it
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const exists = (p) => fsp.access(p).then(() => true, () => false);
const isDir = (p) => fsp.stat(p).then((s) => s.isDirectory(), () => false);
const TID = /^[0-9A-F]{16}$/i;

// The 3DS Pokémon games the randomizer supports (same title IDs worldwide).
const POKE3DS = {
  '0004000000055D00': 'Pokémon X', '0004000000055E00': 'Pokémon Y',
  '000400000011C400': 'Pokémon Omega Ruby', '000400000011C500': 'Pokémon Alpha Sapphire',
  '0004000000164800': 'Pokémon Sun', '0004000000175E00': 'Pokémon Moon',
  '00040000001B5000': 'Pokémon Ultra Sun', '00040000001B5100': 'Pokémon Ultra Moon'
};

/* ---------------- Azahar ---------------- */
async function azaharUserDir(exe) {
  const dir = path.dirname(exe);
  if (await isDir(path.join(dir, 'user'))) return path.join(dir, 'user');
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Azahar');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Azahar');
  return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'azahar-emu');
}
const modsDir = async (exe, tid) => path.join(await azaharUserDir(exe), 'load', 'mods', tid.toUpperCase());
// An update installed in Azahar lives under its SD card folder as title 0004000E/<low half of the game's ID>.
async function azaharHasUpdate(exe, tid) {
  const base = path.join(await azaharUserDir(exe), 'sdmc', 'Nintendo 3DS');
  const ids = (await fsp.readdir(base).catch(() => [])).filter((x) => /^[0-9a-f]{32}$/i.test(x));
  for (const a of ids) for (const b of await fsp.readdir(path.join(base, a)).catch(() => []))
    if (await isDir(path.join(base, a, b, 'title', '0004000e', tid.slice(8).toLowerCase()))) return true;
  return false;
}
async function azaharModState(exe, tid) {
  const on = await modsDir(exe, tid);
  return { on: await isDir(on), off: await isDir(on + '.off'), hasUpdate: await azaharHasUpdate(exe, tid) };
}
// Switches between the randomized and the original game by renaming the mod folder.
async function azaharModToggle(exe, tid, wantOn) {
  const on = await modsDir(exe, tid), off = on + '.off';
  if (wantOn && !(await isDir(on)) && (await isDir(off))) await fsp.rename(off, on);
  if (!wantOn && (await isDir(on))) { await fsp.rm(off, { recursive: true, force: true }); await fsp.rename(on, off); }
  return azaharModState(exe, tid);
}
// Installs a (decrypted) update .cia into Azahar with its own command line.
const AZ_FAIL = { 3: "Azahar couldn't open the update file", 4: 'The update file was not found', 5: 'Installing the update was cancelled',
  6: "Azahar says the update file isn't valid", 7: 'The update is encrypted. Decrypt it in GodMode9 (press A on it, then Decrypt file) and choose that copy' };
function azaharInstallCia(exe, cia) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['-i', cia], { cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    child.on('error', () => reject(new Error('Could not start Azahar to install the update')));
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(AZ_FAIL[code] || ('Azahar could not install the update: ' + out.trim().split('\n').pop())))));
  });
}

/* ---------------- updates and DLC installed in Azahar ---------------- */
// A title's version is in its TMD: big-endian u16 at 0x9C into the header, which follows the signature.
const TMD_SIG = { 0x10000: 0x200, 0x10001: 0x100, 0x10002: 0x3C, 0x10003: 0x200, 0x10004: 0x100, 0x10005: 0x3C };
function tmdVersion(b) {
  const sig = TMD_SIG[b.readUInt32BE(0)];
  if (!sig) return null;
  const h = Math.ceil((4 + sig) / 64) * 64, v = b.readUInt16BE(h + 0x9C);
  return { raw: v, text: (v >> 10) + '.' + ((v >> 4) & 63) + '.' + (v & 15), contents: b.readUInt16BE(h + 0x9E) };
}
async function titleDirs(exe, high, low) {
  const base = path.join(await azaharUserDir(exe), 'sdmc', 'Nintendo 3DS'), out = [];
  for (const a of (await fsp.readdir(base).catch(() => [])).filter((x) => /^[0-9a-f]{32}$/i.test(x)))
    for (const b of await fsp.readdir(path.join(base, a)).catch(() => [])) {
      const d = path.join(base, a, b, 'title', high, low);
      if (await isDir(d)) out.push(d);
    }
  return out;
}
async function titleInfo(dir) {
  const content = path.join(dir, 'content');
  const tmd = (await fsp.readdir(content).catch(() => [])).find((n) => /\.tmd$/i.test(n));
  let ver = null;
  if (tmd) try { ver = tmdVersion(await fsp.readFile(path.join(content, tmd))); } catch (e) { /* unreadable */ }
  let size = 0;
  for (const n of await fsp.readdir(content).catch(() => [])) size += (await fsp.stat(path.join(content, n)).catch(() => ({ size: 0 }))).size;
  return { version: ver ? ver.text : null, size };
}
async function azaharTitles(exe, tid) {
  if (!TID.test(tid)) throw new Error('Bad request');
  const low = tid.slice(8).toLowerCase(), out = {};
  for (const [kind, high] of [['update', '0004000e'], ['dlc', '0004008c']]) {
    const dirs = await titleDirs(exe, high, low);
    out[kind] = dirs.length ? await titleInfo(dirs[0]) : null;
  }
  return out;
}
async function azaharRemoveTitle(exe, tid, kind) {
  if (!TID.test(tid) || !['update', 'dlc'].includes(kind)) throw new Error('Bad request');
  for (const d of await titleDirs(exe, kind === 'update' ? '0004000e' : '0004008c', tid.slice(8).toLowerCase())) await fsp.rm(d, { recursive: true, force: true });
  return azaharTitles(exe, tid);
}
// Checks a .cia is this game's update or DLC before handing it to Azahar.
async function azaharAddTitle(exe, tid, cia, CXI) {
  if (!TID.test(tid) || !/\.cia$/i.test(cia)) throw new Error('Bad request');
  const fh = await fsp.open(cia, 'r');
  let meta;
  try {
    const size = (await fh.stat()).size, head = Buffer.alloc(0x2020);
    await fh.read(head, 0, head.length, 0);
    const lay = CXI.ciaLayout(new Uint8Array(head), size), tmd = Buffer.alloc(lay.tmdSize);
    await fh.read(tmd, 0, tmd.length, lay.tmdOffset);
    meta = CXI.ciaContents(lay, new Uint8Array(tmd));
  } finally { await fh.close(); }
  if (meta.titleId.slice(8) !== tid.slice(8).toUpperCase()) throw new Error("That .cia is for a different game");
  if (meta.kind === 'game') throw new Error("That .cia is the game itself, not an update or DLC");
  if (!['update', 'dlc'].includes(meta.kind)) throw new Error("That .cia isn't an update or DLC");
  if (meta.contents.some((c) => c.encrypted)) throw new Error('That .cia is encrypted. In GodMode9, press A on it and choose Decrypt file, then use that copy');
  await azaharInstallCia(exe, cia);
  return { kind: meta.kind, version: meta.versionText, titles: await azaharTitles(exe, tid) };
}

/* ---------------- copying with progress ---------------- */
async function listFiles(dir, base = dir, out = []) {
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await listFiles(p, base, out);
    else if (e.isFile()) out.push({ p, rel: path.relative(base, p), size: (await fsp.stat(p)).size });
  }
  return out;
}
// Copies a folder to dest (replacing what's there), reporting progress as a fraction.
async function copyDir(src, dest, onProgress) {
  const files = await listFiles(src), total = files.reduce((s, f) => s + f.size, 0) || 1;
  const tmp = dest + '.superheat-tmp';
  await fsp.rm(tmp, { recursive: true, force: true });
  let done = 0;
  for (const f of files) {
    const to = path.join(tmp, f.rel);
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(f.p, to);
    done += f.size; if (onProgress) onProgress(done / total);
  }
  await fsp.rm(dest, { recursive: true, force: true });
  await fsp.rename(tmp, dest);
}
async function copyFile(src, dest, onProgress) {
  const size = (await fsp.stat(src)).size || 1, tmp = dest + '.superheat-tmp';
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await new Promise((res, rej) => {
    let got = 0;
    const rs = fs.createReadStream(src, { highWaterMark: 1 << 22 }), ws = fs.createWriteStream(tmp);
    rs.on('data', (c) => { got += c.length; if (onProgress) onProgress(got / size); });
    rs.on('error', rej); ws.on('error', rej); ws.on('finish', res);
    rs.pipe(ws);
  });
  await fsp.rm(dest, { force: true });
  await fsp.rename(tmp, dest);
}

/* ---------------- 3DS SD cards ---------------- */
async function candidateRoots() {
  if (process.platform === 'win32') {
    const out = [];
    for (let c = 68; c <= 90; c++) out.push(String.fromCharCode(c) + ':\\'); // D: to Z:
    return out;
  }
  const bases = process.platform === 'darwin' ? ['/Volumes'] : [path.join('/media', os.userInfo().username), path.join('/run/media', os.userInfo().username), '/media', '/mnt'];
  const out = [];
  for (const b of bases) for (const n of await fsp.readdir(b).catch(() => [])) out.push(path.join(b, n));
  return out;
}
// Luma3DS keeps its settings in luma/config.ini (Luma 13 and newer).
async function lumaPatching(root) {
  const ini = await fsp.readFile(path.join(root, 'luma', 'config.ini'), 'utf8').catch(() => null);
  if (ini === null) return null;
  const m = /^\s*enable_game_patching\s*=\s*(\d)/m.exec(ini);
  return m ? m[1] === '1' : null;
}
async function sdInfo(root) {
  const has3ds = await isDir(path.join(root, 'Nintendo 3DS')), luma = await isDir(path.join(root, 'luma'));
  if (!has3ds && !luma) return null;
  let free = null, total = null;
  try { const s = await fsp.statfs(root); free = s.bavail * s.bsize; total = s.blocks * s.bsize; } catch (e) { /* unknown */ }
  const titles = [];
  const tdir = path.join(root, 'luma', 'titles');
  for (const n of await fsp.readdir(tdir).catch(() => [])) {
    const m = /^([0-9A-F]{16})(\.off)?$/i.exec(n);
    if (!m || !(await isDir(path.join(tdir, n)))) continue;
    const id = m[1].toUpperCase();
    titles.push({ id, name: POKE3DS[id] || null, on: !m[2], romfs: await isDir(path.join(tdir, n, 'romfs')), code: await exists(path.join(tdir, n, 'code.bin')) });
  }
  const cias = (await fsp.readdir(path.join(root, 'cias')).catch(() => [])).filter((n) => /\.cia$/i.test(n));
  return { root, has3ds, luma, patching: luma ? await lumaPatching(root) : null, gm9: await isDir(path.join(root, 'gm9')), free, total, titles, cias };
}
async function sdList() {
  const out = [];
  for (const r of await candidateRoots()) { const i = await sdInfo(r).catch(() => null); if (i) out.push(i); }
  return out;
}
async function sdCheckRoot(root) {
  const info = await sdInfo(root);
  if (!info) throw new Error("That drive doesn't look like a 3DS SD card any more. Is it still plugged in?");
  return info;
}
async function sdSetPatching(root, on) {
  await sdCheckRoot(root);
  const file = path.join(root, 'luma', 'config.ini');
  const ini = await fsp.readFile(file, 'utf8').catch(() => null);
  if (ini === null || !/^\s*enable_game_patching\s*=/m.test(ini)) throw new Error("Couldn't find Luma's settings on the card. Turn on game patching in Luma's menu instead: hold Select while turning the 3DS on");
  await fsp.writeFile(file, ini.replace(/^(\s*enable_game_patching\s*=\s*)\d/m, '$1' + (on ? '1' : '0')));
  return sdInfo(root);
}
async function sdToggleTitle(root, tid, on) {
  if (!TID.test(tid)) throw new Error('Bad request');
  await sdCheckRoot(root);
  const dir = path.join(root, 'luma', 'titles'), a = path.join(dir, tid.toUpperCase()), b = a + '.off';
  if (on && !(await isDir(a)) && (await isDir(b))) await fsp.rename(b, a);
  if (!on && (await isDir(a))) { await fsp.rm(b, { recursive: true, force: true }); await fsp.rename(a, b); }
  return sdInfo(root);
}
async function sdRemoveTitle(root, tid) {
  if (!TID.test(tid)) throw new Error('Bad request');
  await sdCheckRoot(root);
  const dir = path.join(root, 'luma', 'titles');
  await fsp.rm(path.join(dir, tid.toUpperCase()), { recursive: true, force: true });
  await fsp.rm(path.join(dir, tid.toUpperCase() + '.off'), { recursive: true, force: true });
  return sdInfo(root);
}
async function sdInstallTitle(root, srcDir, tid, onProgress) {
  await sdCheckRoot(root);
  const dest = path.join(root, 'luma', 'titles', tid.toUpperCase());
  await fsp.rm(dest + '.off', { recursive: true, force: true });
  await copyDir(srcDir, dest, onProgress);
}
async function sdCopyCias(root, files, onProgress) {
  const info = await sdCheckRoot(root);
  const sizes = [];
  for (const f of files) { if (!/\.cia$/i.test(f)) throw new Error('Only .cia files can be copied for installing'); sizes.push((await fsp.stat(f)).size); }
  const total = sizes.reduce((a, b) => a + b, 0);
  if (info.free != null && total > info.free) throw new Error(`Not enough space on the SD card: these need ${(total / 1073741824).toFixed(1)} GB and ${(info.free / 1073741824).toFixed(1)} GB is free`);
  let before = 0;
  for (let i = 0; i < files.length; i++) {
    await copyFile(files[i], path.join(root, 'cias', path.basename(files[i])), (p) => onProgress && onProgress((before + p * sizes[i]) / (total || 1), path.basename(files[i])));
    before += sizes[i];
  }
  return sdInfo(root);
}
async function sdRemoveCia(root, name) {
  if (typeof name !== 'string' || name !== path.basename(name) || !/\.cia$/i.test(name)) throw new Error('Bad request');
  await sdCheckRoot(root);
  await fsp.rm(path.join(root, 'cias', name), { force: true });
  return sdInfo(root);
}

/* ---------------- one-click randomizing ---------------- */
// Java with a console (not javaw) so the randomizer's messages can be read.
function consoleJava(java) {
  if (java === 'javaw') return 'java';
  if (/javaw\.exe$/i.test(java)) { const j = java.replace(/javaw\.exe$/i, 'java.exe'); return fs.existsSync(j) ? j : java; }
  return java;
}
let running = null;
async function randomize3ds(opts, onProgress) {
  const { java, jar, game, update, settings, workRoot, azahar, sd } = opts;
  if (running) throw new Error('Already randomizing a game');
  for (const [p, what] of [[jar, 'Universal Pokémon Randomizer'], [game, 'The game file'], [settings, 'The settings file']])
    if (!(await exists(p))) throw new Error(what + ' was not found');
  if (update && !(await exists(update))) throw new Error('The update file was not found');
  if (!/\.rnqs$/i.test(settings)) throw new Error('Choose a randomizer settings file (.rnqs)');
  const outRoot = path.join(workRoot, 'out');
  await fsp.mkdir(outRoot, { recursive: true });
  const out = path.join(outRoot, 'run-' + Date.now());
  const args = ['-Xmx4096M', '-jar', jar, 'cli', '-s', settings, '-i', game, '-o', out, '-d', '-l'];
  if (update) args.push('-u', update);
  onProgress({ phase: 'randomizing' });
  let said = '';
  running = spawn(consoleJava(java), args, { cwd: path.dirname(jar), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const code = await new Promise((res, rej) => {
    running.stdout.on('data', (d) => { said += d; }); running.stderr.on('data', (d) => { said += d; });
    running.on('error', () => rej(new Error('Could not start Java')));
    running.on('close', res);
  }).finally(() => { running = null; });
  const lines = said.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const warnings = lines.filter((l) => l.startsWith('WARNING:')).map((l) => l.slice(8).trim()).filter((l) => !/Forcing save as directory/i.test(l));
  if (code !== 0 || !lines.some((l) => /Randomized successfully/i.test(l))) {
    await fsp.rm(out, { recursive: true, force: true });
    const err = lines.filter((l) => l.startsWith('ERROR:') && !/Randomization failed/i.test(l)).map((l) => l.slice(6).trim())[0]
      || lines.find((l) => /Exception|unsupported|Could not/i.test(l)) || 'The randomizer stopped without saying why';
    throw new Error(/encrypt/i.test(said) ? 'The game or update is encrypted. Decrypt it in GodMode9 (press A on it, then Decrypt file) and choose that copy' : err.replace(/^java\.\w+\.\w*Exception:\s*/, ''));
  }
  const tid = (await fsp.readdir(out)).find((n) => TID.test(n));
  if (!tid) throw new Error("The randomizer finished but didn't make the game folder");
  const folder = path.join(out, tid);
  const log = await fsp.readFile(out + '.log', 'utf8').catch(() => '');
  // Keep only the newest result for each game.
  const keep = path.join(outRoot, tid.toUpperCase());
  await fsp.rm(keep, { recursive: true, force: true });
  await fsp.rename(folder, keep);
  await fsp.rm(out, { recursive: true, force: true });
  if (log) await fsp.writeFile(keep + '.log', log);
  await fsp.rm(out + '.log', { force: true });
  const sent = [];
  if (azahar) {
    onProgress({ phase: 'azahar' });
    if (update) await azaharInstallCia(azahar, update);
    else if (await azaharHasUpdate(azahar, tid)) warnings.push("Azahar has an update installed for this game, but you randomized without one. Some changes may not show up: randomize again with the same update, or remove the update in Azahar");
    const dest = await modsDir(azahar, tid);
    await fsp.rm(dest + '.off', { recursive: true, force: true });
    await copyDir(keep, dest, (p) => onProgress({ phase: 'azahar', pct: p }));
    sent.push('azahar');
  }
  if (sd) {
    onProgress({ phase: 'sd' });
    await sdInstallTitle(sd, keep, tid, (p) => onProgress({ phase: 'sd', pct: p }));
    sent.push('sd');
  }
  onProgress({ phase: 'done' });
  return { tid: tid.toUpperCase(), name: POKE3DS[tid.toUpperCase()] || null, log: log.slice(0, 4e6), warnings, sent, folder: keep, withUpdate: !!update };
}
// The last randomized copy of a game, kept so it can be sent to an SD card later.
async function lastResult(workRoot, tid) {
  if (!TID.test(tid)) return null;
  const dir = path.join(workRoot, 'out', tid.toUpperCase());
  if (!(await isDir(dir))) return null;
  return { folder: dir, when: (await fsp.stat(dir)).mtimeMs };
}

module.exports = { POKE3DS, azaharTitles, azaharRemoveTitle, azaharAddTitle, azaharUserDir, azaharModState, azaharModToggle, azaharHasUpdate, sdList, sdInfo, sdSetPatching, sdToggleTitle, sdRemoveTitle,
  sdInstallTitle, sdCopyCias, sdRemoveCia, randomize3ds, lastResult, _internal: { copyDir, lumaPatching } };
