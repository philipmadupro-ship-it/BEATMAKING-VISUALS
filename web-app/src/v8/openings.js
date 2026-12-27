// The designed 2-bar openings of the studio looks (intro.style 'exe' | 'lab' | 'scope'). Each has its own movement:
//   exe   = software: windows slam in on the beat, snap into a grid, title bars hit; hard steps only
//   lab   = instrument: the grid is ruled, an aperture opens on the beats, leader lines measure, a push into the specimen
//   scope = signal: one trace from the real audio, the cover is seen through the waveform, which opens into a square
// Pure function of (t, clip data, cover). No fades: things appear, move, scale or are clipped. intro.style 'flow' is the
// cover-flow these replace.
import { clamp, lerp, FONT } from './core.js';

export const OPENING_STYLES = ['exe', 'lab', 'scope'];
/** Beats at which something lands (for the timeline and the sync test). */
export const OPENING_EVENTS = {
  exe: [[0, 'window 1'], [1, 'window 2'], [2, 'window 3'], [3, 'window 4'], [4, 'grid + title'], [5, 'title word 2'], [6, 'tempo bar'], [7, 'windows close']],
  lab: [[0, 'aperture 1'], [1, 'aperture 2 + specimen'], [2, 'aperture 3 + tempo'], [3, 'aperture 4 + key'], [4, 'aperture full'], [5, 'square + title'], [7, 'push into specimen']],
  scope: [[0, 'trace'], [2, 'gain up'], [3, 'gain up 2'], [4, 'trace opens into the cover'], [5, 'tempo + key'], [7, 'shutter closes']],
};

const out = (u) => (u >= 1 ? 1 : u <= 0 ? 0 : 1 - Math.pow(2, -10 * u));   // expo out: arrives fast, lands exactly
const io = (u) => { u = clamp(u); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
const inn = (u) => Math.pow(clamp(u), 3);
/** A value that steps through `vals` ([beat, value]), each move taking `d` beats and LANDING on its beat. */
function stepped(b, vals, d = 0.5) {
  let v = vals[0][1];
  for (let i = 1; i < vals.length; i++) { const [at, to] = vals[i]; if (b <= at - d) break; v = lerp(v, to, io((b - (at - d)) / d)); }
  return v;
}

/** kit: { L, D, rr, coverCanvas(i, S), streak } */
export function drawOpening(style, c, t, o, kit) {
  const { S, W, H } = o, { L, D } = kit, b = Math.max(0, t) / L.BEAT;
  const title = String(o.tag('intro.title') || D.title).toUpperCase(), words = title.split(/\s+/).filter(Boolean);
  const meta = [`${Math.round(D.bpm)} BPM`, String(D.key).toUpperCase()], cover = kit.coverCanvas(0, S);
  c.fillStyle = S.bg; c.fillRect(0, 0, W, H);
  c.save();
  ({ exe, lab, scope })[style](c, b, t, { ...kit, S, W, H, words, title, meta, cover });
  c.restore();
}

// ---------------------------------------------------------------- shared bits
const str = (L, c, s, x, y, size, col, o = {}) => L.text(c, s, x, y, { size, fam: FONT.display, w: 800, col, ...o });
const small = (L, c, s, x, y, col, o = {}) => L.text(c, s, x, y, { size: 26, w: 500, col, ls: 3, ...o });
/** Cover-fit a square picture into a rect at `zoom` about the point (fx, fy) of the picture. */
function picture(c, im, x, y, w, h, zoom = 1, fx = 0.5, fy = 0.5) {
  const s = (Math.max(w, h) / im.width) * zoom, iw = im.width * s, ih = im.height * s;
  const px = Math.min(x, Math.max(x + w - iw, x + w / 2 - fx * iw)), py = Math.min(y, Math.max(y + h - ih, y + h / 2 - fy * ih));
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.drawImage(im, px, py, iw, ih); c.restore();
}
/** Loudness of the clip at clip time t, 0..1, from the analysed bands. */
function level(L, t) {
  const F = L.F, f = L.fidx(Math.max(0, t)), q = F.bands[Math.min(F.bands.length - 1, f)];
  let e = 0; for (const v of q) e = Math.max(e, v);
  return clamp(e);
}

// ---------------------------------------------------------------- EXE
function exe(c, b, t, k) {
  const { L, S, W, H, rr, cover, words, meta } = k, port = H >= W, cx = W / 2, cy = port ? H * 0.40 : H * 0.44, u = Math.min(W, H) / 1080;
  c.fillStyle = L.rgba(S.ink, 0.12); for (let y = 30; y < H; y += 44) for (let x = 24; x < W; x += 44) c.fillRect(x, y, 2, 2);
  const base = (port ? 700 : 640) * u, bar = 58 * u;
  // where each window pops (beats 0..3) and where it snaps to on beat 4
  const POP = [[cx - 40 * u, cy - 70 * u, base], [cx - 110 * u, cy - 250 * u, base * 0.66], [cx + 120 * u, cy + 40 * u, base * 0.7], [cx - 20 * u, cy + 190 * u, base * 0.74]];
  const G = base * (port ? 0.46 : 0.40), GAP = 24 * u, TILE = [[cx - G / 2 - GAP / 2, cy - G / 2 - GAP / 2], [cx + G / 2 + GAP / 2, cy - G / 2 - GAP / 2], [cx - G / 2 - GAP / 2, cy + G / 2 + GAP / 2], [cx + G / 2 + GAP / 2, cy + G / 2 + GAP / 2]];
  const snap = out((b - 3.75) / 0.25), grow = inn((b - 7) / 1);
  const NAMES = [`${words.join('_').toLowerCase()}.exe`, 'detail.png', 'wave.dll', 'cover.sys'];
  for (let i = 0; i < 4; i++) {
    if (b < i || (i > 0 && b >= 7 + (4 - i) * 0.25 - 0.25)) continue;   // pops on its beat; closes hard on 16ths at the end
    const pop = out((b - i) / 0.3), sc = 1.16 - 0.16 * pop, [px, py, ps] = POP[i];
    let x = lerp(px, TILE[i][0], snap), y = lerp(py, TILE[i][1], snap), w = lerp(ps, G, snap) * sc, h = lerp(ps + bar, G + bar, snap) * sc;
    if (i === 0 && grow > 0) { x = lerp(x, cx, grow); y = lerp(y, H / 2, grow); w = lerp(w, W * 1.9, grow); h = lerp(h, H * 1.25, grow); }
    const X = x - w / 2, Y = y - h / 2;
    c.save(); c.shadowColor = 'rgba(0,0,0,0.7)'; c.shadowBlur = 40; c.shadowOffsetY = 18; c.fillStyle = S.card; c.fill(rrp(rr, c, X, Y, w, h, 16 * u)); c.restore();
    const bx = X + 8 * u, by = Y + bar, bw = w - 16 * u, bh = h - bar - 8 * u;
    if (i === 2) wave(c, k, t, bx, by, bw, bh);
    else picture(c, cover, bx, by, bw, bh, i === 1 ? 2.3 : i === 3 ? 1.5 : 1, i === 1 ? 0.42 : i === 3 ? 0.62 : 0.5, i === 1 ? 0.45 : i === 3 ? 0.36 : 0.5);
    for (let j = 0; j < 3; j++) { c.beginPath(); c.arc(X + (26 + j * 24) * u, Y + bar / 2, 8 * u, 0, 6.2832); c.fillStyle = j === 0 ? S.hot : L.rgba(S.ink, 0.35); c.fill(); }
    small(L, c, NAMES[i], X + w / 2 + 30 * u, Y + bar / 2, L.rgba(S.ink, 0.75), { size: 22 * u, align: 'center', maxW: w - 120 * u });
    c.strokeStyle = L.rgba(S.ink, i === Math.min(3, Math.floor(b)) && b < 4 ? 0.85 : 0.28); c.lineWidth = 2; c.stroke(rrp(rr, c, X, Y, w, h, 16 * u));
  }
  // title bars: solid ink, slam in from alternate sides, one per beat
  const slabs = [[4, words[0] || '', 1], [5, words.slice(1).join(' '), -1], [6, `${meta[0]}  ·  ${meta[1]}`, 1]];
  let yy = cy + G + GAP / 2 + bar + 26 * u;
  for (const [at, s, dir] of slabs) {
    const meta_ = at === 6, sh = (meta_ ? 70 : 116) * u;
    if (s && b >= at && b < 7.25 + (6 - at) * 0.25) {
      const e = out((b - at) / 0.3), sw = Math.min(W * 0.84, 900 * u), x = cx - sw / 2 + dir * (1 - e) * W * 0.5;
      c.fillStyle = S.ink; c.fillRect(x, yy, sw, sh);
      str(L, c, s, x + sw / 2, yy + sh / 2 + 2, (meta_ ? 36 : 84) * u, S.bg, { align: 'center', maxW: sw - 50 * u });
    }
    yy += sh + 12 * u;
  }
}
const rrp = (rr, c, x, y, w, h, r) => { const p = new Path2D(); p.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); return p; };
/** A bar of the real envelope as mirrored columns, the played part bright. */
function wave(c, k, t, x, y, w, h) {
  const { L, S } = k, n = 56, at = Math.floor(Math.max(0, t) / L.BAR) * L.BAR, u = (Math.max(0, t) - at) / L.BAR;
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  for (let i = 0; i < n; i++) {
    let m = 0; for (let j = 0; j < 4; j++) m = Math.max(m, level(L, at + (i + j / 4) / n * L.BAR));
    const hh = Math.max(2, Math.pow(m, 1.6) * h * 0.44);
    c.fillStyle = L.rgba(S.ink, i / n <= u ? 0.95 : 0.3); c.fillRect(x + i * w / n + 1, y + h / 2 - hh, w / n - 2, hh * 2);
  }
  c.restore();
}

// ---------------------------------------------------------------- LAB
function lab(c, b, t, k) {
  const { L, S, W, H, cover, words, title, meta, streak } = k, port = H >= W, u = Math.min(W, H) / 1080;
  const cx = W / 2, cy = port ? H * 0.42 : H * 0.44, R = (port ? 410 : 320) * u;
  // the sheet is ruled: verticals from the top, horizontals from the left, one after the other over the first bar and a half
  const G = 60;
  c.lineWidth = 1;
  for (let i = 0, x = cx % G; x < W; x += G, i++) { const e = out((b - i * 0.06 + 0.35) / 1.2); if (!e) continue; c.strokeStyle = L.rgba(S.rule, i % 5 ? 0.07 : 0.16); c.beginPath(); c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, H * e); c.stroke(); }
  for (let i = 0, y = cy % G; y < H; y += G, i++) { const e = out((b - i * 0.04 + 0.25) / 1.2); if (!e) continue; c.strokeStyle = L.rgba(S.rule, i % 5 ? 0.07 : 0.16); c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(W * e, y + 0.5); c.stroke(); }
  const push = inn((b - 7) / 1), zoom = Math.exp(Math.log((Math.max(W, H) * 1.06) / (R * 2)) * push);
  c.save();
  const px = lerp(cx, W / 2, push), py = lerp(cy, H / 2, push);
  c.translate(px, py); c.scale(zoom, zoom); c.translate(-cx, -cy);
  const open = stepped(b, [[0, 0.34], [1, 0.52], [2, 0.7], [3, 0.86], [4, 1]]), square = io((b - 4.5) / 0.5);
  const half = R * open, corner = lerp(half, 22 * u, square);
  // cross hairs from the centre
  const arm = out((b + 0.3) / 0.8);
  c.strokeStyle = L.rgba(S.ink, 0.45); c.lineWidth = 1.2; c.beginPath(); c.moveTo(cx - W * arm, cy); c.lineTo(cx + W * arm, cy); c.moveTo(cx, cy - H * arm); c.lineTo(cx, cy + H * arm); c.stroke();
  const lens = new Path2D(); lens.roundRect(cx - half, cy - half, half * 2, half * 2, corner);
  c.save(); c.clip(lens); c.fillStyle = S.card; c.fillRect(cx - R, cy - R, R * 2, R * 2);
  picture(c, cover, cx - R, cy - R, R * 2, R * 2, lerp(1.55, 1, open)); c.restore();
  c.strokeStyle = L.rgba(S.ink, 0.9); c.lineWidth = 3 * u; c.stroke(lens);
  // the graduated ring: it turns one notch per beat
  if (square < 1) {
    const rot = (Math.floor(b) + out((b - Math.floor(b)) / 0.35)) * Math.PI / 30, r0 = half + 18 * u;
    c.strokeStyle = L.rgba(S.ink, 0.7); c.lineWidth = 2; c.beginPath();
    for (let i = 0; i < 60 * (1 - square); i++) { const a = rot + i * Math.PI / 30, r1 = r0 + (i % 5 ? 12 : 26) * u; c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); }
    c.stroke();
  }
  c.restore();
  // leader lines and readouts, each drawn on its beat (gone when the push takes over)
  if (b < 7) {
    const x0 = W * 0.13, x1 = W * 0.87, row = port ? H * 0.69 : H * 0.83, dy = 58 * u;
    const rows = [[1, 'SPECIMEN', '001'], [2, 'TEMPO', meta[0]], [3, 'KEY', meta[1]]], dy2 = dy * 1.15;
    rows.forEach(([at, name, val], i) => {
      if (b < at) return;
      const y = row + (i + (port ? 0 : -0.6)) * dy2, e = out((b - at) / 0.5);
      c.strokeStyle = L.rgba(S.ink, 0.35); c.lineWidth = 1.2; c.beginPath(); c.moveTo(x0, y + 24 * u); c.lineTo(lerp(x0, x1, e), y + 24 * u); c.stroke();
      c.save(); c.beginPath(); c.rect(x0, y - 34 * u, (x1 - x0) * out((b - at - 0.15) / 0.5), 62 * u); c.clip();
      small(L, c, name, x0, y, L.rgba(S.ink, 0.6), { size: 30 * u }); str(L, c, val, x1, y, 44 * u, S.ink, { align: 'right', maxW: W * 0.5 }); c.restore();
    });
    if (b >= 1) {   // the specimen is named: the title rises out of its own rule, above the lens
      const e = out((b - 1) / 0.5), sz = (port ? 88 : 66) * u, y = cy - R - (port ? 80 : 54) * u;
      c.save(); c.beginPath(); c.rect(0, y - sz * 0.75, W, sz * 1.35); c.clip();
      str(L, c, title, cx, y + (1 - e) * sz * 1.4, sz, S.ink, { align: 'center', maxW: W * 0.76 }); c.restore();
    }
  }
  if (push > 0 && push < 1) streak(c, px, py, Math.log((Math.max(W, H) * 1.06) / (R * 2)) * 3 * Math.pow(clamp(b - 7), 2) * 0.05);
}

// ---------------------------------------------------------------- SCOPE
function scope(c, b, t, k) {
  const { L, S, W, H, cover, words, title, meta, rr } = k, port = H >= W, u = Math.min(W, H) / 1080;
  const cx = W / 2, cy = port ? H * 0.42 : H * 0.47, side = (port ? 820 : 660) * u;
  // graticule: a centre line and one tick per 16th, scrolling with the beat
  const perBeat = W / 4;
  c.strokeStyle = L.rgba(S.ink, 0.16); c.lineWidth = 1; c.beginPath(); c.moveTo(0, cy + 0.5); c.lineTo(W, cy + 0.5);
  for (let i = -2; i < 20; i++) { const x = cx + (i / 4 - (b % 1)) * perBeat; const big = ((i % 4) + 4) % 4 === 0; c.moveTo(x, cy - (big ? 26 : 9) * u); c.lineTo(x, cy + (big ? 26 : 9) * u); }
  c.stroke();
  const gain = stepped(b, [[0, 190], [1, 260], [2, 400], [3, 560]], 0.25) * u, open = io((b - 3.5) / 0.5), shut = inn((b - 7) / 1);
  const drawn = lerp(0.3, 1, out(b / 0.75));
  const N = 150, top = [], bot = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N, x = f * W;
    if (f > drawn) break;
    // the trace scrolls: one beat of the real signal is a quarter of the width, the playhead is in the middle
    const tt = t + (x - cx) / perBeat * L.BEAT;
    const env = Math.pow(level(L, tt), 2.2) * gain + 3, taper = Math.pow(Math.max(0, 1 - Math.pow((x - cx) / (W * 0.52), 2)), 0.5);
    const inside = Math.abs(x - cx) <= side / 2, h = lerp(env * taper, inside ? side / 2 : env * taper * 0.12, open) * (1 - shut) + 2;
    top.push([x, cy - h]); bot.push([x, cy + h]);
  }
  const shape = new Path2D();
  if (open >= 1) shape.roundRect(cx - side / 2, cy - side / 2 * (1 - shut) - 2, side, side * (1 - shut) + 4, 16 * u);
  else { top.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y))); for (let i = bot.length - 1; i >= 0; i--) shape.lineTo(...bot[i]); shape.closePath(); }
  c.save(); c.clip(shape); c.fillStyle = L.rgba(S.ink, 0.22); c.fillRect(0, 0, W, H);
  const span = Math.max(side, gain * 1.5);
  picture(c, cover, cx - span / 2, cy - span / 2, span, span, 1 + 0.12 * (1 - open)); c.restore();
  c.strokeStyle = L.rgba(S.ink, 0.95); c.lineWidth = 2.5 * u; c.lineJoin = 'round'; c.stroke(shape);
  // playhead
  c.fillStyle = S.hot; c.fillRect(cx - 1.5, cy - side / 2 - 70 * u, 3, 44 * u); c.fillRect(cx - 1.5, cy + side / 2 + 26 * u, 3, 44 * u);
  // title: one letter per 16th, readable from the first beat
  const n = Math.min(title.length, Math.floor(b * 6) + 4), ty = cy + side / 2 + (port ? 170 : 110) * u;
  if (b < 7) {
    const size = 88 * u; c.font = `800 ${size}px ${FONT.display}`;
    const full = c.measureText(title).width, sc = Math.min(1, W * 0.76 / full);
    str(L, c, title.slice(0, n), cx - full * sc / 2, ty, size * sc, S.ink);
    if (b >= 5) { const e = out((b - 5) / 0.5); c.save(); c.beginPath(); c.rect(cx - W * 0.4 * e, ty + 46 * u, W * 0.8 * e, 70 * u); c.clip(); small(L, c, `${meta[0]}  ·  ${meta[1]}`, cx, ty + 80 * u, L.rgba(S.ink, 0.7), { align: 'center', size: 40 * u }); c.restore(); }
  }
}
