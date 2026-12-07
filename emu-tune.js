// Makes the desktop emulators (Azahar, PCSX2, Dolphin, xemu, Xenia) feel like part of SuperHeat:
// they open straight into a full-screen game, use the controller with SuperHeat's button layout,
// close with Select + Start, save / load with Select + R1 / L1 and get sensible picture settings.
//
// Rule: SuperHeat only changes a setting that is still at the emulator's default or that SuperHeat
// itself set last time. Anything the person changed in the emulator's own settings is left alone.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');

/* ---------- a small line-based INI / TOML editor that keeps everything it doesn't touch ---------- */
class Ini {
  constructor(text, sep) { this.lines = (text || '').replace(/\r\n/g, '\n').split('\n'); this.sep = sep; if (this.lines.at(-1) === '') this.lines.pop(); }
  // [start, end) line range of a section's body, or null
  range(sec) {
    const head = this.lines.findIndex((l) => l.trim() === `[${sec}]`);
    if (head < 0) return null;
    let end = head + 1;
    while (end < this.lines.length && !/^\s*\[.*\]\s*$/.test(this.lines[end])) end++;
    while (end > head + 1 && this.lines[end - 1].trim() === '') end--;
    return [head + 1, end];
  }
  find(sec, key) {
    const r = this.range(sec), out = [];
    if (!r) return out;
    for (let i = r[0]; i < r[1]; i++) { const m = /^\s*([^=;#]+?)\s*=\s?(.*)$/.exec(this.lines[i]); if (m && m[1] === key) out.push([i, m[2].trim()]); }
    return out;
  }
  get(sec, key) { const f = this.find(sec, key); return f.length ? f[0][1] : undefined; }
  getAll(sec, key) { return this.find(sec, key).map((f) => f[1]); }
  has(sec) { return !!this.range(sec); }
  setAll(sec, key, values) {
    const found = this.find(sec, key), text = values.map((v) => `${key}${this.sep}${v}`);
    if (found.length) {
      const at = found[0][0];
      for (const [i] of found.slice().reverse()) this.lines.splice(i, 1);
      this.lines.splice(at, 0, ...text);
      return;
    }
    let r = this.range(sec);
    if (!r) { if (this.lines.length && this.lines.at(-1).trim() !== '') this.lines.push(''); this.lines.push(`[${sec}]`); r = [this.lines.length, this.lines.length]; }
    this.lines.splice(r[1], 0, ...text);
  }
  set(sec, key, value) { this.setAll(sec, key, [value]); }
  text() { return this.lines.join(os.EOL) + os.EOL; }
}

async function readIni(file, sep) {
  try { return { ini: new Ini(await fsp.readFile(file, 'utf8'), sep), existed: true }; }
  catch (e) { return { ini: new Ini('', sep), existed: false }; }
}
async function writeIni(file, ini) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, ini.text());
}

/* ---------- what SuperHeat wrote last time, so it can tell its own settings from the person's ---------- */
let stateFile = null, state = null;
async function loadState(dir) {
  stateFile = path.join(dir, 'emu-tune.json');
  try { state = JSON.parse(await fsp.readFile(stateFile, 'utf8')); } catch (e) { state = {}; }
}
const saveState = () => fsp.writeFile(stateFile, JSON.stringify(state, null, 1)).catch(() => {});
const mine = (file, id) => (state[file] || {})[id];
const remember = (file, id, value) => { (state[file] = state[file] || {})[id] = value; };

// Sets a value if it is missing, still the emulator's default, or what SuperHeat wrote before.
function claim(file, ini, sec, key, value, defaults = []) {
  const id = sec + '|' + key, now = ini.get(sec, key);
  const ok = now === undefined || now === mine(file, id) || defaults.includes(now);
  if (ok) { ini.set(sec, key, value); remember(file, id, value); }
  return ok;
}

/* ---------- picture quality from the graphics card ---------- */
let gpuTier = null;
async function detectGpu(app) {
  if (gpuTier) return gpuTier;
  gpuTier = 'normal';
  try {
    const info = await app.getGPUInfo('basic');
    const gpus = (info.gpuDevice || []);
    const best = gpus.find((g) => g.active) || gpus[0];
    if (gpus.some((g) => g.vendorId === 0x10de || g.vendorId === 0x1002)) gpuTier = 'strong'; // NVIDIA or AMD
    else if (best && best.vendorId === 0x8086) gpuTier = 'normal'; // Intel
    if (process.arch === 'arm64' && process.platform === 'linux') gpuTier = 'weak';
  } catch (e) { /* keep normal */ }
  return gpuTier;
}
const SCALE = { strong: { ps2: 3, gc: 3, n3ds: 3, xbox: 2 }, normal: { ps2: 2, gc: 2, n3ds: 2, xbox: 1 }, weak: { ps2: 1, gc: 1, n3ds: 1, xbox: 1 } };
// Per-game picture presets: Smooth (native resolution, steadiest speed), Sharp (picked for the graphics card), Max (highest sensible).
const MAX = { strong: { ps2: 4, gc: 4, n3ds: 5, xbox: 3 }, normal: { ps2: 3, gc: 3, n3ds: 3, xbox: 2 }, weak: { ps2: 2, gc: 2, n3ds: 2, xbox: 1 } };
const scaleFor = (ctx) => ctx.preset === 'smooth' ? { ps2: 1, gc: 1, n3ds: 1, xbox: 1 } : ctx.preset === 'max' ? MAX[ctx.gpu] : SCALE[ctx.gpu];

const HOME = os.homedir();
const XDG_CONFIG = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');
const XDG_DATA = process.env.XDG_DATA_HOME || path.join(HOME, '.local', 'share');
const MAC_SUPPORT = path.join(HOME, 'Library', 'Application Support');
const APPDATA = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const DOCS = path.join(HOME, 'Documents');
const exists = (p) => fsp.access(p).then(() => true, () => false);

/* ================= Azahar (3DS) ================= */
// SDL "game controller" buttons and axes; maptype "all" means any connected controller.
const SDL = (extra) => `engine:sdl,api:controller,maptype:all,${extra}`;
const AZ_BTN = { a: 1, b: 0, x: 3, y: 2, up: 11, down: 12, left: 13, right: 14, l: 9, r: 10, start: 6, select: 4, home: 5 };
async function azaharConfig(exe) {
  const dir = path.dirname(exe);
  if (await exists(path.join(dir, 'user'))) return path.join(dir, 'user', 'config', 'qt-config.ini');
  if (process.platform === 'win32') return path.join(APPDATA, 'Azahar', 'config', 'qt-config.ini');
  if (process.platform === 'darwin') return path.join(MAC_SUPPORT, 'Azahar', 'config', 'qt-config.ini');
  return path.join(XDG_CONFIG, 'azahar-emu', 'qt-config.ini');
}
// Qt settings files mark untouched settings with "<key>\default=true".
function qtClaim(file, ini, sec, key, value) {
  const id = sec + '|' + key, now = ini.get(sec, key), dflt = ini.get(sec, key + '\\default');
  if (!(now === undefined || dflt === 'true' || now === mine(file, id))) return false;
  ini.set(sec, key, value); ini.set(sec, key + '\\default', 'false'); remember(file, id, value);
  return true;
}
// Puts a setting back to the emulator's default, but only if SuperHeat set it.
function qtRelease(file, ini, sec, key) {
  const id = sec + '|' + key, now = ini.get(sec, key);
  if (mine(file, id) === undefined || now !== mine(file, id)) return;
  ini.set(sec, key + '\\default', 'true');
  remember(file, id, undefined);
}
const q = (v) => `"${v}"`;
async function tuneAzahar(exe, game, ctx) {
  const file = await azaharConfig(exe);
  const { ini } = await readIni(file, '=');
  const s = scaleFor(ctx);
  qtClaim(file, ini, 'UI', 'confirmClose', 'false');
  qtClaim(file, ini, 'UI', 'hideInactiveMouse', 'true');
  qtClaim(file, ini, 'Renderer', 'resolution_factor', String(s.n3ds));
  // Smooth play: compile new graphics in the background instead of freezing for them (the main cause of
  // stutter), use Vulkan, and stretch the sound over slow moments instead of crackling.
  qtClaim(file, ini, 'Renderer', 'async_shader_compilation', 'true');
  qtClaim(file, ini, 'Renderer', 'use_disk_shader_cache', 'true');
  if (ctx.gpu !== 'weak') qtClaim(file, ini, 'Renderer', 'graphics_api', '2');
  qtClaim(file, ini, 'Audio', 'enable_audio_stretching', 'true');
  // Keeps sound at normal speed when the game itself slows down (Pokémon X/Y battles), instead of stuttering.
  qtClaim(file, ini, 'Audio', 'enable_realtime_audio', 'true');
  // SuperHeat's navy behind the screens instead of black.
  qtClaim(file, ini, 'Renderer', 'bg_red', '0.0235');
  qtClaim(file, ini, 'Renderer', 'bg_green', '0.0824');
  qtClaim(file, ini, 'Renderer', 'bg_blue', '0.2706');
  // Buttons follow the 3DS layout by position (Xbox B = 3DS A), like Azahar's own auto-setup.
  const P = 'profiles\\1\\';
  const pads = { button_a: AZ_BTN.a, button_b: AZ_BTN.b, button_x: AZ_BTN.x, button_y: AZ_BTN.y, button_up: AZ_BTN.up, button_down: AZ_BTN.down,
    button_left: AZ_BTN.left, button_right: AZ_BTN.right, button_l: AZ_BTN.l, button_r: AZ_BTN.r, button_start: AZ_BTN.start, button_select: AZ_BTN.select, button_home: AZ_BTN.home };
  for (const [k, b] of Object.entries(pads)) {
    if (ctx.pad) qtClaim(file, ini, 'Controls', P + k, q(SDL(`button:${b}`)));
    else qtRelease(file, ini, 'Controls', P + k);
  }
  const trig = (axis) => q(SDL(`axis:${axis},direction:+,threshold:0.5`));
  if (ctx.pad) {
    qtClaim(file, ini, 'Controls', P + 'button_zl', trig(4));
    qtClaim(file, ini, 'Controls', P + 'button_zr', trig(5));
    qtClaim(file, ini, 'Controls', P + 'circle_pad', q(SDL('axis_x:0,axis_y:1,deadzone:0.1')));
    qtClaim(file, ini, 'Controls', P + 'c_stick', q(SDL('axis_x:2,axis_y:3,deadzone:0.1')));
  } else for (const k of ['button_zl', 'button_zr', 'circle_pad', 'c_stick']) qtRelease(file, ini, 'Controls', P + k);
  // Controller shortcuts work alongside the keyboard ones, so they are always set.
  const both = (a, b) => q(`${SDL(a)}||${SDL(b)}`);
  const SC = 'Shortcuts\\Main%20Window\\';
  qtClaim(file, ini, 'UI', SC + 'Exit%20Azahar\\controller_keyseq', both(`button:${AZ_BTN.select}`, `button:${AZ_BTN.start}`));
  qtClaim(file, ini, 'UI', SC + 'Quick%20Save\\controller_keyseq', both(`button:${AZ_BTN.select}`, 'button:10'));
  qtClaim(file, ini, 'UI', SC + 'Quick%20Load\\controller_keyseq', both(`button:${AZ_BTN.select}`, 'button:9'));
  qtClaim(file, ini, 'UI', SC + 'Turbo%20Mode%20%28Hold%29\\controller_keyseq', both(`button:${AZ_BTN.select}`, 'axis:5,direction:+,threshold:0.5'));
  await writeIni(file, ini);
  return { args: ['-f', game], tuned: true };
}

/* ================= PCSX2 (PS2) ================= */
async function pcsx2Config(exe) {
  const dir = path.dirname(exe);
  if (process.platform === 'win32') return (await exists(path.join(dir, 'portable.txt')) || await exists(path.join(dir, 'portable.ini'))) ? path.join(dir, 'inis', 'PCSX2.ini') : path.join(DOCS, 'PCSX2', 'inis', 'PCSX2.ini');
  if (process.platform === 'darwin') return path.join(MAC_SUPPORT, 'PCSX2', 'inis', 'PCSX2.ini');
  return path.join(XDG_CONFIG, 'PCSX2', 'inis', 'PCSX2.ini');
}
const PS2_PAD = { Up: 'DPadUp', Right: 'DPadRight', Down: 'DPadDown', Left: 'DPadLeft', Triangle: 'FaceNorth', Circle: 'FaceEast', Cross: 'FaceSouth',
  Square: 'FaceWest', Select: 'Back', Start: 'Start', L1: 'LeftShoulder', L2: '+LeftTrigger', R1: 'RightShoulder', R2: '+RightTrigger', L3: 'LeftStick', R3: 'RightStick',
  LUp: '-LeftY', LRight: '+LeftX', LDown: '+LeftY', LLeft: '-LeftX', RUp: '-RightY', RRight: '+RightX', RDown: '+RightY', RLeft: '-RightX', Analog: 'Guide',
  LargeMotor: 'LargeMotor', SmallMotor: 'SmallMotor' };
async function tunePcsx2(exe, game, ctx) {
  const file = await pcsx2Config(exe);
  const { ini, existed } = await readIni(file, ' = ');
  // The first time, PCSX2 asks for a PS2 BIOS in its own setup. Leave that alone until it's done.
  if (!existed || ini.get('UI', 'SetupWizardIncomplete') === 'true') return { args: ['-batch', '-fullscreen', '--', game], firstRun: 'pcsx2' };
  claim(file, ini, 'UI', 'ConfirmShutdown', 'false', ['true']);
  claim(file, ini, 'UI', 'StartFullscreen', 'true', ['false']);
  claim(file, ini, 'UI', 'HideMouseCursor', 'true', ['false']);
  claim(file, ini, 'UI', 'PauseOnFocusLoss', 'false', ['false']);
  claim(file, ini, 'EmuCore/GS', 'upscale_multiplier', String(scaleFor(ctx).ps2), ['1', '1.000000']);
  // Widescreen patches built into PCSX2: many games fill a 16:9 screen instead of showing black bars.
  claim(file, ini, 'EmuCore', 'EnableWideScreenPatches', ctx.wide ? 'true' : 'false', ['false', 'true']);
  claim(file, ini, 'InputSources', 'SDL', 'true', ['true']);
  // Controller buttons are added next to the keyboard ones, unless a controller is already set up.
  const pad1 = Object.keys(PS2_PAD).flatMap((k) => ini.getAll('Pad1', k));
  if (!pad1.some((v) => v.includes('SDL-') && !Object.values(state[file] || {}).includes(v))) {
    if (!ini.get('Pad1', 'Type')) ini.set('Pad1', 'Type', 'DualShock2');
    for (const [k, b] of Object.entries(PS2_PAD)) {
      const v = `SDL-0/${b}`, keep = ini.getAll('Pad1', k).filter((x) => !x.startsWith('SDL-'));
      ini.setAll('Pad1', k, [...keep, v]); remember(file, 'Pad1|' + k, v);
    }
  }
  const chord = (b) => `SDL-0/Back & SDL-0/${b}`;
  const hot = { ShutdownVM: chord('Start'), SaveStateToSlot: chord('RightShoulder'), LoadStateFromSlot: chord('LeftShoulder'), HoldTurbo: chord('+RightTrigger') };
  for (const [k, v] of Object.entries(hot)) {
    const now = ini.getAll('Hotkeys', k);
    if (!now.includes(v)) { ini.setAll('Hotkeys', k, [...now.filter((x) => x && !x.startsWith('SDL-0/Back &')), v]); remember(file, 'Hotkeys|' + k, v); }
  }
  await writeIni(file, ini);
  return { args: ['-batch', '-nogui', '-fullscreen', '--', game], tuned: true };
}

/* ================= Dolphin (GameCube, Wii) ================= */
async function dolphinConfigDir(exe) {
  if (exe.startsWith('flatpak:')) return path.join(HOME, '.var', 'app', exe.slice(8), 'config', 'dolphin-emu');
  const dir = path.dirname(exe);
  if (process.platform === 'win32') {
    if (await exists(path.join(dir, 'portable.txt'))) return path.join(dir, 'User', 'Config');
    if (await exists(path.join(DOCS, 'Dolphin Emulator'))) return path.join(DOCS, 'Dolphin Emulator', 'Config');
    return path.join(APPDATA, 'Dolphin Emulator', 'Config');
  }
  if (process.platform === 'darwin') return path.join(MAC_SUPPORT, 'Dolphin', 'Config');
  return path.join(XDG_CONFIG, 'dolphin-emu');
}
// Every binding answers to both the controller (XInput) and Dolphin's usual keyboard keys.
const KB = (k) => `\`DInput/0/Keyboard Mouse:${k}\``, XI = (k) => `\`${k}\``;
const or = (...a) => a.join(' | ');
function gcPadSection() {
  return {
    Device: 'XInput/0/Gamepad',
    'Buttons/A': or(XI('Button A'), KB('X')), 'Buttons/B': or(XI('Button B'), KB('Z')), 'Buttons/X': or(XI('Button X'), KB('C')),
    'Buttons/Y': or(XI('Button Y'), KB('S')), 'Buttons/Z': or(XI('Shoulder R'), KB('D')), 'Buttons/Start': or(XI('Start'), KB('RETURN')),
    'Main Stick/Up': or(XI('Left Y+'), KB('UP')), 'Main Stick/Down': or(XI('Left Y-'), KB('DOWN')), 'Main Stick/Left': or(XI('Left X-'), KB('LEFT')),
    'Main Stick/Right': or(XI('Left X+'), KB('RIGHT')), 'Main Stick/Modifier': KB('LSHIFT'), 'Main Stick/Calibration': '100.00 101.96 108.24 112.26 122.26 118.12 108.24 101.96 100.00 101.96 105.80 112.26 122.26 112.26 108.24 101.96 100.00 101.96 108.24 116.27 122.26 118.12 108.24 101.96 100.00 101.96 105.80 112.26 122.26 112.26 108.24 101.96',
    'C-Stick/Up': or(XI('Right Y+'), KB('I')), 'C-Stick/Down': or(XI('Right Y-'), KB('K')), 'C-Stick/Left': or(XI('Right X-'), KB('J')), 'C-Stick/Right': or(XI('Right X+'), KB('L')),
    'C-Stick/Modifier': KB('LCONTROL'),
    'Triggers/L': or(XI('Trigger L'), KB('Q')), 'Triggers/R': or(XI('Trigger R'), KB('W')), 'Triggers/L-Analog': XI('Trigger L'), 'Triggers/R-Analog': XI('Trigger R'),
    'D-Pad/Up': or(XI('Pad N'), KB('T')), 'D-Pad/Down': or(XI('Pad S'), KB('G')), 'D-Pad/Left': or(XI('Pad W'), KB('F')), 'D-Pad/Right': or(XI('Pad E'), KB('H')),
    'Rumble/Motor': XI('Motor L')
  };
}
function wiimoteSection() {
  return {
    Source: '1', Device: 'XInput/0/Gamepad', Extension: 'Nunchuk',
    'Buttons/A': or(XI('Button A'), KB('Click 0')), 'Buttons/B': or(XI('Trigger R'), KB('Click 1')), 'Buttons/1': or(XI('Button X'), KB('1')),
    'Buttons/2': or(XI('Button Y'), KB('2')), 'Buttons/-': or(XI('Back'), KB('Q')), 'Buttons/+': or(XI('Start'), KB('E')), 'Buttons/Home': or(XI('Thumb R'), KB('RETURN')),
    'D-Pad/Up': or(XI('Pad N'), KB('UP')), 'D-Pad/Down': or(XI('Pad S'), KB('DOWN')), 'D-Pad/Left': or(XI('Pad W'), KB('LEFT')), 'D-Pad/Right': or(XI('Pad E'), KB('RIGHT')),
    'IR/Up': or(XI('Right Y+'), KB('Cursor Y-')), 'IR/Down': or(XI('Right Y-'), KB('Cursor Y+')), 'IR/Left': or(XI('Right X-'), KB('Cursor X-')), 'IR/Right': or(XI('Right X+'), KB('Cursor X+')),
    'Shake/X': or(XI('Button B'), KB('Click 2')), 'Shake/Y': or(XI('Button B'), KB('Click 2')), 'Shake/Z': or(XI('Button B'), KB('Click 2')),
    'Nunchuk/Buttons/C': or(XI('Shoulder L'), KB('C')), 'Nunchuk/Buttons/Z': or(XI('Trigger L'), KB('Z')),
    'Nunchuk/Stick/Up': or(XI('Left Y+'), KB('W')), 'Nunchuk/Stick/Down': or(XI('Left Y-'), KB('S')), 'Nunchuk/Stick/Left': or(XI('Left X-'), KB('A')), 'Nunchuk/Stick/Right': or(XI('Left X+'), KB('D')),
    'Rumble/Motor': XI('Motor L')
  };
}
// Writes a whole controller section if it is missing or still exactly what SuperHeat wrote.
function claimSection(file, ini, sec, values) {
  const id = sec + '|*', current = ini.range(sec) ? ini.lines.slice(...ini.range(sec)).join('\n') : null;
  if (current !== null && current !== mine(file, id)) return false;
  for (const [k, v] of Object.entries(values)) ini.set(sec, k, v);
  remember(file, id, ini.lines.slice(...ini.range(sec)).join('\n'));
  return true;
}
async function tuneDolphin(exe, game, ctx) {
  const dir = await dolphinConfigDir(exe);
  const main = path.join(dir, 'Dolphin.ini');
  let r = await readIni(main, ' = ');
  claim(main, r.ini, 'Display', 'Fullscreen', 'True', ['False']);
  claim(main, r.ini, 'Interface', 'ConfirmStop', 'False', ['True']);
  claim(main, r.ini, 'Interface', 'PauseOnFocusLost', 'False', ['False']);
  if (r.ini.get('Analytics', 'PermissionAsked') === undefined) r.ini.set('Analytics', 'PermissionAsked', 'True'); // no first-run question
  await writeIni(main, r.ini);
  const gfx = path.join(dir, 'GFX.ini');
  r = await readIni(gfx, ' = ');
  claim(gfx, r.ini, 'Settings', 'InternalResolution', String(scaleFor(ctx).gc), ['1']);
  // GameCube games are 4:3; the widescreen hack shows more of the world at 16:9. Wii games choose 16:9 themselves.
  claim(gfx, r.ini, 'Settings', 'wideScreenHack', ctx.wide && ctx.sys === 'gc' ? 'True' : 'False', ['False', 'True']);
  await writeIni(gfx, r.ini);
  // Controller layouts use XInput names, which only exist on Windows.
  if (process.platform === 'win32') {
    const gc = path.join(dir, 'GCPadNew.ini');
    r = await readIni(gc, ' = ');
    if (claimSection(gc, r.ini, 'GCPad1', gcPadSection())) await writeIni(gc, r.ini);
    const wii = path.join(dir, 'WiimoteNew.ini');
    r = await readIni(wii, ' = ');
    if (claimSection(wii, r.ini, 'Wiimote1', wiimoteSection())) await writeIni(wii, r.ini);
    const hk = path.join(dir, 'Hotkeys.ini');
    r = await readIni(hk, ' = ');
    const pad = (k) => `\`XInput/0/Gamepad:${k}\``, both = (a, b) => `(${pad(a)} & ${pad(b)})`;
    const hot = { Device: 'DInput/0/Keyboard Mouse', 'General/Open': '@(Ctrl+O)', 'General/Toggle Pause': 'F10', 'General/Toggle Fullscreen': '@(Alt+RETURN)',
      'General/Take Screenshot': 'F9', 'Emulation Speed/Disable Emulation Speed Limit': or('TAB', both('Back', 'Trigger R')),
      'General/Stop': or('ESCAPE', both('Back', 'Start')) };
    for (let i = 1; i <= 8; i++) { hot[`Load State/Load State Slot ${i}`] = `F${i}`; hot[`Save State/Save State Slot ${i}`] = `@(Shift+F${i})`; }
    hot['Load State/Load State Slot 1'] = or('F1', both('Back', 'Shoulder L'));
    hot['Save State/Save State Slot 1'] = or('@(Shift+F1)', both('Back', 'Shoulder R'));
    if (claimSection(hk, r.ini, 'Hotkeys', hot)) await writeIni(hk, r.ini);
  }
  await saveState();
  return { args: ['-b', '-e', game], tuned: true };
}

/* ================= xemu (Xbox) ================= */
async function xemuConfig(exe) {
  const local = path.join(path.dirname(exe), 'xemu.toml');
  if (await exists(local)) return local;
  if (process.platform === 'win32') return path.join(APPDATA, 'xemu', 'xemu', 'xemu.toml');
  if (process.platform === 'darwin') return path.join(MAC_SUPPORT, 'xemu', 'xemu', 'xemu.toml');
  return path.join(XDG_DATA, 'xemu', 'xemu', 'xemu.toml');
}
async function tuneXemu(exe, game, ctx) {
  const file = await xemuConfig(exe);
  const { ini, existed } = await readIni(file, ' = ');
  // xemu needs the Xbox's own files first; its setup screen asks for them. Leave that until it's done.
  const boot = ini.get('sys.files', 'bootrom_path');
  if (!existed || !boot || boot === "''" || boot === '""') return { args: ['-dvd_path', game], firstRun: 'xemu' };
  claim(file, ini, 'display.window', 'fullscreen_on_startup', 'true', ['false']);
  claim(file, ini, 'display.quality', 'surface_scale', String(scaleFor(ctx).xbox), ['1']);
  claim(file, ini, 'general', 'show_welcome', 'false', ['true']);
  await writeIni(file, ini);
  return { args: ['-dvd_path', game], tuned: true };
}

/* ================= Xenia (Xbox 360) ================= */
// Xenia already opens full screen and picks up controllers by itself.
const tuneXenia = async (exe, game) => ({ args: [game, '--fullscreen=true'], tuned: true });

const TUNERS = { azahar: tuneAzahar, pcsx2: tunePcsx2, dolphin: tuneDolphin, xemu: tuneXemu, xenia: tuneXenia };

async function prepare(app, key, exe, game, opts = {}) {
  const fn = TUNERS[key];
  if (!fn) return null;
  if (!state) await loadState(app.getPath('userData'));
  const ctx = { pad: !!opts.pad, gpu: await detectGpu(app), sys: String(opts.sys || ''), wide: opts.wide !== false, preset: ['smooth', 'sharp', 'max'].includes(opts.preset) ? opts.preset : 'sharp' };
  const out = await fn(exe, game, ctx);
  await saveState();
  return out;
}

module.exports = { prepare, Ini, _internal: { tuneAzahar, tunePcsx2, tuneDolphin, tuneXemu, loadState, setGpu: (g) => { gpuTier = g; } } };
