// Draws each Rewind card on a canvas, so the card you see is the image you download.
export const W = 1080, H = 1350, LINK = "dpgr.am/rewind";
const INK = "#1d1d1d", SECOND = "#666666", CANVAS = "#f7f7f7", TRACK = "#e4e4e4";
const FUCHSIA = "#e042ff", LED = "#7f39ff", GLASS = "#00b2ff", GREEN = "#27a100", ORANGE = "#f06400";
const BAR = [GLASS, LED, GREEN, ORANGE, "#039e7e"];
const SANS = '"Work Sans", system-ui, sans-serif', MONO = '"Azeret Mono", ui-monospace, monospace';
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const PRODUCTS = { listen: "Speech-to-text", speak: "Text-to-speech", agent: "Voice agent", read: "Text intelligence" };
const mark = (c, y) => { c.__bottom = Math.max(c.__bottom ?? 0, y); };
const fmt = (n) => Number(n).toLocaleString("en-US");

export async function loadAssets() {
  const img = (src) => new Promise((res, rej) => { const i = new Image(1000, 192); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  await Promise.all([
    document.fonts.load('800 80px "Work Sans"'), document.fonts.load('500 30px "Work Sans"'), document.fonts.load('400 30px "Azeret Mono"'),
  ]).catch(() => {});
  const [dark, light] = await Promise.all([img("wordmark.svg"), img("wordmark.svg?tone=light")]);
  return { dark, light };
}

function glow(c, x, y, r, color, a) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color + a); g.addColorStop(1, color + "00");
  c.fillStyle = g; c.fillRect(0, 0, W, H);
}
const hex = (n) => Math.round(n).toString(16).padStart(2, "0");
function background(c, theme) {
  if (theme === "dark") {
    c.fillStyle = "#0a0a0a"; c.fillRect(0, 0, W, H);
    glow(c, 900, 220, 760, FUCHSIA, hex(120)); glow(c, 120, 1180, 820, LED, hex(150)); glow(c, 1000, 1300, 520, GLASS, hex(80));
  } else if (theme === "action") {
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, FUCHSIA); g.addColorStop(1, "#b66bff");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    glow(c, 120, 1250, 700, "#ffffff", hex(90)); glow(c, 1000, 120, 520, LED, hex(90));
  } else {
    c.fillStyle = CANVAS; c.fillRect(0, 0, W, H);
    glow(c, 1020, 80, 700, FUCHSIA, hex(52)); glow(c, 40, 1300, 760, GLASS, hex(46)); glow(c, 1080, 1150, 520, LED, hex(26));
  }
}
function spaced(c, text, x, y, px, space, align = "left") {
  c.font = `500 ${px}px ${MONO}`; c.letterSpacing = `${space}px`; c.textAlign = align; c.fillText(text, x, y); c.letterSpacing = "0px";
}
function wrap(c, text, x, y, maxW, lh) {
  const words = String(text).split(/\s+/); const lines = []; let line = "";
  for (const w of words) { const t = line ? line + " " + w : w; if (c.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  lines.forEach((l, i) => c.fillText(l, x, y + i * lh));
  return y + lines.length * lh;
}
function headline(c, parts, y, size, color, accentGrad, maxLines = 3) {
  // parts: array of strings; a part starting with "~" is drawn in the accent gradient. Wraps by word and shrinks to fit maxLines.
  c.textAlign = "left"; c.textBaseline = "alphabetic";
  const words = []; for (const p of parts) { const acc = p.startsWith("~"); for (const w of (acc ? p.slice(1) : p).split(" ")) if (w) words.push({ w, acc }); }
  const layout = (px) => {
    c.font = `800 ${px}px ${SANS}`;
    const lines = [[]]; let width = 0; const sp = c.measureText(" ").width, max = W - 144;
    for (const o of words) { const ww = c.measureText(o.w).width; if (width + ww > max && lines.at(-1).length) { lines.push([]); width = 0; } lines.at(-1).push(o); width += ww + sp; }
    return { lines, sp };
  };
  let px = size, L = layout(px);
  while ((L.lines.length > maxLines || L.lines.some((l) => l.reduce((a, o) => a + c.measureText(o.w).width, 0) > W - 144)) && px > size * 0.5) { px -= 4; L = layout(px); }
  const lh = px * 1.06;
  L.lines.forEach((line, li) => { let x = 72; for (const o of line) { const ww = c.measureText(o.w).width; c.fillStyle = o.acc ? accentGrad(x, ww) : color; c.fillText(o.w, x, y + li * lh); x += ww + L.sp; } });
  const end = y + L.lines.length * lh; mark(c, end); return end;
}
const grad = (c) => (x, w) => { const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, FUCHSIA); g.addColorStop(1, LED); return g; };

function frame(c, A, { theme = "light", index, total }) {
  background(c, theme);
  const fg = theme === "dark" ? "#fcfaf8" : INK;
  const wm = theme === "dark" ? A.light : A.dark;
  c.drawImage(wm, 72, 72, 208, 40);
  c.fillStyle = theme === "dark" ? "#b8b8b8" : theme === "action" ? "#000000" : SECOND;
  spaced(c, "REWIND 2026", W - 72, 106, 22, 3, "right");
  spaced(c, LINK, 72, H - 72, 28, 1);
  spaced(c, `${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`, W - 72, H - 72, 22, 2, "right");
  c.textAlign = "left";
  return fg;
}
function eyebrow(c, text, y, color) { c.fillStyle = color; spaced(c, text.toUpperCase(), 72, y, 26, 3); }
function sub(c, text, y, color, size = 34) { c.fillStyle = color; c.font = `400 ${size}px ${SANS}`; c.textAlign = "left"; const end = wrap(c, text, 72, y, W - 144, size * 1.4); mark(c, end); return end; }
function bars(c, rows, y, { label = true } = {}) {
  rows.forEach((r, i) => {
    const yy = y + i * 92;
    c.fillStyle = INK; c.font = `500 30px ${SANS}`; c.textAlign = "left";
    let name = String(r[0]); while (c.measureText(name).width > 520 && name.length > 3) name = name.slice(0, -2);
    if (name !== String(r[0])) name += "…";
    c.fillText(name, 72, yy);
    c.fillStyle = TRACK; c.beginPath(); c.roundRect(72, yy + 16, W - 144, 22, 11); c.fill();
    const w = Math.max(22, ((W - 144) * Number(r[1])) / 100);
    c.fillStyle = BAR[i % BAR.length]; c.beginPath(); c.roundRect(72, yy + 16, w, 22, 11); c.fill();
    c.fillStyle = SECOND; c.font = `500 28px ${MONO}`; c.textAlign = "right"; c.fillText(`${r[1]}%`, W - 72, yy);
  });
  c.textAlign = "left"; mark(c, y + rows.length * 92 - 30);
  return y + rows.length * 92;
}
function chips(c, items, y) {
  c.font = `500 28px ${MONO}`; let x = 72, yy = y;
  for (const t of items) {
    const w = c.measureText(t).width + 48;
    if (x + w > W - 72) { x = 72; yy += 76; }
    c.fillStyle = "#ffffff"; c.strokeStyle = "#cfcfcf"; c.lineWidth = 2; c.beginPath(); c.roundRect(x, yy - 40, w, 58, 29); c.fill(); c.stroke();
    c.fillStyle = INK; c.textAlign = "left"; c.fillText(t, x + 24, yy); x += w + 14;
  }
  mark(c, yy + 20); return yy + 40;
}

export function buildCards(D, name) {
  const cards = [];
  const first = name ? String(name).split(/\s+/)[0] : "";
  cards.push({
    alt: `Your ${D.year} Rewind from Deepgram.`, theme: "dark",
    draw(c, A, o) {
      const fg = frame(c, A, { ...o, theme: "dark" }); const G = grad(c);
      eyebrow(c, `Your ${D.year} on Deepgram`, 470, "#b8b8b8");
      const y = headline(c, first ? [`${first},`, "here is", "your", "~Rewind."] : ["Here is", "your", "~Rewind."], 620, 150, fg, G);
      sub(c, "A year of voice, by the numbers.", y + 20, "#d0d0d0", 40);
    },
  });
  if (D.hours <= 0 && !D.requests) {
    cards.push({
      alt: `No usage in ${D.year} yet.`, theme: "light",
      draw(c, A, o) { const fg = frame(c, A, o); eyebrow(c, "Quiet so far", 330, SECOND); const y = headline(c, ["No", "usage", "yet", "in", String(D.year) + "."], 470, 120, fg, grad(c)); sub(c, "Send a few requests from this project and check back. Your Rewind is built from real usage.", y + 20, SECOND); },
    });
    return finish(cards);
  }
  const books = Math.round(D.hours / 9);
  cards.push({
    alt: `${fmt(D.hours)} hours of audio processed in ${D.year}.`, theme: "light",
    draw(c, A, o) {
      const fg = frame(c, A, o); eyebrow(c, "Audio processed", 330, SECOND);
      const text = fmt(D.hours); let px = 360; c.font = `800 ${px}px ${SANS}`; while (c.measureText(text).width > W - 144 && px > 120) { px -= 8; c.font = `800 ${px}px ${SANS}`; }
      const g = c.createLinearGradient(72, 0, 72 + c.measureText(text).width, 0); g.addColorStop(0, FUCHSIA); g.addColorStop(1, LED);
      c.fillStyle = g; c.textAlign = "left"; c.fillText(text, 66, 330 + px * 0.95);
      const y = headline(c, ["hours", "of", "speech."], 330 + px * 0.95 + 120, 100, fg, grad(c));
      if (books >= 1) sub(c, `That is about ${fmt(books)} ${books === 1 ? "audiobook" : "audiobooks"}, start to finish.`, y + 10, SECOND);
    },
  });
  if (D.peakMonth) {
    const pi = SHORT.indexOf(D.peakMonth);
    cards.push({
      alt: `${MONTHS[pi]} was your busiest month, with ${fmt(D.requests)} requests across the year.`, theme: "light",
      draw(c, A, o) {
        const fg = frame(c, A, o); eyebrow(c, "Your busiest month", 330, SECOND);
        const base = 720, maxH = 280, bw = 56, gap = (W - 144 - bw * 12) / 11;
        D.months.forEach((v, k) => {
          const h = Math.max(8, (v / 100) * maxH), x = 72 + k * (bw + gap);
          c.fillStyle = k === pi ? FUCHSIA : "#d6d6d6"; c.beginPath(); c.roundRect(x, base - h, bw, h, 12); c.fill();
          c.fillStyle = k === pi ? INK : SECOND; c.font = `500 22px ${MONO}`; c.textAlign = "center"; c.fillText(SHORT[k][0], x + bw / 2, base + 40);
        });
        c.textAlign = "left";
        const y = headline(c, [`~${MONTHS[pi]}`, "was", "your", "busiest."], 860, 104, fg, grad(c));
        sub(c, `${fmt(D.requests)} requests across the year.`, y + 6, SECOND);
      },
    });
  }
  if (D.models.length) {
    const top = D.models[0][0];
    cards.push({
      alt: `Your top models: ${D.models.map((m) => `${m[0]} ${m[1]}%`).join(", ")}.`, theme: "light",
      draw(c, A, o) {
        const fg = frame(c, A, o); eyebrow(c, "Your top models", 330, SECOND);
        const y = headline(c, [`~${top}`, "carried", "the", "year."], 440, 112, fg, grad(c));
        const by = bars(c, D.models, Math.max(y + 60, 780));
        sub(c, "Share of requests.", by - 20, SECOND, 28);
      },
    });
  }
  if (D.split.length || D.features.length) {
    const live = D.split.length && D.split[0][1] >= 50;
    cards.push({
      alt: `${live ? "Mostly live" : "Mostly batch"}. Favourite features: ${D.features.join(", ")}.`, theme: "light",
      draw(c, A, o) {
        const fg = frame(c, A, o); eyebrow(c, "How you listened", 330, SECOND);
        let y = headline(c, D.split.length ? [live ? "Mostly" : "Mostly", live ? "~live." : "~batch."] : ["Your", "~toolkit."], 440, 150, fg, grad(c));
        if (D.split.length) {
          y += 40; const [s, b] = D.split.map((r) => r[1]); const sw = (W - 144) * (s / 100);
          c.fillStyle = TRACK; c.beginPath(); c.roundRect(72, y, W - 144, 40, 20); c.fill();
          if (s > 0) { c.fillStyle = FUCHSIA; c.beginPath(); c.roundRect(72, y, Math.max(40, sw), 40, 20); c.fill(); }
          c.fillStyle = INK; c.font = `500 28px ${MONO}`; c.textAlign = "left"; c.fillText(`Streaming ${s}%`, 72, y + 92);
          c.textAlign = "right"; c.fillText(`Batch ${b}%`, W - 72, y + 92); c.textAlign = "left"; y += 170;
        }
        if (D.features.length) { c.fillStyle = SECOND; c.font = `500 30px ${SANS}`; c.fillText("Your favourite features, most used first.", 72, y); chips(c, D.features, y + 80); }
      },
    });
  }
  const prods = (D.products ?? []).filter((p) => p[0] !== "other").map((p) => [PRODUCTS[p[0]] ?? p[0], p[1]]);
  if (prods.length >= 2) {
    cards.push({
      alt: `Your product mix: ${prods.map((p) => `${p[0]} ${p[1]}%`).join(", ")}.`, theme: "light",
      draw(c, A, o) { const fg = frame(c, A, o); eyebrow(c, "Your product mix", 330, SECOND); const y = headline(c, ["More", "than", "just", "~transcripts."], 440, 112, fg, grad(c)); const by = bars(c, prods, Math.max(y + 60, 780)); sub(c, "Share of requests.", by - 20, SECOND, 28); },
    });
  }
  const since = D.firstDay ? `With us since ${new Date(D.firstDay + "T00:00:00").toLocaleString("en-US", { month: "long", year: "numeric" })}. ` : "";
  const grew = D.growth !== null && D.growth > 0;
  cards.push({
    alt: grew ? `Up ${fmt(D.growth)}% on last year. Thank you for building on Deepgram.` : "Thank you for building on Deepgram.", theme: "action",
    draw(c, A, o) {
      frame(c, A, { ...o, theme: "action" });
      eyebrow(c, grew ? "Growth" : "Thank you", 330, "#000000");
      let y = 330;
      if (grew) {
        const text = `+${fmt(D.growth)}%`; let px = 300; c.font = `800 ${px}px ${SANS}`; while (c.measureText(text).width > W - 144 && px > 120) { px -= 8; c.font = `800 ${px}px ${SANS}`; }
        c.fillStyle = "#000"; c.textAlign = "left"; c.fillText(text, 66, 330 + px * 0.95); y = 330 + px * 0.95 + 110;
        y = headline(c, ["more", "audio", "than", "last", "year."], y, 90, "#000", () => "#000");
      } else {
        y = headline(c, ["Thank", "you", "for", "building", "on", "Deepgram."], 470, 130, "#000", () => "#000");
      }
      sub(c, `${since}${grew ? "Thank you for building on Deepgram. " : ""}Get your own Rewind at ${LINK}.`, y + 14, "#000000");
    },
  });
  return finish(cards);
}
const finish = (cards) => cards.map((k, i) => ({ ...k, index: i, total: cards.length }));

export function renderTo(canvas, card, assets) {
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext("2d");
  c.__bottom = 0;
  card.draw(c, assets, { index: card.index, total: card.total });
  return c.__bottom;
}
