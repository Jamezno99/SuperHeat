/* SuperHeat ROM patcher: applies .ips, .ups and .bps patches (fan translations, ROM hacks).
   Formats follow the published specs (IPS; byuu's UPS and BPS). The original ROM is never changed:
   apply() returns a new Uint8Array. Works in browsers and Node. */
(function (root) {
  'use strict';
  var CRC = (function () { var t = new Int32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
  function crc32(b, s, e) { var c = -1; s = s || 0; e = e == null ? b.length : e; for (var i = s; i < e; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
  function u32(b, o) { return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0; }
  function hex(n) { return ('00000000' + (n >>> 0).toString(16).toUpperCase()).slice(-8); }
  function magic(p, s) { for (var i = 0; i < s.length; i++) if (p[i] !== s.charCodeAt(i)) return false; return true; }

  function PatchError(msg, code, extra) { var e = new Error(msg); e.code = code; if (extra) for (var k in extra) e[k] = extra[k]; return e; }

  function kind(p) {
    if (p.length >= 8 && magic(p, 'PATCH')) return 'ips';
    if (p.length >= 4 && magic(p, 'UPS1')) return 'ups';
    if (p.length >= 4 && magic(p, 'BPS1')) return 'bps';
    return null;
  }

  /* ---- IPS: records of offset(3) size(2) data; size 0 = RLE; "EOF", optional truncate size(3) ---- */
  function ips(src, p) {
    var o = 5, end = src.length, recs = [];
    for (;;) {
      if (o + 3 > p.length) throw PatchError('This .ips patch is cut off', 'corrupt');
      if (p[o] === 0x45 && p[o + 1] === 0x4F && p[o + 2] === 0x46) { o += 3; break; }   // "EOF"
      var off = p[o] << 16 | p[o + 1] << 8 | p[o + 2], size = p[o + 3] << 8 | p[o + 4]; o += 5;
      if (size) { if (o + size > p.length) throw PatchError('This .ips patch is cut off', 'corrupt'); recs.push([off, o, size, -1]); o += size; }
      else { var run = p[o] << 8 | p[o + 1], val = p[o + 2]; o += 3; recs.push([off, 0, run, val]); }
      if (off + (size || run) > end) end = off + (size || run);
    }
    var trunc = o + 3 <= p.length ? (p[o] << 16 | p[o + 1] << 8 | p[o + 2]) : null;
    var out = new Uint8Array(trunc != null ? trunc : end);
    out.set(trunc != null && trunc < src.length ? src.subarray(0, trunc) : src);
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r[3] < 0) { if (r[0] < out.length) out.set(p.subarray(r[1], r[1] + Math.min(r[2], out.length - r[0])), r[0]); }
      else out.fill(r[3], r[0], Math.min(r[0] + r[2], out.length));
    }
    return { rom: out, checked: false };
  }

  /* variable-length numbers used by UPS and BPS */
  function reader(p, o) {
    return { o: o, num: function () { var d = 0, s = 1; for (;;) { if (this.o >= p.length) throw PatchError('This patch is cut off', 'corrupt'); var x = p[this.o++]; d += (x & 0x7f) * s; if (x & 0x80) break; s *= 128; d += s; } return d; } };
  }

  function checkFooter(src, p, kindName, force) {
    var n = p.length;
    if (n < 12) throw PatchError('This .' + kindName + ' patch is cut off', 'corrupt');
    var srcCrc = u32(p, n - 12), outCrc = u32(p, n - 8), patchCrc = u32(p, n - 4);
    if (crc32(p, 0, n - 4) !== patchCrc) throw PatchError('This .' + kindName + ' patch is damaged (its checksum is wrong). Download it again.', 'corrupt');
    if (!force && crc32(src) !== srcCrc)
      throw PatchError('This patch was made for a different version of the game', 'wrongrom', { want: hex(srcCrc), have: hex(crc32(src)) });
    return outCrc;
  }

  /* ---- UPS: sizes, then XOR hunks ---- */
  function ups(src, p, force) {
    var outCrc = checkFooter(src, p, 'ups', force);
    var r = reader(p, 4), inSize = r.num(), outSize = r.num();
    if (!force && inSize !== src.length) throw PatchError('This patch was made for a different version of the game', 'wrongrom', { want: 'size ' + inSize, have: 'size ' + src.length });
    var out = new Uint8Array(outSize); out.set(src.subarray(0, Math.min(src.length, outSize)));
    var pos = 0, end = p.length - 12;
    while (r.o < end) {
      pos += r.num();
      for (;;) { var x = p[r.o++]; if (pos < outSize) out[pos] = (pos < src.length ? src[pos] : 0) ^ x; pos++; if (!x) break; }
    }
    return { rom: out, checked: crc32(out) === outCrc };
  }

  /* ---- BPS: SourceRead, TargetRead, SourceCopy, TargetCopy actions ---- */
  function bps(src, p, force) {
    var outCrc = checkFooter(src, p, 'bps', force);
    var r = reader(p, 4), inSize = r.num(), outSize = r.num(), metaSize = r.num();
    r.o += metaSize;
    if (!force && inSize !== src.length) throw PatchError('This patch was made for a different version of the game', 'wrongrom', { want: 'size ' + inSize, have: 'size ' + src.length });
    var out = new Uint8Array(outSize), op = 0, sRel = 0, tRel = 0, end = p.length - 12;
    while (r.o < end) {
      var d = r.num(), len = (d >> 2) + 1, act = d & 3;
      if (op + len > outSize) throw PatchError('This .bps patch is damaged', 'corrupt');
      if (act === 0) { for (var i = 0; i < len; i++, op++) out[op] = op < src.length ? src[op] : 0; }
      else if (act === 1) { out.set(p.subarray(r.o, r.o + len), op); r.o += len; op += len; }
      else {
        var n = r.num(), off = (n & 1 ? -1 : 1) * Math.floor(n / 2);
        if (act === 2) { sRel += off; for (var j = 0; j < len; j++) out[op++] = src[sRel++] || 0; }
        else { tRel += off; for (var k = 0; k < len; k++) out[op++] = out[tRel++]; }   // may overlap: byte by byte
      }
    }
    return { rom: out, checked: crc32(out) === outCrc };
  }

  /* src, patch: Uint8Array. opts.force: apply even if the patch is for another version.
     Returns { rom, kind, checked, header } (header: true if a 512-byte copier header was removed). */
  function apply(src, patch, opts) {
    opts = opts || {};
    var k = kind(patch);
    if (!k) throw PatchError("This isn't an .ips, .ups or .bps patch", 'format');
    if (k === 'ips') { var a = ips(src, patch); a.kind = k; a.header = false; return a; }
    var fn = k === 'ups' ? ups : bps;
    try { var res = fn(src, patch, opts.force); res.kind = k; res.header = false; return res; }
    catch (e) {
      // SNES/NES dumps sometimes carry a 512-byte copier header the patch wasn't made for
      if (e.code === 'wrongrom' && src.length % 1024 === 512) {
        try { var r2 = fn(src.subarray(512), patch, false); r2.kind = k; r2.header = true; return r2; } catch (e2) { /* report the first error */ }
      }
      throw e;
    }
  }

  var api = { apply: apply, kind: kind, crc32: crc32 };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RomPatch = api;
})(typeof self !== 'undefined' ? self : this);
