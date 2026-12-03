/* SuperHeat Pokémon randomizer.
   Makes a randomized copy of a Gen 1–3 Pokémon game: starters, wild Pokémon and trainer teams.
   The original file is never changed. The way each game's data is read follows
   Universal Pokémon Randomizer ZX (GPL-3.0), whose table locations are in pokerando-data.js. */
(function () {
  const D = window.PKR_DATA;
  const LEGENDS = new Set([144, 145, 146, 150, 151, 243, 244, 245, 249, 250, 251, 377, 378, 379, 380, 381, 382, 383, 384, 385, 386]);
  const UNOWN = 201, MEW = 151, DEOXYS = 386, MAROWAK = 105;
  const TRAP_ABILITIES = new Set([23, 42, 71]); // Shadow Tag, Magnet Pull, Arena Trap

  // ---- small helpers ----
  const ascii = (r, o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = r[o + i]; if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
  const w16 = (r, o) => r[o] | (r[o + 1] << 8);
  const put16 = (r, o, v) => { r[o] = v & 0xff; r[o + 1] = (v >> 8) & 0xff; };
  const ptr3 = (r, o) => ((r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24)) >>> 0) - 0x8000000;
  const gbOff = (bank, p) => (p < 0x4000 ? p : (p % 0x4000) + bank * 0x4000);
  const bankOf = o => Math.floor(o / 0x4000);
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function findBytes(r, hex, from = 0) {
    const pat = hex.match(/../g).map(h => parseInt(h, 16));
    outer: for (let i = from; i <= r.length - pat.length; i++) { for (let j = 0; j < pat.length; j++) if (r[i + j] !== pat[j]) continue outer; return i; }
    return -1;
  }
  class Bad extends Error {}
  const need = (ok, what) => { if (!ok) throw new Bad(what); };

  // ---- which game is this? ----
  function identify(r) {
    if (r.length >= 0x150 && r.length <= 0x400000) {
      const title = ascii(r, 0x134, 16), code = ascii(r, 0x13f, 4), ver = r[0x14c], jp = r[0x14a];
      for (const g of D.games) {
        if (g.gen === 1 && title === g.title && ver === g.version && jp === 1) return g;
        if (g.gen === 2 && code === g.code && ver === g.version && jp === 1) return g;
      }
    }
    if (r.length >= 0xc0) {
      const code = ascii(r, 0xac, 4), ver = r[0xbc];
      for (const g of D.games) if (g.gen === 3 && code === g.code && ver === g.version) return g;
    }
    return null;
  }

  // ---- species tables for each game ----
  // Every game speaks its own species numbers ("native"); the pool maps them to national dex numbers and strength.
  function speciesFor(r, g) {
    const sp = new Map(); // native -> {nat, bst, trap}
    if (g.gen === 1) {
      for (let id = 1; id <= g.internalCount; id++) {
        const nat = r[g.dexOrder + id - 1];
        if (nat < 1 || nat > 151) continue;
        const o = (nat === MEW && !g.yellow) ? g.mewStats : g.stats + (nat - 1) * 28;
        need(r[o] === nat, 'stats table');
        sp.set(id, { nat, bst: r[o + 1] + r[o + 2] + r[o + 3] + r[o + 4] + r[o + 5] });
      }
    } else if (g.gen === 2) {
      for (let nat = 1; nat <= 251; nat++) {
        const o = g.stats + (nat - 1) * 32;
        need(r[o] === nat, 'stats table');
        sp.set(nat, { nat, bst: r[o + 1] + r[o + 2] + r[o + 3] + r[o + 4] + r[o + 5] + r[o + 6] });
      }
    } else {
      const stats = g.stats != null ? g.stats : ptr3(r, 0x1bc);
      need(stats > 0 && stats < r.length, 'stats table');
      for (let id = 1; id <= 411; id++) {
        const nat = D.gen3ToNat[id];
        if (!nat) continue;
        const o = stats + id * 28;
        sp.set(id, { nat, bst: r[o] + r[o + 1] + r[o + 2] + r[o + 3] + r[o + 4] + r[o + 5], trap: TRAP_ABILITIES.has(r[o + 22]) || TRAP_ABILITIES.has(r[o + 23]) });
      }
      // sanity: Bulbasaur 318, Treecko 310
      need(sp.get(1).bst === 318, 'stats table');
    }
    return sp;
  }

  function makePicker(sp, g, opts, rand) {
    const all = [...sp.keys()].filter(id => {
      const n = sp.get(id).nat;
      if (n === UNOWN) return false;                         // Unown forms break outside the Ruins
      if (g.gen === 3 && (n === MEW || n === DEOXYS)) return false; // would not obey
      if (opts.noLegends && LEGENDS.has(n)) return false;
      return true;
    });
    return function pick(orig, ban) {
      let pool = ban ? all.filter(id => !ban(id)) : all;
      const o = sp.get(orig);
      if (opts.similar && o) {
        for (let pct = 0.1; pct <= 1; pct += 0.05) {
          const near = pool.filter(id => Math.abs(sp.get(id).bst - o.bst) <= o.bst * pct);
          if (near.length >= 4) { pool = near; break; }
        }
      }
      return pool[Math.floor(rand() * pool.length)];
    };
  }
  // within one area each original species turns into one new species
  const areaMap = (pick, ban) => { const m = new Map(); return id => { if (!m.has(id)) m.set(id, pick(id, ban)); return m.get(id); }; };

  // ---- Gen 1: Red / Blue / Yellow ----
  function gen1(r, g, sp, pick, opts, log) {
    const valid = id => sp.has(id);
    if (opts.starters) {
      const now = g.starters.map(list => r[list[0]]);
      g.starters.forEach(list => list.forEach(o => need(valid(r[o]), 'starter data')));
      const chosen = [];
      g.starters.forEach((list, i) => {
        let n; do { n = pick(now[i]); } while (chosen.includes(n));
        chosen.push(n); list.forEach(o => (r[o] = n));
      });
      log.starters = chosen.map(id => sp.get(id).nat);
      // "So! You want <NAME>?" in Professor Oak's lab
      g.starterText.forEach((o, i) => {
        const name = []; const no = g.names + (chosen[i] - 1) * g.nameLen;
        for (let k = 0; k < g.nameLen && r[no + k] !== 0x50; k++) name.push(r[no + k]);
        const txt = [...enc('So! You want'), 0x4f, ...name, 0xe6, 0x57];
        let old = 0; while (o + old < r.length && r[o + old] !== 0x57 && old < 80) old++;
        if (txt.length <= old + 1) txt.forEach((b, k) => (r[o + k] = b));
      });
    }
    if (opts.wild) {
      let t = g.wild, map = -1; const bank = bankOf(t), seen = new Set();
      while (w16(r, t) !== 0xffff) {
        map++;
        let o = gbOff(bank, w16(r, t)); t += 2;
        need(o > 0 && o < r.length, 'wild data');
        if (seen.has(o)) continue; seen.add(o);
        const ban = map >= 0x90 && map <= 0x94 ? id => sp.get(id).nat === MAROWAK : null; // Pokémon Tower ghost
        for (let a = 0; a < 2; a++) {
          const rate = r[o++];
          if (rate) { const m = areaMap(pick, ban); for (let s = 0; s < 10; s++, o += 2) { need(valid(r[o + 1]), 'wild data'); r[o + 1] = m(r[o + 1]); } }
        }
        log.wild++;
      }
      // fishing
      const fish = id => pick(id, id2 => sp.get(id2).nat === MAROWAK);
      if (valid(r[g.oldRod + 1])) r[g.oldRod + 1] = fish(r[g.oldRod + 1]);
      for (let s = 0; s < 2; s++) { const o = g.goodRod + s * 2 + 1; if (valid(r[o])) r[o] = fish(r[o]); }
      let o = g.superRod;
      if (g.yellow) {
        while (r[o] !== 0xff && o < r.length) { o++; const m = areaMap(pick); for (let s = 0; s < 4; s++, o += 2) if (valid(r[o])) r[o] = m(r[o]); }
      } else {
        const sb = bankOf(o), done = new Set();
        while (r[o] !== 0xff && o < r.length) {
          o++; let so = gbOff(sb, w16(r, o)); o += 2;
          if (done.has(so)) continue; done.add(so);
          const n = r[so++], m = areaMap(pick);
          for (let s = 0; s < n && s < 10; s++, so += 2) if (valid(r[so + 1])) r[so + 1] = m(r[so + 1]);
        }
      }
    }
    if (opts.trainers) {
      const base = g.trainers, bank = bankOf(base);
      for (let c = 1; c < g.trainerCounts.length; c++) {
        let o = gbOff(bank, w16(r, base + (c - 1) * 2));
        for (let n = 0; n < g.trainerCounts[c]; n++) {
          const kind = r[o++];
          if (kind === 0xff) { while (r[o] !== 0) { need(valid(r[o + 1]), 'trainer data'); r[o + 1] = pick(r[o + 1]); o += 2; } }
          else { while (r[o] !== 0) { need(valid(r[o]), 'trainer data'); r[o] = pick(r[o]); o++; } }
          o++; log.trainers++;
        }
      }
    }
  }
  // English Game Boy text: A–Z 0x80…, a–z 0xA0…, space 0x7F, ! 0xE7, ? 0xE6, . 0xE8
  function enc(s) {
    return [...s].map(ch => {
      if (ch >= 'A' && ch <= 'Z') return 0x80 + ch.charCodeAt(0) - 65;
      if (ch >= 'a' && ch <= 'z') return 0xa0 + ch.charCodeAt(0) - 97;
      return { ' ': 0x7f, '!': 0xe7, '?': 0xe6, '.': 0xe8 }[ch];
    });
  }

  // ---- Gen 2: Gold / Silver / Crystal ----
  function gen2(r, g, sp, pick, opts, log) {
    const valid = id => sp.has(id);
    if (opts.starters) {
      const now = g.starters.map(list => r[list[0]]);
      g.starters.forEach(list => list.forEach(o => need(valid(r[o]), 'starter data')));
      const chosen = [];
      g.starters.forEach((list, i) => { let n; do { n = pick(now[i]); } while (chosen.includes(n)); chosen.push(n); list.forEach(o => (r[o] = n)); });
      log.starters = chosen.slice();
      g.starterText.forEach((o, i) => {
        const name = []; const no = g.names + (chosen[i] - 1) * g.nameLen;
        for (let k = 0; k < g.nameLen && r[no + k] !== 0x50; k++) name.push(r[no + k]);
        const txt = [...name, 0xe6, 0x57];
        let old = 0; while (o + old < r.length && r[o + old] !== 0x57 && old < 40) old++;
        if (txt.length <= old + 1) txt.forEach((b, k) => (r[o + k] = b));
      });
    }
    if (opts.wild) {
      let o = g.wild;
      for (let part = 0; part < 3; part++) {
        while (r[o] !== 0xff) { // land: map bank, map, 3 rates, then 3 times of day x 7 slots
          const m = areaMap(pick);
          for (let s = 0; s < 21; s++) { const so = o + 5 + s * 2 + 1; need(valid(r[so]), 'wild data'); r[so] = m(r[so]); }
          o += 5 + 42; log.wild++;
        }
        o++;
        while (r[o] !== 0xff) { // water: bank, map, rate, 3 slots
          const m = areaMap(pick);
          for (let s = 0; s < 3; s++) { const so = o + 3 + s * 2 + 1; need(valid(r[so]), 'wild data'); r[so] = m(r[so]); }
          o += 3 + 6; log.wild++;
        }
        o++;
      }
      o = g.fishing;
      for (let k = 0; k < 12; k++) { const m = areaMap(pick); for (let i = 0; i < 11; i++, o += 3) if (r[o + 1]) { need(valid(r[o + 1]), 'fishing data'); r[o + 1] = m(r[o + 1]); } }
      for (let k = 0; k < 11; k++) { const m = areaMap(pick); for (let i = 0; i < 4; i++, o += 2) if (valid(r[o])) r[o] = m(r[o]); }
      o = g.headbutt;
      for (let k = 0; k < g.headbuttCount; k++) { const m = areaMap(pick); while (r[o] !== 0xff) { if (valid(r[o + 1])) r[o + 1] = m(r[o + 1]); o += 3; } o++; }
      o = g.bcc; { const m = areaMap(pick); while (r[o] !== 0xff) { if (valid(r[o + 1])) r[o + 1] = m(r[o + 1]); o += 4; } }
    }
    if (opts.trainers) {
      const base = g.trainers, bank = bankOf(base);
      for (let c = 0; c < g.trainerClasses; c++) {
        let o = gbOff(bank, w16(r, base + c * 2));
        for (let n = 0; n < g.trainerCounts[c]; n++) {
          let len = 0; while (r[o + len] !== 0x50 && len < 20) len++;
          need(len < 20, 'trainer data');
          o += len + 1;
          const kind = r[o++];
          need(kind <= 3, 'trainer data');
          while (r[o] !== 0xff) {
            need(valid(r[o + 1]), 'trainer data');
            r[o + 1] = pick(r[o + 1]); o += 2;
            if (kind & 2) o++;
            if (kind & 1) o += 4;
          }
          o++; log.trainers++;
        }
      }
    }
  }

  // ---- Gen 3: Ruby / Sapphire / Emerald / FireRed / LeafGreen ----
  function gen3(r, g, sp, pick, opts, log) {
    const valid = id => sp.has(id);
    if (opts.starters) {
      const b = g.starter;
      // R/S/E keep the three starters side by side. FR/LG keep each one in Oak's lab script,
      // and next to it the rival's pick (the starter after yours).
      const main = g.type === 'FRLG' ? [b, b + 515, b + 461] : [b, b + 2, b + 4];
      const rival = g.type === 'FRLG' ? [b + 5, b + 520, b + 466] : null;
      const now = main.map(o => w16(r, o));
      now.forEach(id => need(valid(id), 'starter data'));
      if (rival) rival.forEach((o, i) => need(w16(r, o) === now[(i + 1) % 3], 'starter data'));
      const chosen = [];
      now.forEach(id => { let n; do { n = pick(id); } while (chosen.includes(n)); chosen.push(n); });
      main.forEach((o, i) => put16(r, o, chosen[i]));
      if (rival) rival.forEach((o, i) => put16(r, o, chosen[(i + 1) % 3]));
      log.starters = chosen.map(id => sp.get(id).nat);
    }
    if (opts.wild) {
      const at = findBytes(r, '0348048009E00000FFFF0000');
      need(at >= 0, 'wild data');
      let o = ptr3(r, at + 12); need(o > 0 && o < r.length, 'wild data');
      const seen = new Set(); let idx = -1;
      const ban = new Set(g.trapBan || []);
      while (!(r[o] === 0xff && r[o + 1] === 0xff)) {
        [[4, 12], [8, 5], [12, 5], [16, 10]].forEach(([p, slots]) => {
          const info = ptr3(r, o + p);
          if (info < 0 || info >= r.length || !r[info]) return;
          const data = ptr3(r, info + 4);
          if (data < 0 || data >= r.length || seen.has(data)) return;
          seen.add(data); idx++;
          const m = areaMap(pick, ban.has(idx) ? id => sp.get(id).trap : null);
          for (let s = 0; s < slots; s++) { const so = data + s * 4 + 2; const id = w16(r, so); need(valid(id), 'wild data'); put16(r, so, m(id)); }
          log.wild++;
        });
        o += 20;
      }
    }
    if (opts.trainers) {
      for (let i = 1; i < g.trainerCount; i++) {
        const t = g.trainers + i * g.trainerSize;
        const kind = r[t], count = r[t + g.trainerSize - 8], p = ptr3(r, t + g.trainerSize - 4);
        if (!count) continue;
        need(kind <= 3 && p > 0 && p < r.length, 'trainer data');
        const size = kind & 1 ? 16 : 8;
        for (let k = 0; k < count; k++) { const so = p + k * size + 4; const id = w16(r, so); need(valid(id), 'trainer data'); put16(r, so, pick(id)); }
        log.trainers++;
      }
    }
  }

  function gbChecksum(r) { let s = 0; for (let i = 0; i < r.length; i++) if (i !== 0x14e && i !== 0x14f) s += r[i]; r[0x14e] = (s >> 8) & 0xff; r[0x14f] = s & 0xff; }

  /** Which supported game is this file? Returns {name, gen} or null. */
  function detect(bytes) { const g = identify(bytes); return g ? { name: g.name, gen: g.gen } : null; }

  /** Returns {rom, game, seed, starters:[names], wild, trainers}. Throws with a readable message if the game can't be randomized. */
  function randomize(bytes, options) {
    const opts = Object.assign({ starters: true, wild: true, trainers: true, similar: true, noLegends: true, seed: (Math.random() * 1e9) | 0 }, options || {});
    const g = identify(bytes);
    if (!g) throw new Error('This isn\'t a supported Pokémon game. The randomizer works with the English versions of Red, Blue, Yellow, Gold, Silver, Crystal, Ruby, Sapphire, Emerald, FireRed and LeafGreen.');
    const r = new Uint8Array(bytes); // a copy: the original stays untouched
    const log = { game: g.name, seed: opts.seed, starters: [], wild: 0, trainers: 0 };
    try {
      const sp = speciesFor(r, g);
      const pick = makePicker(sp, g, opts, rng(opts.seed));
      (g.gen === 1 ? gen1 : g.gen === 2 ? gen2 : gen3)(r, g, sp, pick, opts, log);
    } catch (e) {
      if (e instanceof Bad) throw new Error('This copy of ' + g.name.replace(/ \(.*/, '') + ' looks modified (its ' + e.message + ' isn\'t where it should be), so it can\'t be randomized safely.');
      throw e;
    }
    if (g.gen < 3) gbChecksum(r);
    log.starters = log.starters.map(n => D.names[n] || '?');
    return Object.assign({ rom: r }, log);
  }

  window.PokeRando = { detect, randomize };
})();
