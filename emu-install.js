// SuperHeat built-in emulator installer.
// Downloads the official release of each desktop emulator for this computer,
// unpacks it into SuperHeat's own folder and returns the program to launch.
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { execFile } = require('child_process');

const SOURCES = {
  pcsx2: { name: 'PCSX2', repo: 'PCSX2/pcsx2', win: /^pcsx2(-qt)?(x64)?(-avx2)?\.exe$/i, app: /pcsx2/i, portable: ['portable.txt'] },
  dolphin: { name: 'Dolphin', page: 'https://dolphin-emu.org/download/', win: /^dolphin\.exe$/i, app: /dolphin/i, portable: ['portable.txt'], flatpak: 'org.DolphinEmu.dolphin-emu' },
  azahar: { name: 'Azahar', repo: 'azahar-emu/azahar', win: /^azahar(-qt)?\.exe$/i, app: /azahar/i, portableDir: 'user' },
  xemu: { name: 'xemu', repo: 'xemu-project/xemu', win: /^xemu\.exe$/i, app: /xemu/i },
  xenia: { name: 'Xenia Canary', repo: 'xenia-canary/xenia-canary-releases', win: /^xenia_canary\.exe$/i, winOnly: true }
};

const ARCH_BAD = (arch) => (arch === 'arm64' ? /(x86_64|x64|amd64)(?!.*universal)/i : /(arm64|aarch64)(?!.*universal)/i);
const SKIP = /(debug|symbols|pdb|sha256|\.sig$|\.zsync$|source|src\.tar|installer|setup|\.msi$|\.flatpak|\.deb$|\.rpm$|-dbg)/i;

// Rank a release file for this computer; -1 means unusable.
function scoreAsset(name, platform, arch) {
  if (SKIP.test(name)) return -1;
  if (ARCH_BAD(arch).test(name) && !/universal/i.test(name)) return -1;
  const n = name.toLowerCase();
  if (platform === 'win32') {
    if (!/\.(zip|7z)$/.test(n) || !/(win|windows)/.test(n)) return -1;
    return 10 + (/msvc/.test(n) ? 3 : 0) + (/qt/.test(n) ? 2 : 0) + (/release/.test(n) ? 1 : 0);
  }
  if (platform === 'darwin') {
    if (!/\.(zip|dmg|tar\.xz|tar\.gz)$/.test(n) || !/(mac|osx|darwin|universal)/.test(n)) return -1;
    return 10 + (/universal/.test(n) ? 3 : 0) + (/qt/.test(n) ? 2 : 0);
  }
  if (/\.appimage$/.test(n)) return 20 + (/qt/.test(n) ? 2 : 0);
  if (/linux/.test(n) && /appimage/.test(n) && /\.(tar\.gz|tar\.xz|zip|7z)$/.test(n)) return 12;
  return -1;
}

async function releaseAssets(repo, fetchFn) {
  // The GitHub API first; the public release page as a fallback.
  try {
    const r = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { 'User-Agent': 'SuperHeat', Accept: 'application/vnd.github+json' } });
    if (r.ok) {
      const j = await r.json();
      if (j.assets && j.assets.length) return j.assets.map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size }));
    }
  } catch (e) { /* fall back */ }
  const page = await fetchFn(`https://github.com/${repo}/releases/latest`, { headers: { 'User-Agent': 'SuperHeat' } });
  const tag = decodeURIComponent((page.url.match(/\/tag\/([^/?#]+)/) || [])[1] || '');
  if (!tag) throw new Error('Could not find the latest release');
  const html = await (await fetchFn(`https://github.com/${repo}/releases/expanded_assets/${encodeURIComponent(tag)}`, { headers: { 'User-Agent': 'SuperHeat' } })).text();
  return [...html.matchAll(/href="(\/[^"]+\/releases\/download\/[^"]+)"/g)].map((m) => ({ name: decodeURIComponent(m[1].split('/').pop()), url: 'https://github.com' + m[1] }));
}

async function pickDownload(key, platform, arch, fetchFn) {
  const src = SOURCES[key];
  if (!src) throw new Error('Unknown emulator');
  if (src.winOnly && platform !== 'win32') throw new Error(`${src.name} is only available for Windows`);
  if (src.page) {
    if (platform === 'linux') return { flatpak: src.flatpak };
    const html = await (await fetchFn(src.page, { headers: { 'User-Agent': 'SuperHeat' } })).text();
    const links = [...html.matchAll(/(?:https:)?\/\/dl\.dolphin-emu\.org\/releases\/[^"'\s<>]+/g)].map((m) => (m[0].startsWith('//') ? 'https:' + m[0] : m[0]));
    const want = platform === 'win32' ? (arch === 'arm64' ? /-arm64\.7z$/i : /-x64\.7z$/i) : /-universal\.dmg$/i;
    const url = links.find((l) => want.test(l));
    if (!url) throw new Error(`No ${src.name} download found for this computer`);
    return { url, name: url.split('/').pop() };
  }
  const assets = await releaseAssets(src.repo, fetchFn);
  const best = assets.map((a) => ({ ...a, s: scoreAsset(a.name, platform, arch) })).filter((a) => a.s >= 0).sort((a, b) => b.s - a.s)[0];
  if (!best) throw new Error(`No ${src.name} download found for this computer`);
  return best;
}

const run = (cmd, args, opts = {}) => new Promise((res, rej) => execFile(cmd, args, { maxBuffer: 1 << 26, ...opts }, (err, out, errOut) => (err ? rej(new Error((errOut || err.message).toString().slice(0, 300))) : res(String(out)))));

async function download(url, file, fetchFn, onProgress) {
  const res = await fetchFn(url, { headers: { 'User-Agent': 'SuperHeat' } });
  if (!res.ok || !res.body) throw new Error('Download failed (' + res.status + ')');
  const total = +res.headers.get('content-length') || 0;
  const out = fs.createWriteStream(file);
  let got = 0, last = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
    const now = Date.now();
    if (onProgress && now - last > 200) { last = now; onProgress(total ? got / total : 0, got); }
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  return file;
}

async function unpack(file, dir, platform, sevenZip) {
  const n = file.toLowerCase();
  await fsp.mkdir(dir, { recursive: true });
  if (n.endsWith('.appimage')) {
    const dest = path.join(dir, path.basename(file));
    await fsp.rename(file, dest).catch(async () => { await fsp.copyFile(file, dest); });
    await fsp.chmod(dest, 0o755);
    return;
  }
  if (n.endsWith('.dmg')) {
    const mnt = path.join(dir, '.mnt');
    await fsp.mkdir(mnt, { recursive: true });
    await run('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mnt, file]);
    try {
      for (const it of await fsp.readdir(mnt)) if (it.endsWith('.app')) await run('cp', ['-R', path.join(mnt, it), dir]);
    } finally { await run('hdiutil', ['detach', mnt, '-force']).catch(() => {}); await fsp.rm(mnt, { recursive: true, force: true }); }
    return;
  }
  if (/\.tar\.(xz|gz)$/.test(n) && platform !== 'win32') { await run('tar', ['-xf', file, '-C', dir]); }
  else {
    if (platform !== 'win32') await fsp.chmod(sevenZip, 0o755).catch(() => {});
    await run(sevenZip, ['x', '-y', `-o${dir}`, file]);
  }
  // An archive that only held an AppImage (some Linux builds): make it runnable.
  for (const f of await walk(dir, 3)) if (f.toLowerCase().endsWith('.appimage')) await fsp.chmod(f, 0o755);
}

async function walk(dir, depth) {
  const out = [];
  async function go(d, k) {
    if (k > depth) return;
    for (const it of await fsp.readdir(d, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(d, it.name);
      out.push(full);
      if (it.isDirectory() && !it.name.endsWith('.app') && !it.name.startsWith('.')) await go(full, k + 1);
    }
  }
  await go(dir, 0);
  return out;
}

async function findProgram(key, dir, platform, resolveApp) {
  const src = SOURCES[key], files = await walk(dir, 4);
  if (platform === 'win32') return files.find((f) => src.win.test(path.basename(f))) || null;
  if (platform === 'darwin') {
    const app = files.find((f) => f.endsWith('.app') && src.app.test(path.basename(f)));
    return app ? resolveApp(app) : null;
  }
  return files.find((f) => f.toLowerCase().endsWith('.appimage')) || null;
}

// Full install: returns the program path (or "flatpak:<id>").
async function installEmulator(key, opts) {
  const { root, platform, arch, fetchFn, sevenZip, resolveApp, onProgress = () => {} } = opts;
  const src = SOURCES[key];
  onProgress({ phase: 'finding' });
  const pick = await pickDownload(key, platform, arch, fetchFn);
  if (pick.flatpak) {
    onProgress({ phase: 'installing' });
    await run('flatpak', ['remote-add', '--user', '--if-not-exists', 'flathub', 'https://dl.flathub.org/repo/flathub.flatpakrepo']).catch(() => {});
    await run('flatpak', ['install', '--user', '-y', '--noninteractive', 'flathub', pick.flatpak], { timeout: 15 * 60e3 })
      .catch(() => { throw new Error(`${src.name} needs Flatpak on Linux. Install Flatpak, or install ${src.name} from your software center and use Browse.`); });
    return 'flatpak:' + pick.flatpak;
  }
  const dir = path.join(root, key), tmp = path.join(root, '_download');
  await fsp.mkdir(tmp, { recursive: true });
  const file = path.join(tmp, pick.name);
  await download(pick.url, file, fetchFn, (p, got) => onProgress({ phase: 'downloading', pct: p, bytes: got }));
  onProgress({ phase: 'unpacking' });
  await fsp.rm(dir, { recursive: true, force: true });
  await unpack(file, dir, platform, sevenZip);
  await fsp.rm(tmp, { recursive: true, force: true });
  const exe = await findProgram(key, dir, platform, resolveApp);
  if (!exe) throw new Error(`Installed ${src.name}, but could not find its program`);
  // Portable mode keeps the emulator's settings and saves inside SuperHeat's folder.
  const exeDir = path.dirname(exe);
  for (const f of src.portable || []) if (platform === 'win32') await fsp.writeFile(path.join(exeDir, f), '').catch(() => {});
  if (src.portableDir && platform === 'win32') await fsp.mkdir(path.join(exeDir, src.portableDir), { recursive: true }).catch(() => {});
  if (platform === 'darwin') {
    await run('xattr', ['-dr', 'com.apple.quarantine', dir]).catch(() => {});
    // Apple Silicon only runs signed programs: give unsigned emulator builds a local signature.
    const appDir = exe.split('.app/')[0] + '.app';
    await run('codesign', ['--force', '--deep', '--sign', '-', appDir]).catch(() => {});
  }
  onProgress({ phase: 'done' });
  return exe;
}


// ---- Universal Pokémon Randomizer ZX (a Java program) ----
// Uses Java if the computer already has it; otherwise downloads a private Java runtime
// (Eclipse Temurin) into SuperHeat's folder, so nothing is installed system-wide.
async function haveJava() {
  try { await run('java', ['-version']); return 'java'; } catch (e) { return null; }
}
function jreAssetFor(platform, arch) {
  const a = arch === 'arm64' ? 'aarch64' : 'x64';
  if (platform === 'win32') return new RegExp(`^OpenJDK\\d+U-jre_${a}_windows_hotspot_.*\\.zip$`, 'i');
  if (platform === 'darwin') return new RegExp(`^OpenJDK\\d+U-jre_${a}_mac_hotspot_.*\\.tar\\.gz$`, 'i');
  return new RegExp(`^OpenJDK\\d+U-jre_${a}_linux_hotspot_.*\\.tar\\.gz$`, 'i');
}
async function installRandomizer(opts) {
  const { root, platform, arch, fetchFn, sevenZip, onProgress = () => {} } = opts;
  const dir = path.join(root, 'upr'), tmp = path.join(root, '_download_upr');
  await fsp.mkdir(tmp, { recursive: true });
  try {
    onProgress({ phase: 'finding' });
    const ua = (await releaseAssets('Ajarmar/universal-pokemon-randomizer-zx', fetchFn)).find((a) => /^PokeRandoZX.*\.zip$/i.test(a.name));
    if (!ua) throw new Error('Could not find the Universal Pokémon Randomizer download');
    const zip = await download(ua.url, path.join(tmp, ua.name), fetchFn, (p, got) => onProgress({ phase: 'downloading', pct: p * 0.3, bytes: got }));
    onProgress({ phase: 'unpacking' });
    await fsp.rm(dir, { recursive: true, force: true });
    await unpack(zip, dir, platform, sevenZip);
    const jar = (await walk(dir, 3)).find((f) => /^PokeRandoZX\.jar$/i.test(path.basename(f)));
    if (!jar) throw new Error('Installed Universal Pokémon Randomizer, but could not find PokeRandoZX.jar');
    let java = await haveJava();
    if (!java) {
      onProgress({ phase: 'finding' });
      const want = jreAssetFor(platform, arch);
      const ja = (await releaseAssets('adoptium/temurin21-binaries', fetchFn)).find((a) => want.test(a.name));
      if (!ja) throw new Error('Could not find a Java download for this computer');
      const jf = await download(ja.url, path.join(tmp, ja.name), fetchFn, (p, got) => onProgress({ phase: 'downloading', pct: 0.3 + p * 0.7, bytes: got }));
      onProgress({ phase: 'unpacking' });
      const jdir = path.join(root, 'java');
      await fsp.rm(jdir, { recursive: true, force: true });
      await unpack(jf, jdir, platform, sevenZip);
      const exe = platform === 'win32' ? 'javaw.exe' : 'java';
      java = (await walk(jdir, 5)).find((f) => path.basename(f) === exe && path.basename(path.dirname(f)) === 'bin');
      if (!java) throw new Error('Downloaded Java, but could not find it');
      if (platform !== 'win32') await fsp.chmod(java, 0o755).catch(() => {});
      if (platform === 'darwin') await run('xattr', ['-dr', 'com.apple.quarantine', jdir]).catch(() => {});
    } else if (platform === 'win32') {
      java = 'javaw'; // no console window
    }
    onProgress({ phase: 'done' });
    return { java, jar };
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/* makerom (Project_CTR, open source): builds a .cia from a .cxi */
function makeromAssetFor(platform, arch) {
  if (platform === 'win32') return /^makerom-v[\d.]+-win_x86_64\.zip$/i;
  if (platform === 'darwin') return arch === 'arm64' ? /^makerom-v[\d.]+-macos_arm64\.zip$/i : /^makerom-v[\d.]+-macos_x86_64\.zip$/i;
  if (arch === 'x64') return /^makerom-v[\d.]+-ubuntu_x86_64\.zip$/i;
  return null;
}
async function installMakerom(opts) {
  const { root, platform, arch, fetchFn, sevenZip, onProgress = () => {} } = opts;
  const want = makeromAssetFor(platform, arch);
  if (!want) throw new Error('makerom has no download for this computer');
  const dir = path.join(root, 'makerom'), tmp = path.join(root, '_download_makerom');
  await fsp.mkdir(tmp, { recursive: true });
  try {
    onProgress({ phase: 'finding' });
    let a = null;
    try { a = (await releaseAssetsAll('3DSGuy/Project_CTR', fetchFn)).find((x) => want.test(x.name)); } catch (e) { /* use the known release below */ }
    if (!a) {
      const suffix = platform === 'win32' ? 'win_x86_64' : platform === 'darwin' ? (arch === 'arm64' ? 'macos_arm64' : 'macos_x86_64') : 'ubuntu_x86_64';
      const name = `makerom-v0.19.0-${suffix}.zip`;
      a = { name, url: `https://github.com/3DSGuy/Project_CTR/releases/download/makerom-v0.19.0/${name}` };
    }
    if (!a) throw new Error('Could not find the makerom download');
    const zip = await download(a.url, path.join(tmp, a.name), fetchFn, (p, got) => onProgress({ phase: 'downloading', pct: p, bytes: got }));
    onProgress({ phase: 'unpacking' });
    await fsp.rm(dir, { recursive: true, force: true });
    await unpack(zip, dir, platform, sevenZip);
    const exe = (await walk(dir, 3)).find((f) => path.basename(f).toLowerCase() === (platform === 'win32' ? 'makerom.exe' : 'makerom'));
    if (!exe) throw new Error('Downloaded makerom, but could not find it');
    if (platform !== 'win32') await fsp.chmod(exe, 0o755).catch(() => {});
    if (platform === 'darwin') await run('xattr', ['-dr', 'com.apple.quarantine', dir]).catch(() => {});
    onProgress({ phase: 'done' });
    return exe;
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
// Project_CTR publishes makerom and ctrtool in one repo, so "latest" may be a ctrtool release: look through the recent ones
async function releaseAssetsAll(repo, fetchFn) {
  const res = await fetchFn(`https://api.github.com/repos/${repo}/releases?per_page=30`, { headers: { 'User-Agent': 'SuperHeat', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error('GitHub answered ' + res.status);
  const out = [];
  for (const r of await res.json()) if (!r.draft && !r.prerelease) for (const a of r.assets || []) out.push({ name: a.name, url: a.browser_download_url });
  return out;
}

module.exports = { SOURCES, scoreAsset, pickDownload, unpack, findProgram, installEmulator, walk, installRandomizer, jreAssetFor, download, installMakerom, makeromAssetFor };
