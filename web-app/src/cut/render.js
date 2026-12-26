// One frame of the edit, from beat position b. Preview, template thumbnails and export all call this.
import { ASPECTS, VIDEO_LANES, activeAt } from './model.js';

export function regionRect(region, W, H) {
  if (region === 'top') return [0, 0, W, H / 2];
  if (region === 'bottom') return [0, H / 2, W, H / 2];
  if (region === 'upper') return [0, 0, W, H * 0.6];
  if (region === 'card') return W > H ? [W * 0.27, H * 0.24, W * 0.46, H * 0.46] : [W * 0.13, H * 0.265, W * 0.74, H * 0.4];
  const q = /^q([0-3])$/.exec(region || '');
  if (q) return [(+q[1] % 2) * W / 2, (+q[1] >> 1) * H / 2, W / 2, H / 2];
  return [0, 0, W, H];
}
/** Zoom hit on each beat (bigger on the bar line), gone before the next one. */
export const punchAt = (b) => { const f = b - Math.floor(b + 1e-6); return 1 + (Math.round(b - f) % 4 === 0 ? 0.075 : 0.035) * Math.pow(Math.max(0, 1 - f * 2), 3); };

let small = null;
function drawClip(g, W, H, c, b, src, p) {
  const [rx, ry, rw, rh] = regionRect(c.region, W, H);
  if (!src) { g.fillStyle = '#161616'; g.fillRect(rx, ry, rw, rh); return; }
  const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
  if (!sw || !sh) return;
  const gr = p.grade, filter = [gr.bright !== 1 && `brightness(${gr.bright})`, gr.contrast !== 1 && `contrast(${gr.contrast})`, (c.mono || gr.sat !== 1) && `saturate(${c.mono ? 0 : gr.sat})`].filter(Boolean).join(' ');
  g.save(); g.beginPath();
  if (c.region === 'card' && g.roundRect) g.roundRect(rx, ry, rw, rh, W * 0.025); else g.rect(rx, ry, rw, rh);
  g.clip();
  if (c.region === 'backdrop') { // blur at 1/12 size: cheap and soft
    small = small || document.createElement('canvas'); small.width = Math.round(W / 12); small.height = Math.round(H / 12);
    const sg = small.getContext('2d'), s = Math.max(small.width / sw, small.height / sh);
    sg.filter = 'blur(2px)'; sg.drawImage(src, (small.width - sw * s) / 2, (small.height - sh * s) / 2, sw * s, sh * s);
    if (filter) g.filter = filter;
    const z = 1.06 * (c.scale || 1); // zoomed about the centre, to bring the subject behind a title
    g.drawImage(small, W * (1 - z) / 2, H * ((1 - z) / 2 + (c.y || 0)), W * z, H * z); g.filter = 'none'; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, W, H);
  } else {
    const fit = c.fit === 'contain' ? Math.min(rw / sw, rh / sh) : Math.max(rw / sw, rh / sh);
    // a photo is pushed in 5 % over its clip so it does not sit still (c.push false turns it off)
    const push = src.tagName === 'IMG' && c.push !== false ? 1 + 0.05 * Math.max(0, Math.min(1, (b - c.at) / c.len)) : 1;
    const s = fit * (c.scale || 1) * (c.punch ? punchAt(b) : 1) * push, w = sw * s, h = sh * s;
    if (filter) g.filter = filter;
    g.drawImage(src, rx + (rw - w) / 2 + (c.x || 0) * rw, ry + (rh - h) / 2 + (c.y || 0) * rh, w, h);
    if (c.dim) { g.filter = 'none'; g.fillStyle = `rgba(0,0,0,${c.dim})`; g.fillRect(rx, ry, rw, rh); } // a held state, never a fade
  }
  g.restore();
}

const SANS = '"Space Grotesk", "Instrument Sans", system-ui, sans-serif';
const DISPLAY = '"Akira Expanded", "Unbounded", "Space Grotesk", sans-serif';
const HAND = '"Caveat", "Space Grotesk", cursive';
// canvas text does not start a font download by itself
if (typeof document !== 'undefined' && document.fonts) for (const f of ['700 40px "Caveat"', '700 40px "Space Grotesk"', '800 40px "Unbounded"']) document.fonts.load(f).catch(() => {});
function wrap(g, words, maxW) {
  const lines = [[]]; let w = 0; const sp = g.measureText(' ').width;
  words.forEach((word, i) => { const ww = g.measureText(word).width; if (w && w + sp + ww > maxW) { lines.push([]); w = 0; } lines[lines.length - 1].push({ word, i, ww }); w += (w ? sp : 0) + ww; });
  return lines.map((l) => ({ l, w: l.reduce((a, q) => a + q.ww, 0) + sp * Math.max(0, l.length - 1) }));
}
/** The same number of lines at the narrowest width that still gives it, so one word is not left alone. */
function balanced(g, words, maxW) {
  let rows = wrap(g, words, maxW), lo = 0, hi = maxW;
  if (rows.length < 2) return rows;
  const n = rows.length;
  for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2, r = wrap(g, words, mid); if (r.length > n) lo = mid; else { hi = mid; rows = r; } }
  return rows;
}
const dark = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return false; const v = parseInt(m[1], 16); return 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255) < 128; };
/**
 * Draw a text block centred on (x, y), or with `align: 'left'` starting at x; returns its box. `colorOf(i)` colours single
 * words, `boxOf` sets one word on an `accent` block, `dry` only measures.
 * Styles: box, pill, outline, clean, native (plain app text: thin black outline), editorial (tight, soft shadow), hand, none.
 */
export function drawText(g, W, H, t, colorOf = null, boxOf = -1, { dry = false, accent = '#ffffff' } = {}) {
  const hand = t.style === 'hand', display = t.style === 'outline' || t.style === 'clean', boxed = t.style === 'box' || t.style === 'pill';
  let px = t.size * Math.min(W, H) / 1080 * (hand ? 1.2 : 1); // Caveat is small on its em
  g.save();
  const font = () => { g.font = `${display ? 800 : 700} ${px}px ${hand ? HAND : display ? DISPLAY : SANS}`; };
  font(); g.textBaseline = 'middle'; g.textAlign = 'left';
  const str = t.upper ? String(t.text).toUpperCase() : String(t.text), words = str.split(/\s+/).filter(Boolean);
  // 12-88 % of the width, box padding included: a word too long for that shrinks the block
  const left = t.align === 'left'; let x0 = left ? Math.min(W * 0.6, Math.max(W * 0.12, t.x * W)) : t.x * W, room = left ? W * 0.88 - x0 : W * 0.76;
  const pad = () => (boxed ? px * 0.7 : 0);
  const widest = Math.max(0, ...words.map((w) => g.measureText(w).width)) + pad();
  if (widest > room) { px *= room / widest; font(); }
  let rows, lh, sp, bw, bh;
  const lay = () => {
    rows = balanced(g, words, room - pad()); lh = px * (t.style === 'editorial' ? 1.08 : hand ? 1 : 1.28); sp = g.measureText(' ').width;
    bw = Math.max(0, ...rows.map((r) => r.w)); bh = rows.length * lh;
  };
  lay();
  while (bh > H * 0.9 && px > 6) { px *= 0.9; font(); lay(); } // never taller than the frame
  // wherever the title was put, its box stays inside the frame (3 % at the sides, 2 % top and bottom)
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), wide = bw + px * 0.7, at = left ? x0 : x0 - wide / 2;
  const bx = clamp(at, W * 0.03, W * 0.97 - wide), top = clamp(t.y * H - bh / 2, H * 0.02, H * 0.98 - bh);
  x0 += bx - at;
  const box = [bx, top, wide, bh];
  if (dry) { g.restore(); return box; }
  rows.forEach((row, r) => {
    let x = left ? x0 + (boxed ? px * 0.35 : 0) : x0 - row.w / 2; const y = top + r * lh + lh / 2;
    if (boxed) {
      g.fillStyle = t.style === 'pill' ? 'rgba(255,255,255,.95)' : 'rgba(10,10,10,.86)';
      g.beginPath(); g.roundRect(x - px * 0.35, y - lh / 2, row.w + px * 0.7, lh + 1, t.style === 'pill' ? lh / 2 : px * 0.2); g.fill();
    }
    for (const q of row.l) {
      if (q.i === boxOf) { g.fillStyle = accent; g.beginPath(); g.roundRect(x - px * 0.14, y - lh * 0.46, q.ww + px * 0.28, lh * 0.92, px * 0.16); g.fill(); }
      const fill = q.i === boxOf ? (dark(accent) ? '#ffffff' : '#0b0b0b') : colorOf ? colorOf(q.i) : t.style === 'pill' && t.color === '#ffffff' ? '#101010' : t.color;
      const line = { outline: 0.16, none: 0.16, native: 0.14, hand: 0.1, editorial: 0.1 }[t.style];
      if (line && q.i !== boxOf) { g.lineJoin = 'round'; g.strokeStyle = '#000'; g.lineWidth = px * line; g.strokeText(q.word, x, y); }
      if (t.style === 'clean' || t.style === 'editorial') { g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = px * 0.3; }
      g.fillStyle = fill; g.fillText(q.word, x, y); g.shadowBlur = 0;
      x += q.ww + sp;
    }
  });
  g.restore();
  return box;
}

/** Counters in a title: {bar} of {bars} in its span, {left} bars to go, {beat} beats to go. */
export function fillText(t, b) {
  const at = t.ref ? t.ref.at : t.at, len = t.ref ? t.ref.len : t.len, x = Math.max(0, b - (t.ref ? t.ref.shift : 0) - at + 1e-6);
  const bars = Math.max(1, Math.ceil(len / 4)), left = Math.max(1, Math.ceil((len - x) / 4));
  return String(t.text).replace(/\{(bar|bars|left|beat)\}/g, (_, k) => (k === 'bar' ? Math.min(bars, Math.floor(x / 4) + 1) : k === 'bars' ? bars : k === 'left' ? `${left} bar${left > 1 ? 's' : ''}` : Math.max(1, Math.ceil(len - x))));
}
/** Progress bar (steps once a beat) and the four beat dots. Both sit inside 12-88 % of the width. */
export function drawMeter(g, W, H, t, b) {
  const px = t.size * Math.min(W, H) / 1080, x = W * 0.12, w = W * 0.76, y = t.y * H - px / 2;
  const at = t.ref ? t.ref.shift : t.at, beat = Math.max(0, Math.floor(b - at + 1e-6));
  g.save();
  if (t.kind === 'bar') {
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(x, y, w, px);
    g.fillStyle = '#ffffff'; g.fillRect(x, y, w * Math.min(1, (beat + 1) / Math.max(1, t.ref ? t.ref.len : t.len)), px);
  } else for (let i = 0; i < 4; i++) {
    g.fillStyle = i === beat % 4 ? '#ffffff' : '#4a4a4a';
    g.beginPath(); g.arc(W / 2 + (i - 1.5) * px * 2.2, y + px / 2, px * (i === beat % 4 ? 0.62 : 0.45), 0, 6.2832); g.fill();
  }
  g.restore();
  return [x, y, w, px];
}

const meets = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
/** Vertical centre (0..1) for a caption box so it meets no title box: the free spot nearest its own, inside 15-78 %. */
export function clearY(box, y, titles, H) {
  const h = box[3], gap = H * 0.012, at = (cy) => [box[0], cy - h / 2, box[2], h], free = (cy) => !titles.some((t) => meets(at(cy), t));
  if (free(y * H)) return y;
  const spots = titles.flatMap((t) => [t[1] - gap - h / 2, t[1] + t[3] + gap + h / 2]).filter((cy) => cy - h / 2 >= H * 0.15 && cy + h / 2 <= H * 0.78 && free(cy));
  spots.sort((a, b) => Math.abs(a - y * H) - Math.abs(b - y * H) || a - b);
  return spots.length ? spots[0] / H : y;
}

/** The caption line on screen at song time `st`, drawn in the chosen style, moved off any title box. Returns its box. */
export function drawCaption(g, W, H, p, st, titles = []) {
  const cs = p.capStyle; if (!cs.on) return null;
  const t = st - (cs.offset || 0), line = p.captions.find((l) => t >= l.s - 0.02 && t < l.e + 0.25);
  if (!line) return null;
  let i = line.words.findIndex((w) => t < w.e); if (i < 0) i = line.words.length - 1;
  const base = { x: 0.5, y: cs.y, size: cs.size, upper: cs.upper, color: '#ffffff', text: line.words.map((w) => w.w).join(' '), style: 'none' };
  let look = base, colorOf = null, boxOf = -1;
  if (cs.preset === 'single') look = { ...base, text: line.words[i].w, size: cs.size * 1.6, style: 'outline' };
  else if (cs.preset === 'highlight') boxOf = i;
  else if (cs.preset === 'karaoke') colorOf = (k) => (k <= i ? cs.accent || '#ffe14d' : '#ffffff');
  else look = { ...base, style: 'box', upper: false };
  const opts = { accent: cs.accent || '#ffffff' };
  const y = clearY(drawText(g, W, H, look, colorOf, boxOf, { ...opts, dry: true }), look.y, titles, H);
  return drawText(g, W, H, { ...look, y }, colorOf, boxOf, opts);
}

/**
 * Draw the edit at beat b. env: { spb, startSec, source(clip) -> drawable | null, look(id, sec, W, H) -> canvas | null }.
 * Returns hit boxes (for direct manipulation in the program monitor).
 */
export function drawFrame(g, p, b, env, W = ASPECTS[p.aspect].W, H = ASPECTS[p.aspect].H) {
  const hits = [];
  g.setTransform(1, 0, 0, 1, 0, 0); g.filter = 'none'; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const on = activeAt(p.clips, b), hidden = p.hidden || {};
  for (const lane of [...VIDEO_LANES].reverse()) for (const c of on) {
    if (c.lane !== lane || hidden[lane]) continue;
    if (c.src && c.src.startsWith('look:')) {
      const cv = env.look(c.src.slice(5), b * env.spb, W, H);
      if (cv) {
        const [rx, ry, rw, rh] = regionRect(c.region, W, H), s = Math.max(rw / cv.width, rh / cv.height);
        g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip(); g.drawImage(cv, rx + (rw - cv.width * s) / 2, ry + (rh - cv.height * s) / 2, cv.width * s, cv.height * s); g.restore();
      }
    } else drawClip(g, W, H, c, b, env.source(c), p);
    if (c.region !== 'backdrop') hits.push({ id: c.id, kind: 'clip', box: regionRect(c.region, W, H) });
  }
  if (!hidden.T1) for (const t of activeAt(p.texts, b)) hits.push({ id: t.id, kind: 'text', box: t.kind ? drawMeter(g, W, H, t, b) : drawText(g, W, H, { ...t, text: fillText(t, b) }) });
  if (!hidden.CC) { const box = drawCaption(g, W, H, p, env.startSec + b * env.spb, hits.filter((q) => q.kind === 'text').map((q) => q.box)); if (box) hits.push({ id: 'captions', kind: 'caption', box }); }
  return hits;
}
