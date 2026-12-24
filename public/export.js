// Browser-side exports: ZIP (store only) and animated GIF. No dependencies.
const enc = new TextEncoder();

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function makeZip(files) { // files: [{ name, data: Uint8Array }]
  const parts = [], central = []; let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/zip" });
}

// ---- GIF ----
// Fixed 6x7x6 colour cube (252 colours) with ordered dithering: fast, and the flat brand colours stay clean.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function quantize(rgba, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    const t = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.47);
    const i = p * 4;
    const r = Math.max(0, Math.min(5, Math.round(rgba[i] / 51 + t * 0.9)));
    const g = Math.max(0, Math.min(6, Math.round(rgba[i + 1] / 42.5 + t * 0.9)));
    const b = Math.max(0, Math.min(5, Math.round(rgba[i + 2] / 51 + t * 0.9)));
    out[p] = r * 42 + g * 6 + b;
  }
  return out;
}
function lzw(indices) {
  const min = 8, clear = 256, eoi = 257, bytes = [];
  let cur = 0, bits = 0, size = 9, next = 258, dict = new Map();
  const put = (code) => { cur |= code << bits; bits += size; while (bits >= 8) { bytes.push(cur & 255); cur >>>= 8; bits -= 8; } };
  put(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = prefix * 256 + k, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    put(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { put(clear); dict = new Map(); next = 258; size = 9; }
    prefix = k;
  }
  put(prefix); put(eoi);
  if (bits > 0) bytes.push(cur & 255);
  return { min, bytes };
}
export function makeGif(frames, w, h, delayMs) { // frames: [Uint8ClampedArray RGBA]
  const out = [];
  const w16 = (n) => out.push(n & 255, (n >> 8) & 255);
  out.push(...enc.encode("GIF89a")); w16(w); w16(h); out.push(0xf7, 0, 0);
  for (let r = 0; r < 6; r++) for (let g = 0; g < 7; g++) for (let b = 0; b < 6; b++) out.push(Math.round(r * 51), Math.round(g * 42.5), Math.round(b * 51));
  for (let i = 252; i < 256; i++) out.push(0, 0, 0);
  out.push(0x21, 0xff, 11, ...enc.encode("NETSCAPE2.0"), 3, 1, 0, 0, 0);
  for (const f of frames) {
    out.push(0x21, 0xf9, 4, 0, delayMs / 10 & 255, (delayMs / 10) >> 8, 0, 0);
    out.push(0x2c); w16(0); w16(0); w16(w); w16(h); out.push(0);
    const { min, bytes } = lzw(quantize(f, w, h));
    out.push(min);
    for (let i = 0; i < bytes.length; i += 255) { const c = bytes.slice(i, i + 255); out.push(c.length, ...c); }
    out.push(0);
  }
  out.push(0x3b);
  return new Blob([new Uint8Array(out)], { type: "image/gif" });
}
