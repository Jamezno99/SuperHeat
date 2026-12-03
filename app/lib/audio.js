/* SuperHeat audio: home-menu music (Neon Drive, an original 80s synthwave theme, synthesized live)
   and interface sound effects. Everything is generated with the Web Audio API: no audio files. */
(function () {
  const N = (m) => 440 * Math.pow(2, (m - 69) / 12);
  let ctx, out, musicBus, sfxBus, delayIn, verbIn, noise, pulse25, pulse12, timer = null, cur = -1, step = 0, nextT = 0, an;
  let musicVol = 0.55, sfxVol = 0.7;

  function impulse(sec) {
    const len = ctx.sampleRate * sec, b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    return b;
  }
  function pulseWave(duty) {
    const n = 64, re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    return ctx.createPeriodicWave(re, im);
  }
  function init() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    out = ctx.createGain(); out.gain.value = 1; out.connect(comp); comp.connect(ctx.destination);
    an = ctx.createAnalyser(); an.fftSize = 128; comp.connect(an);
    musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(out);
    sfxBus = ctx.createGain(); sfxBus.gain.value = sfxVol; sfxBus.connect(out);
    // echo
    const d = ctx.createDelay(1.5), fb = ctx.createGain(), lp = ctx.createBiquadFilter();
    d.delayTime.value = 0.36; fb.gain.value = 0.33; lp.type = 'lowpass'; lp.frequency.value = 2800;
    delayIn = ctx.createGain(); delayIn.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(musicBus);
    // reverb
    const v = ctx.createConvolver(); v.buffer = impulse(2.4);
    verbIn = ctx.createGain(); verbIn.connect(v); v.connect(musicBus);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    pulse25 = pulseWave(0.25); pulse12 = pulseWave(0.125);
    return ctx;
  }

  /* ---------- instruments ---------- */
  function env(g, t, a, peak, dur, rel) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a, dur) + rel);
  }
  function route(node, bus, o) {
    node.connect(bus);
    if (o.echo) { const s = ctx.createGain(); s.gain.value = o.echo; node.connect(s); s.connect(delayIn); }
    if (o.verb) { const s = ctx.createGain(); s.gain.value = o.verb; node.connect(s); s.connect(verbIn); }
  }
  // A synth voice: o = {type, gain, a, rel, cut, cutEnv, q, detune, voices, vib, glide, bus}
  function tone(t, midi, dur, o) {
    const bus = o.bus || musicBus;
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = o.q || 0.8;
    const cut = o.cut || 4000;
    if (o.cutEnv) { f.frequency.setValueAtTime(cut * o.cutEnv, t); f.frequency.exponentialRampToValueAtTime(cut, t + Math.min(0.25, dur)); }
    else f.frequency.value = cut;
    f.connect(g); route(g, bus, o);
    const voices = o.voices || 1, end = t + dur + (o.rel || 0.1) + 0.05;
    for (let k = 0; k < voices; k++) {
      const osc = ctx.createOscillator();
      if (o.type === 'pulse25') osc.setPeriodicWave(pulse25);
      else if (o.type === 'pulse12') osc.setPeriodicWave(pulse12);
      else osc.type = o.type || 'sawtooth';
      osc.frequency.value = N(midi);
      if (o.glide) { osc.frequency.setValueAtTime(N(midi + o.glide), t); osc.frequency.exponentialRampToValueAtTime(N(midi), t + 0.06); }
      osc.detune.value = voices > 1 ? (k - (voices - 1) / 2) * (o.detune || 12) : (o.detune0 || 0);
      if (o.vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 5.5; lg.gain.value = o.vib; l.connect(lg); lg.connect(osc.detune); l.start(t + 0.15); l.stop(end); }
      osc.connect(f); osc.start(t); osc.stop(end);
    }
    env(g, t, o.a || 0.005, (o.gain || 0.1) / Math.sqrt(voices), dur, o.rel || 0.1);
  }
  function chord(t, notes, dur, o) { notes.forEach((n) => tone(t, n, dur, o)); }
  function noiseHit(t, o) {
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = o.ft || 'highpass'; f.frequency.value = o.f || 7000; f.Q.value = o.q || 0.7;
    const g = ctx.createGain(); src.connect(f); f.connect(g); route(g, o.bus || musicBus, o);
    env(g, t, 0.001, o.gain || 0.1, o.hold || 0, o.dec || 0.05);
    if (o.gate) { g.gain.cancelScheduledValues(t + o.gate); g.gain.setValueAtTime(0.0001, t + o.gate); }
    src.start(t, Math.random() * 0.5); src.stop(t + (o.hold || 0) + (o.dec || 0.05) + 0.05);
  }
  function kick(t, g = 0.9, o = {}) {
    const osc = ctx.createOscillator(), gn = ctx.createGain();
    osc.type = o.square ? 'square' : 'sine';
    osc.frequency.setValueAtTime(o.f0 || 150, t); osc.frequency.exponentialRampToValueAtTime(o.f1 || 42, t + (o.sweep || 0.12));
    osc.connect(gn); gn.connect(musicBus); env(gn, t, 0.002, g, 0, o.dec || 0.32);
    osc.start(t); osc.stop(t + (o.dec || 0.32) + 0.05);
  }
  function snare(t, g = 0.35, o = {}) {
    noiseHit(t, { ft: 'bandpass', f: o.f || 1900, q: 0.6, gain: g, dec: o.dec || 0.16, verb: o.verb || 0.2, gate: o.gate });
    const osc = ctx.createOscillator(), gn = ctx.createGain(); osc.type = 'triangle'; osc.frequency.value = o.tone || 190;
    osc.connect(gn); route(gn, musicBus, { verb: o.verb || 0.2 }); env(gn, t, 0.001, g * 0.6, 0, 0.09); osc.start(t); osc.stop(t + 0.15);
  }
  function clap(t, g = 0.3, verb = 0.25) { [0, 0.011, 0.023].forEach((d, i) => noiseHit(t + d, { ft: 'bandpass', f: 1300, q: 1.2, gain: g, dec: i === 2 ? 0.14 : 0.02, verb })); }
  function hat(t, g = 0.06, open = false) { noiseHit(t, { f: 8000, gain: g, dec: open ? 0.22 : 0.04 }); }
  const on = (pat, i) => pat[i % pat.length] === 'x';
  const mel = (list, s, len) => list.filter((n) => n[0] === s % len);

  /* ---------- the menu theme (original composition) ---------- */
  const TRACKS = [
    {
      name: 'Neon Drive', genre: 'Synthwave', era: '1980s',
      desc: 'Night-drive synth-pop: gated drums, pulsing octave bass, shimmering arpeggios and a soaring saw lead.',
      bpm: 98,
      tick(s, t, sd) {
        const L = 128, i = s % 16, bar = Math.floor(s / 16) % 8;
        const CH = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]][bar % 4], R = [33, 29, 36, 31][bar % 4];
        if (i === 0 || i === 8) kick(t, 0.95);
        if (i === 4 || i === 12) snare(t, 0.32, { verb: 0.9, gate: 0.28, dec: 0.5 });
        if (i % 2 === 0) hat(t, i % 4 === 2 ? 0.05 : 0.025);
        if (i % 2 === 0) tone(t, R + (i % 4 === 2 ? 24 : 12), sd * 1.6, { type: 'sawtooth', gain: 0.16, cut: 700, cutEnv: 3, rel: 0.05 });
        if (i === 0) chord(t, CH, sd * 15, { type: 'sawtooth', voices: 3, detune: 14, gain: 0.05, a: 0.4, rel: 0.8, cut: 1600, verb: 0.5 });
        tone(t, CH[i % 3] + 24, sd * 0.8, { type: 'square', gain: 0.022, cut: 3200, rel: 0.05, echo: 0.45 });
        mel([[64, 76, 6], [70, 74, 2], [72, 72, 4], [76, 69, 4], [80, 72, 4], [84, 74, 4], [88, 76, 6], [94, 77, 2], [96, 79, 8], [104, 76, 4], [108, 72, 4], [112, 74, 6], [118, 71, 2], [120, 74, 4], [124, 79, 4]], s, L)
          .forEach((n) => tone(t, n[1], sd * n[2] * 0.95, { type: 'sawtooth', voices: 2, detune: 9, gain: 0.07, cut: 2600, vib: 14, a: 0.02, rel: 0.25, echo: 0.35, verb: 0.3 }));
      }
    }
  ];

  function schedule() {
    const tr = TRACKS[cur]; if (!tr) return;
    const sd = 60 / tr.bpm / 4;
    while (nextT < ctx.currentTime + 0.15) {
      const sw = step % 2 ? (tr.swing || 0) * sd : 0;
      try { tr.tick(step, nextT + sw, sd); } catch (e) { /* keep the loop alive */ }
      step++; nextT += sd;
    }
  }
  function play(i) {
    if (!init()) return;
    ctx.resume();
    if (timer) clearInterval(timer);
    cur = i; step = 0; nextT = ctx.currentTime + 0.1;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(0.0001, ctx.currentTime);
    musicBus.gain.exponentialRampToValueAtTime(Math.max(0.0001, musicVol), ctx.currentTime + 1.2);
    timer = setInterval(schedule, 25); schedule();
  }
  function stop(fade = 0.6) {
    if (!ctx || !timer) { cur = -1; return; }
    const tm = timer; timer = null; cur = -1;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.setValueAtTime(Math.max(0.0001, musicBus.gain.value), ctx.currentTime);
    musicBus.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + fade);
    setTimeout(() => clearInterval(tm), fade * 1000 + 50);
  }

  /* ---------- interface sound effects ---------- */
  function blip(t, f1, f2, dur, type, g) {
    const o = ctx.createOscillator(), gn = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f1, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    o.connect(gn); gn.connect(sfxBus); env(gn, t, 0.003, g, dur * 0.3, dur * 0.7); o.start(t); o.stop(t + dur + 0.05);
  }
  const SFX = {
    move: (t) => blip(t, 1320, 1180, 0.05, 'triangle', 0.12),
    select: (t) => { blip(t, 660, 0, 0.07, 'square', 0.06); blip(t + 0.06, 990, 0, 0.12, 'square', 0.06); },
    back: (t) => { blip(t, 740, 0, 0.06, 'triangle', 0.12); blip(t + 0.055, 494, 0, 0.1, 'triangle', 0.12); },
    open: (t) => noiseHit(t, { ft: 'bandpass', f: 1200, q: 0.8, gain: 0.07, hold: 0.08, dec: 0.18, bus: sfxBus }),
    toast: (t) => { blip(t, 1568, 0, 0.12, 'sine', 0.08); blip(t + 0.08, 2093, 0, 0.2, 'sine', 0.06); },
    filter: (t) => blip(t, 520, 780, 0.08, 'square', 0.05),
    start: (t) => { [523, 659, 784, 1047].forEach((f, k) => blip(t + k * 0.06, f, 0, 0.18, 'square', 0.05)); blip(t, 110, 880, 0.5, 'sawtooth', 0.03); },
    profile: (t) => { [392, 523, 659, 784, 1047].forEach((f, k) => blip(t + k * 0.07, f, 0, 0.25, 'triangle', 0.1)); },
    error: (t) => { blip(t, 220, 0, 0.1, 'square', 0.06); blip(t + 0.12, 196, 0, 0.16, 'square', 0.06); },
    boot: (t) => {
      noiseHit(t, { ft: 'lowpass', f: 900, gain: 0.25, dec: 0.08, bus: sfxBus });
      blip(t, 60, 40, 0.5, 'sine', 0.4);
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 15625; o.connect(g); g.connect(sfxBus); env(g, t + 0.1, 0.2, 0.004, 1.2, 0.8); o.start(t); o.stop(t + 2.4);
      [[523, 659, 784], [587, 740, 880], [659, 831, 988, 1319]].forEach((c, k) => c.forEach((f) => blip(t + 1.35 + k * 0.16, f, 0, k === 2 ? 1.6 : 0.3, 'triangle', 0.07)));
    },
    off: (t) => { blip(t, 600, 60, 0.35, 'sine', 0.2); noiseHit(t, { ft: 'lowpass', f: 1500, gain: 0.1, dec: 0.2, bus: sfxBus }); }
  };
  function sfx(name) {
    if (!sfxVol || !init() || !SFX[name]) return;
    if (ctx.state !== 'running') ctx.resume();
    try { SFX[name](ctx.currentTime + 0.005); } catch (e) { /* ignore */ }
  }

  window.SHAudio = {
    tracks: TRACKS.map(({ name, genre, era, desc, bpm }) => ({ name, genre, era, desc, bpm })),
    play, stop, sfx,
    unlock: () => { if (init() && ctx.state !== 'running') ctx.resume(); },
    playing: () => cur,
    setMusicVolume(v) { musicVol = v; if (ctx && timer) { musicBus.gain.cancelScheduledValues(ctx.currentTime); musicBus.gain.setTargetAtTime(Math.max(0.0001, v), ctx.currentTime, 0.1); } },
    setSfxVolume(v) { sfxVol = v; if (sfxBus) sfxBus.gain.value = v; },
    levels() { if (!an) return null; const a = new Uint8Array(an.frequencyBinCount); an.getByteFrequencyData(a); return a; }
  };
})();
