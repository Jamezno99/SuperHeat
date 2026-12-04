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

  /* Returns the 0x4000-byte NCSD header to put in front of the .cxi. */
  function header(h, fileSize) {
    var info = parse(h, fileSize);
    if (info.unit !== UNIT) throw new Error('Unusual media unit size in this .cxi');
    var o = new Uint8Array(NCSD_HEADER);
    var ncchUnits = info.size / UNIT, imageUnits = NCSD_HEADER / UNIT + ncchUnits;
    // 0x000-0x0FF signature: left empty (not checked by emulators or custom firmware)
    o.set([0x4E, 0x43, 0x53, 0x44], 0x100);           // 'NCSD'
    put32(o, 0x104, imageUnits);
    o.set(h.subarray(0x118, 0x120), 0x108);           // media ID = title ID
    // 0x110 FS types and 0x118 crypt types: all zero for a card image
    put32(o, 0x120, NCSD_HEADER / UNIT);              // partition 0 offset
    put32(o, 0x124, ncchUnits);                       // partition 0 length
    o.set(h.subarray(0x160, 0x180), 0x160);           // extended header hash
    var card2 = info.saveSize != null && info.saveSize > 0x100000;   // big saves live on the card itself
    o[0x188 + 3] = card2 ? 2 : info.saveSize === 0 ? 2 : 1;          // save chip: 1 NOR flash, 2 none
    o[0x188 + 4] = 1;                                 // platform: CTR (3DS)
    o[0x188 + 5] = card2 ? 2 : 1;                     // media type: Card1 / Card2
    o[0x188 + 6] = 0;                                 // media unit 0x200
    o.set(h.subarray(0x108, 0x110), 0x190);           // partition 0 ID
    put32(o, 0x200, card2 ? imageUnits : 0xFFFFFFFF); // Card2 save address / Card1 marker
    put32(o, 0x300, Math.min(imageUnits * UNIT, 0xFFFFFFFF)); // filled size
    o[0x310] = info.version & 255; o[0x311] = info.version >> 8;
    o.set(h.subarray(0x118, 0x120), 0x1000);          // initial data seed: title ID, little-endian
    o.set(h.subarray(0x100, 0x200), 0x1100);          // copy of the NCCH header without signature
    o.fill(0xFF, 0x1200, NCSD_HEADER);                // what retail cards return here
    return { bytes: o, info: info };
  }

  var api = { parse: parse, header: header, HEADER_SIZE: NCSD_HEADER };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CXI = api;
})(typeof self !== 'undefined' ? self : this);
