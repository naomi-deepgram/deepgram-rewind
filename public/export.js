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
// Each frame gets its own 256-colour palette (median cut on a 15-bit histogram), then
// serpentine Floyd-Steinberg dithering. Smooth gradients stay smooth; flat brand colours stay exact.
function buildPalette(rgba, n = 256) {
  const cnt = new Uint32Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    cnt[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
  }
  const all = []; for (let k = 0; k < 32768; k++) if (cnt[k]) all.push(k);
  const chan = [(k) => k >> 10, (k) => (k >> 5) & 31, (k) => k & 31];
  const info = (keys) => {
    let pop = 0; const lo = [31, 31, 31], hi = [0, 0, 0];
    for (const k of keys) { pop += cnt[k]; for (let c = 0; c < 3; c++) { const v = chan[c](k); if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; } }
    let axis = 0, range = -1; for (let c = 0; c < 3; c++) if (hi[c] - lo[c] > range) { range = hi[c] - lo[c]; axis = c; }
    return { keys, pop, axis, range, score: keys.length > 1 ? range * Math.sqrt(pop) : -1 };
  };
  const boxes = [info(all)];
  while (boxes.length < n) {
    let bi = -1, best = 0; boxes.forEach((b, i) => { if (b.score > best) { best = b.score; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi], f = chan[b.axis]; b.keys.sort((x, y) => f(x) - f(y));
    let acc = 0, cut = 0; const half = b.pop / 2;
    for (; cut < b.keys.length - 1; cut++) { acc += cnt[b.keys[cut]]; if (acc >= half) break; }
    cut = Math.min(Math.max(cut + 1, 1), b.keys.length - 1);
    boxes.splice(bi, 1, info(b.keys.slice(0, cut)), info(b.keys.slice(cut)));
  }
  const pal = new Uint8Array(256 * 3);
  boxes.forEach((b, i) => {
    let r = 0, g = 0, bl = 0, p = 0;
    for (const k of b.keys) { r += sr[k]; g += sg[k]; bl += sb[k]; p += cnt[k]; }
    pal[i * 3] = Math.round(r / p); pal[i * 3 + 1] = Math.round(g / p); pal[i * 3 + 2] = Math.round(bl / p);
  });
  return { pal, size: boxes.length };
}
function quantize(rgba, w, h) {
  const { pal, size } = buildPalette(rgba);
  const cache = new Int16Array(262144).fill(-1); // 6 bits per channel
  const nearest = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let hit = cache[key]; if (hit >= 0) return hit;
    const cr = (r & 252) + 2, cg = (g & 252) + 2, cb = (b & 252) + 2; let bd = Infinity; hit = 0;
    for (let i = 0; i < size; i++) { const dr = pal[i * 3] - cr, dg = pal[i * 3 + 1] - cg, db = pal[i * 3 + 2] - cb, d = dr * dr * 3 + dg * dg * 4 + db * db * 2; if (d < bd) { bd = d; hit = i; } }
    return (cache[key] = hit);
  };
  const out = new Uint8Array(w * h);
  let cur = new Float32Array((w + 2) * 3), nxt = new Float32Array((w + 2) * 3);
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < h; y++) {
    const ltr = (y & 1) === 0; nxt.fill(0);
    for (let s = 0; s < w; s++) {
      const x = ltr ? s : w - 1 - s, p = y * w + x, i = p * 4, e = (x + 1) * 3;
      const r = clamp(rgba[i] + cur[e]), g = clamp(rgba[i + 1] + cur[e + 1]), b = clamp(rgba[i + 2] + cur[e + 2]);
      const idx = nearest(r | 0, g | 0, b | 0); out[p] = idx;
      const er = r - pal[idx * 3], eg = g - pal[idx * 3 + 1], eb = b - pal[idx * 3 + 2], d = ltr ? 1 : -1;
      for (let c = 0; c < 3; c++) {
        const ec = c === 0 ? er : c === 1 ? eg : eb;
        cur[e + d * 3 + c] += ec * 7 / 16;
        nxt[e - d * 3 + c] += ec * 3 / 16; nxt[e + c] += ec * 5 / 16; nxt[e + d * 3 + c] += ec * 1 / 16;
      }
    }
    [cur, nxt] = [nxt, cur];
  }
  return { indices: out, pal };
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
// frames: each is RGBA pixels for the whole image, or { data, x, y, w, h, delay } for a patch over the frame before it,
// or { solid: [r, g, b], x, y, w, h, delay } for a flat-colour patch (used for the progress bars).
export function makeGif(frames, w, h, delayMs) {
  const out = [];
  const w16 = (n) => out.push(n & 255, (n >> 8) & 255);
  const items = frames.map((f) => (f.data || f.solid ? f : { data: f, x: 0, y: 0, w, h, delay: delayMs }));
  const encoded = items.map((f) => {
    if (f.solid) { const pal = new Uint8Array(768); pal.set(f.solid, 0); return { indices: new Uint8Array(f.w * f.h), pal }; }
    return quantize(f.data, f.w, f.h);
  });
  out.push(...enc.encode("GIF89a")); w16(w); w16(h); out.push(0xf7, 0, 0);
  out.push(...encoded[0].pal); // global table (first frame); every frame also carries its own
  out.push(0x21, 0xff, 11, ...enc.encode("NETSCAPE2.0"), 3, 1, 0, 0, 0);
  encoded.forEach(({ indices, pal }, n) => {
    const f = items[n], delay = Math.round(f.delay / 10);
    out.push(0x21, 0xf9, 4, 0x04, delay & 255, delay >> 8, 0, 0); // disposal 1: leave the picture in place
    out.push(0x2c); w16(f.x); w16(f.y); w16(f.w); w16(f.h); out.push(0x87); // local colour table, 256 entries
    for (let i = 0; i < pal.length; i++) out.push(pal[i]);
    const { min, bytes } = lzw(indices);
    out.push(min);
    for (let i = 0; i < bytes.length; i += 255) { const c = bytes.slice(i, i + 255); out.push(c.length, ...c); }
    out.push(0);
  });
  out.push(0x3b);
  return new Blob([new Uint8Array(out)], { type: "image/gif" });
}
