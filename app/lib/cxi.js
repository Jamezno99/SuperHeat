/* SuperHeat: wrap a 3DS .cxi (NCCH executable) in a .3ds (CCI / NCSD) card image.
   Layout follows 3dbrew's NCSD page: NCSD header, card info header, initial data,
   0xFF fill to 0x4000, then the .cxi unchanged as partition 0.
   Works in the browser and in Node (the desktop app requires this same file). */
(function (root) {
  'use strict';
  var NCSD_HEADER = 0x4000, UNIT = 0x200;
  function u32(b, o) { return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0; }
  function u64(b, o) { return u32(b, o) + u32(b, o + 4) * 4294967296; }
  function put32(b, o, v) { b[o] = v & 255; b[o + 1] = v >>> 8 & 255; b[o + 2] = v >>> 16 & 255; b[o + 3] = v >>> 24 & 255; }
  function ascii(b, s, e) { var t = ''; for (var i = s; i < e && b[i]; i++) t += String.fromCharCode(b[i]); return t; }
  function hex64(b, o) { var t = ''; for (var i = 7; i >= 0; i--) t += (b[o + i] < 16 ? '0' : '') + b[o + i].toString(16); return t.toUpperCase(); }

  /* h: the first 0x400 bytes (or more) of the .cxi. fileSize: its size in bytes. */
  function parse(h, fileSize) {
    if (!h || h.length < 0x200 || ascii(h, 0x100, 0x104) !== 'NCCH')
      throw new Error("This isn't a 3DS .cxi file (no NCCH header)");
    var flags = h.subarray(0x188, 0x190);
    var unit = UNIT * Math.pow(2, flags[6]);
    var size = u32(h, 0x104) * unit;
    if (!size) throw new Error('This .cxi file has an empty header');
    if (fileSize != null && fileSize < size) throw new Error('This .cxi file looks cut off (it is smaller than its header says)');
    if (!(flags[5] & 2)) throw new Error('This file is NCCH data, not a game (.cxi). Only game executables can be converted');
    var encrypted = !(flags[7] & 4);
    var info = {
      size: size,
      unit: unit,
      titleId: hex64(h, 0x118),
      productCode: ascii(h, 0x150, 0x160),
      version: h[0x112] | h[0x113] << 8,
      encrypted: encrypted,
      saveSize: null
    };
    // The extended header (right after the NCCH header) holds the save size, readable when decrypted
    if (!encrypted && h.length >= 0x200 + 0x1C8 && u32(h, 0x180) >= 0x400) info.saveSize = u64(h, 0x200 + 0x1C0);
    return info;
  }

  /* Builds the 0x4000-byte NCSD header for a card image made of NCCH partitions.
     parts: [{index (0 game, 1 manual, 2 Download Play), h (first bytes of that NCCH), size (its file size)}].
     Partitions follow the header in index order. Returns {bytes, info (the game's), parts: [{index, offset, size}]}. */
  function build(parts) {
    parts = parts.slice().sort(function (a, b) { return a.index - b.index; });
    if (!parts.length || parts[0].index !== 0) throw new Error('The game itself is missing (no content 0)');
    var main = parts[0], info = parse(main.h, main.size);
    var o = new Uint8Array(NCSD_HEADER), at = NCSD_HEADER / UNIT, laid = [];
    // 0x000-0x0FF signature: left empty (not checked by emulators or custom firmware)
    o.set([0x4E, 0x43, 0x53, 0x44], 0x100);           // 'NCSD'
    o.set(main.h.subarray(0x118, 0x120), 0x108);      // media ID = title ID
    // 0x110 FS types and 0x118 crypt types: all zero for a card image
    for (var k = 0; k < parts.length; k++) {
      var p = parts[k], pi = k === 0 ? info : parseData(p.h, p.size);
      if (p.index > 7) continue;
      if (pi.unit !== UNIT) throw new Error('Unusual media unit size in this game');
      var units = pi.size / UNIT;
      put32(o, 0x120 + p.index * 8, at);              // partition offset
      put32(o, 0x124 + p.index * 8, units);           // partition length
      o.set(p.h.subarray(0x108, 0x110), 0x190 + p.index * 8); // partition ID
      laid.push({ index: p.index, offset: at * UNIT, size: pi.size });
      at += units;
    }
    var imageUnits = at;
    put32(o, 0x104, imageUnits);
    o.set(main.h.subarray(0x160, 0x180), 0x160);      // extended header hash
    var card2 = info.saveSize != null && info.saveSize > 0x100000;   // big saves live on the card itself
    o[0x188 + 3] = card2 ? 2 : info.saveSize === 0 ? 2 : 1;          // save chip: 1 NOR flash, 2 none
    o[0x188 + 4] = 1;                                 // platform: CTR (3DS)
    o[0x188 + 5] = card2 ? 2 : 1;                     // media type: Card1 / Card2
    o[0x188 + 6] = 0;                                 // media unit 0x200
    put32(o, 0x200, card2 ? imageUnits : 0xFFFFFFFF); // Card2 save address / Card1 marker
    put32(o, 0x300, Math.min(imageUnits * UNIT, 0xFFFFFFFF)); // filled size
    o[0x310] = info.version & 255; o[0x311] = info.version >> 8;
    o.set(main.h.subarray(0x118, 0x120), 0x1000);     // initial data seed: title ID, little-endian
    o.set(main.h.subarray(0x100, 0x200), 0x1100);     // copy of the NCCH header without signature
    o.fill(0xFF, 0x1200, NCSD_HEADER);                // what retail cards return here
    return { bytes: o, info: info, parts: laid };
  }
  // Manual and Download Play partitions are NCCH data, not executables.
  function parseData(h, fileSize) {
    if (!h || h.length < 0x200 || ascii(h, 0x100, 0x104) !== 'NCCH') throw new Error('A part of this game is damaged (no NCCH header)');
    var unit = UNIT * Math.pow(2, h[0x18E]), size = u32(h, 0x104) * unit;
    if (fileSize != null && fileSize < size) throw new Error('A part of this game looks cut off');
    return { size: size, unit: unit };
  }

  /* Returns the 0x4000-byte NCSD header to put in front of the .cxi. */
  function header(h, fileSize) {
    if (parse(h, fileSize).unit !== UNIT) throw new Error('Unusual media unit size in this .cxi');
    return build([{ index: 0, h: h, size: fileSize == null ? parse(h).size : fileSize }]);
  }

  /* ---- .cia (CTR importable archive) ---- */
  function be16(b, o) { return b[o] << 8 | b[o + 1]; }
  function be32(b, o) { return (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0; }
  var align64 = function (x) { return Math.ceil(x / 64) * 64; };
  /* h: the first 0x2020 bytes of the .cia. Returns where its title metadata (TMD) and contents are. */
  function ciaLayout(h, fileSize) {
    if (!h || h.length < 0x2020 || u32(h, 0) !== 0x2020) throw new Error("This isn't a 3DS .cia file");
    var cert = align64(0x2020), tik = cert + align64(u32(h, 8)), tmd = tik + align64(u32(h, 0xC));
    var tmdSize = u32(h, 0x10), content = tmd + align64(tmdSize), contentSize = u64(h, 0x18);
    if (fileSize != null && fileSize < content + contentSize) throw new Error('This .cia file looks cut off (it is smaller than its header says)');
    return { tmdOffset: tmd, tmdSize: tmdSize, contentOffset: content, bitmap: h.subarray(0x20, 0x2020) };
  }
  var SIG = { 0x10000: 0x200, 0x10001: 0x100, 0x10002: 0x3C, 0x10003: 0x200, 0x10004: 0x100, 0x10005: 0x3C };
  /* tmd: the TMD bytes. Returns {titleId, kind, version, contents: [{index, offset (in the .cia), size, encrypted}]}. */
  function ciaContents(layout, tmd) {
    var sig = SIG[be32(tmd, 0)];
    if (!sig) throw new Error('This .cia has damaged title data');
    var t = align64(4 + sig), id = '';
    for (var i = 0; i < 8; i++) id += (tmd[t + 0x4C + i] < 16 ? '0' : '') + tmd[t + 0x4C + i].toString(16);
    id = id.toUpperCase();
    var high = id.slice(0, 8), kind = high === '00040000' ? 'game' : high === '0004000E' ? 'update' : high === '0004008C' ? 'dlc' : high === '00040001' ? 'demo' : 'other';
    var count = be16(tmd, t + 0x9E), at = layout.contentOffset, out = [];
    for (var c = 0; c < count; c++) {
      var r = t + 0x9C4 + c * 0x30, index = be16(tmd, r + 4), type = be16(tmd, r + 6), size = be32(tmd, r + 8) * 4294967296 + be32(tmd, r + 12);
      if (!(layout.bitmap[index >> 3] & (0x80 >> (index & 7)))) continue; // not in this .cia
      out.push({ index: index, offset: at, size: size, encrypted: !!(type & 1) });
      at += size;
    }
    var v = be16(tmd, t + 0x9C);
    return { titleId: id, kind: kind, version: v, versionText: (v >> 10) + '.' + ((v >> 4) & 63), contents: out };
  }
  var CIA_WHY = { update: "This .cia is a game update, not a game. Updates can't become .3ds files: install it in Azahar or load it in the randomizer instead",
    dlc: "This .cia is DLC, not a game. DLC can't become a .3ds file: install it in Azahar instead",
    other: "This .cia isn't a game (it may be a system file or an app), so it can't become a .3ds file" };
  /* Checks a .cia can become a .3ds. Throws a plain-language error if not. */
  function ciaCheck(meta) {
    if (CIA_WHY[meta.kind]) throw new Error(CIA_WHY[meta.kind]);
    var game = meta.contents.filter(function (c) { return c.index === 0; })[0];
    if (!game) throw new Error('This .cia has no game inside it');
    if (meta.contents.some(function (c) { return c.encrypted && c.index <= 2; }))
      throw new Error('This .cia is encrypted. In GodMode9, press A on it and choose "Decrypt file", then convert that');
    return meta.contents.filter(function (c) { return c.index <= 2; });
  }

  /* ---- .3ds / .cci card images ---- */
  /* h: the first 0x200 bytes of a .3ds. Returns where the game (partition 0) starts and how big the image is. */
  function cardLayout(h, fileSize) {
    if (!h || h.length < 0x200 || ascii(h, 0x100, 0x104) !== 'NCSD') throw new Error("This isn't a 3DS .3ds card image (no NCSD header)");
    var unit = UNIT * Math.pow(2, h[0x188 + 6]), gameAt = u32(h, 0x120) * unit, gameSize = u32(h, 0x124) * unit;
    if (!gameSize) throw new Error('This .3ds has no game inside it');
    if (fileSize != null && fileSize < gameAt + gameSize) throw new Error('This .3ds file looks cut off (it is smaller than its header says)');
    return { gameOffset: gameAt, gameSize: gameSize };
  }

  var api = { parse: parse, header: header, build: build, ciaLayout: ciaLayout, ciaContents: ciaContents, ciaCheck: ciaCheck, cardLayout: cardLayout, HEADER_SIZE: NCSD_HEADER, CIA_HEAD: 0x2020 };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CXI = api;
})(typeof self !== 'undefined' ? self : this);
