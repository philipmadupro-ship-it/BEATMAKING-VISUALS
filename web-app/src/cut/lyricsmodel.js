// Caption lines: from word timings (transcription), from pasted text, or from .srt / .lrc. Pure. Times are song seconds.
import { uid } from './model.js';
const line = (words) => ({ id: uid('k'), s: words[0].s, e: words[words.length - 1].e, words });

/** Group timed words into caption lines: break on a pause, at `max` words, or after punctuation. */
export function groupWords(words, max = 4, gap = 0.6) {
  const out = []; let cur = [];
  for (const w of words) {
    if (cur.length && (cur.length >= max || w.s - cur[cur.length - 1].e > gap || /[.!?]$/.test(cur[cur.length - 1].w))) { out.push(line(cur)); cur = []; }
    cur.push({ ...w });
  }
  if (cur.length) out.push(line(cur));
  return out;
}
/** Spread a line's words over [s, e] in proportion to their length. */
export function spread(text, s, e) {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  const weight = parts.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 1), sum = weight.reduce((a, b) => a + b, 0);
  let t = s;
  return parts.map((w, i) => { const d = (e - s) * weight[i] / sum, o = { w, s: t, e: t + d }; t += d; return o; });
}
/** Pasted lyrics: one pasted line per bar (or `beats` beats) from `start` seconds, shown at most `max` words at a time. */
export function fromText(text, start, spb, beats = 4, max = Infinity) {
  return text.split(/\n+/).map((l) => l.trim()).filter(Boolean).flatMap((l, i) => groupWords(spread(l, start + i * beats * spb, start + (i + 1) * beats * spb), max, Infinity));
}
const stamp = (h, m, s, ms) => (+h || 0) * 3600 + +m * 60 + +s + +`0.${ms || 0}`;
export function fromSrt(src) {
  const out = [];
  for (const block of src.replace(/\r/g, '').split(/\n\n+/)) {
    const m = block.match(/(?:(\d+):)?(\d+):(\d+)[,.](\d+)\s*-->\s*(?:(\d+):)?(\d+):(\d+)[,.](\d+)[^\n]*\n([\s\S]+)/);
    if (m) { const w = spread(m[9].replace(/<[^>]+>/g, '').replace(/\n/g, ' '), stamp(m[1], m[2], m[3], m[4]), stamp(m[5], m[6], m[7], m[8])); if (w.length) out.push(line(w)); }
  }
  return out;
}
export function fromLrc(src) {
  const rows = [];
  for (const l of src.split(/\r?\n/)) {
    const m = l.match(/^((?:\[\d+:\d+(?:[.:]\d+)?\])+)(.*)$/); if (!m) continue; // a repeated line can carry several stamps
    const text = m[2].replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    for (const s of m[1].matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) rows.push({ t: stamp(0, s[1], s[2], s[3]), text });
  }
  rows.sort((a, b) => a.t - b.t);
  return rows.map((r, i) => (r.text ? line(spread(r.text, r.t, rows[i + 1]?.t ?? r.t + 3)) : null)).filter(Boolean);
}
/** `offset` moves song time to file time; with `length`, only what falls inside [0, length] is written. */
export const toSrt = (lines, offset = 0, length = Infinity) => lines.filter((l) => l.e + offset > 0 && l.s + offset < length).map((l, i) => {
  const f = (t) => { const ms = Math.round(Math.max(0, Math.min(length, t + offset)) * 1000), p = (n, k = 2) => String(n).padStart(k, '0'); return `${p(ms / 3600000 | 0)}:${p((ms / 60000 | 0) % 60)}:${p((ms / 1000 | 0) % 60)},${p(ms % 1000, 3)}`; };
  return `${i + 1}\n${f(l.s)} --> ${f(l.e)}\n${l.words.map((w) => w.w).join(' ')}\n`;
}).join('\n');
