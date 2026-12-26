// U2C Cut: the edit model. Pure (no DOM) so it can be tested in Node.
// Time on the timeline is in BEATS from the section start (always a downbeat), so a BPM correction keeps every
// cut on the grid. Caption lines are kept in SONG seconds (they belong to the audio, not to the section).
export const ASPECTS = { '916': { W: 1080, H: 1920, label: '9:16' }, '45': { W: 1080, H: 1350, label: '4:5' }, '169': { W: 1920, H: 1080, label: '16:9' } };
export const VIDEO_LANES = ['V4', 'V3', 'V2', 'V1'];
export const MIN_LEN = 0.25; // beats

let seq = 0;
export const uid = (p = 'c') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newProject() {
  return { v: 1, title: 'Untitled', handle: '@uche2crazy', aspect: '916', template: 'cookup', seed: 1, startBar: 0, bars: 8,
    clips: [], texts: [], captions: [], capStyle: { preset: 'highlight', y: 0.68, size: 64, upper: true, offset: 0, words: 4, on: true },
    grade: { bright: 1, contrast: 1, sat: 1 }, snap: 1 };
}
export const clipDefaults = () => ({ id: uid(), lane: 'V1', src: null, at: 0, len: 4, in: 0, speed: 1, x: 0, y: 0, scale: 1, fit: 'cover', region: 'full', punch: false, mono: false, volume: 0 });

export const totalBeats = (p) => p.bars * 4;
export const beatSec = (track) => 60 / track.bpm;
/** Song time (s) of the section start. */
export const sectionStart = (p, track) => (track.bars[Math.max(0, Math.min(p.startBar, track.bars.length - 1))] ?? 0);
export const sectionDur = (p, track) => totalBeats(p) * beatSec(track);

export const snapTo = (v, step) => (step > 0 ? Math.round(v / step) * step : v);
/** Snap to the grid, or to a nearer edge / playhead within `radius` beats. */
export function snapBeat(v, step, edges = [], radius = 0.2) {
  let best = null, bd = radius;
  for (const e of edges) { const d = Math.abs(e - v); if (d < bd) { bd = d; best = e; } }
  return best ?? snapTo(v, step);
}

export const activeAt = (items, b) => items.filter((c) => b >= c.at - 1e-6 && b < c.at + c.len - 1e-6);

/** Split one clip at beat b. Returns the new right half (or null when b is not inside it). */
export function splitClip(list, id, b, spb) {
  const c = list.find((q) => q.id === id);
  if (!c || b <= c.at + MIN_LEN / 2 || b >= c.at + c.len - MIN_LEN / 2) return null;
  const right = { ...c, id: uid(id[0]), at: b, len: c.at + c.len - b };
  if (c.in != null) right.in = c.in + (b - c.at) * spb * (c.speed || 1);
  c.len = b - c.at;
  list.splice(list.indexOf(c) + 1, 0, right);
  return right;
}
/** Trim an edge to beat b. 'l' moves the in point with it. */
export function trimClip(c, edge, b, spb, total, hasSource = c.in != null) {
  if (edge === 'r') { c.len = Math.max(MIN_LEN, Math.min(total, b) - c.at); return c; }
  const end = c.at + c.len;
  let at = Math.max(0, Math.min(b, end - MIN_LEN));
  if (hasSource) { // cannot pull the head earlier than the start of the source
    const minAt = c.at - c.in / (spb * (c.speed || 1));
    at = Math.max(at, minAt);
    c.in = Math.max(0, c.in + (at - c.at) * spb * (c.speed || 1));
  }
  c.at = at; c.len = end - at;
  return c;
}
/** Remove clips; with ripple, later clips in the same lane move left to close the gap. */
export function removeClips(list, ids, ripple = false) {
  const gone = list.filter((c) => ids.has(c.id)).sort((a, b) => b.at - a.at);
  let out = list.filter((c) => !ids.has(c.id));
  if (ripple) for (const g of gone) for (const c of out) if (c.lane === g.lane && c.at >= g.at + g.len - 1e-6) c.at -= g.len;
  return out;
}
/** Overwrite edit: the placed clip wins; others in its lane are trimmed, split or removed. */
export function overwrite(list, c, spb) {
  const end = c.at + c.len, out = [];
  for (const o of list) {
    if (o.id === c.id) continue;
    if (o.lane !== c.lane || o.at + o.len <= c.at + 1e-6 || o.at >= end - 1e-6) { out.push(o); continue; }
    const oEnd = o.at + o.len;
    if (o.at < c.at - 1e-6) out.push({ ...o, len: c.at - o.at });
    if (oEnd > end + 1e-6) {
      const r = { ...o, id: o.at < c.at - 1e-6 ? uid() : o.id, at: end, len: oEnd - end };
      if (o.in != null) r.in = o.in + (end - o.at) * spb * (o.speed || 1);
      out.push(r);
    }
  }
  out.push(c);
  return out.sort((a, b) => a.at - b.at);
}
