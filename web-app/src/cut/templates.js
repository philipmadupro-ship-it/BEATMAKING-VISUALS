// Cut recipes. A template is a pure function of (beat grid, footage, seed) -> clips + titles.
// Every cut lands on the grid; no fades, no glitch (house rules). Sources reuse their liveliest moments first.
import { clipDefaults, uid } from './model.js';

const rng = (seed) => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** Hands out (source, in point) pairs: round robin over sources, each walking its ranked moments. */
export function makePicker(sources, seed) {
  const r = rng(seed), used = new Map(), order = [...sources];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  let n = 0;
  return (needSec, only = null) => {
    const pool = only ? [only] : order;
    const s = pool[n++ % pool.length];
    if (!s) return null;
    if (s.kind !== 'video') return { src: s.id, in: 0 };
    const k = used.get(s.id) ?? Math.floor(r() * Math.min(3, (s.hot || []).length));
    used.set(s.id, k + 1);
    const hot = s.hot && s.hot.length ? s.hot : [0];
    const max = Math.max(0, s.dur - needSec - 0.05);
    return { src: s.id, in: Math.round(Math.min(max, hot[k % hot.length]) * 1000) / 1000 };
  };
}

/** Split [a, b) into pieces of `step(beat)` beats. */
function pieces(a, b, step) { const out = []; let x = a; while (x < b - 1e-6) { const len = Math.min(step(x), b - x); out.push([x, len]); x += len; } return out; }

const make = (props) => ({ ...clipDefaults(), ...props });
const text = (at, len, str, extra = {}) => ({ id: uid('t'), at, len, text: str, style: 'box', x: 0.5, y: 0.22, size: 64, upper: true, color: '#ffffff', ...extra });

function cuts(ctx, list, step, extra = () => ({})) {
  return pieces(list[0], list[1], step).map(([at, len], i) => {
    const p = ctx.pick(len * ctx.spb);
    return p && make({ at, len, ...p, ...extra(i, at) });
  }).filter(Boolean);
}
const chip = (c) => `${Math.round(c.bpm)} BPM · ${c.key}`;

export const TEMPLATES = [
  { id: 'cookup', name: 'Cook Up', blurb: 'Hook line, cuts every 2 bars, then every bar with a punch at the drop.',
    build(c) {
      const clips = [...cuts(c, [0, c.drop], () => 8), ...cuts(c, [c.drop, c.total], () => 4, () => ({ punch: true }))];
      return { clips, texts: [text(0, Math.min(8, c.total), 'POV: you found the loop', { y: 0.2 }),
        text(c.drop, c.total - c.drop, chip(c), { style: 'pill', y: 0.74, size: 44 })] };
    } },
  { id: 'dropswitch', name: 'Drop Switch', blurb: 'One held shot until the drop, then a cut on every beat.',
    build(c) {
      const first = c.pick(c.drop * c.spb);
      const clips = c.drop > 0 && first ? [make({ at: 0, len: c.drop, ...first })] : [];
      clips.push(...cuts(c, [c.drop, c.total], (b) => (b >= c.total - 4 ? 0.5 : (b - c.drop) % 16 < 8 ? 1 : 2), () => ({ punch: true })));
      return { clips, texts: c.drop > 0 ? [text(0, c.drop, 'wait for the drop', { style: 'outline', y: 0.5, size: 84 })] : [] };
    } },
  { id: 'splitcam', name: 'Split Cam', blurb: 'Screen on top, hands below. Each half swaps on its own bars.',
    build(c) {
      const [A, B] = [c.sources[0], c.sources[1] || c.sources[0]];
      const half = (lane, region, src, offset) => pieces(0, c.total, (x) => (x === 0 && offset ? offset : 8)).map(([at, len]) => make({ lane, region, at, len, ...c.pick(len * c.spb, src), punch: region === 'bottom' && at >= c.drop }));
      return { clips: [...half('V2', 'top', A, 0), ...half('V1', 'bottom', B, 4)], texts: [text(0, c.total, chip(c), { style: 'pill', y: 0.5, size: 40 })] };
    } },
  { id: 'typebeat', name: 'Type Beat', blurb: 'Footage in a card over itself, title on top, store line under it.',
    build(c) {
      const list = pieces(0, c.total, (x) => (x < c.drop ? 8 : 4)).map(([at, len]) => ({ at, len, p: c.pick(len * c.spb) })).filter((q) => q.p);
      const clips = list.flatMap(({ at, len, p }) => [make({ at, len, ...p, lane: 'V1', region: 'backdrop' }), make({ at, len, ...p, lane: 'V2', region: 'card' })]);
      return { clips, texts: [text(0, c.total, '[FREE] type beat', { style: 'clean', y: 0.17, size: 44 }),
        text(0, c.total, c.title, { style: 'clean', y: 0.215, size: 76 }),
        text(0, c.total, chip(c), { style: 'pill', y: 0.705, size: 36 }),
        text(c.drop, c.total - c.drop, 'link in bio', { style: 'box', y: 0.755, size: 40 })] };
    } },
  { id: 'photodump', name: 'Photo Dump', blurb: 'A new picture on every beat, double time in the last bar.',
    build(c) {
      const clips = cuts(c, [0, c.total], (b) => (b >= c.total - 4 ? 0.5 : b >= c.drop ? 1 : 2), (i) => ({ punch: true, scale: i % 2 ? 1.08 : 1 }));
      return { clips, texts: [text(0, Math.min(4, c.total), c.title, { style: 'outline', y: 0.45, size: 110 })] };
    } },
  { id: 'fourup', name: '4 Loops', blurb: 'A tile arrives on each bar, then full screen at the drop.',
    build(c) {
      const build = Math.min(16, Math.max(c.drop, 8), c.total), per = build / 4;
      const clips = ['q0', 'q1', 'q2', 'q3'].map((region, i) => make({ lane: `V${i + 1}`, region, at: i * per, len: build - i * per, ...c.pick((build - i * per) * c.spb) }));
      clips.push(...cuts(c, [build, c.total], () => 4, () => ({ punch: true })));
      return { clips, texts: [text(0, build, 'which loop?', { style: 'box', y: 0.5, size: 60 })] };
    } },
  { id: 'lyrics', name: 'Open Verse', blurb: 'Slow cuts, big word-by-word captions. Add lyrics in the Captions tab.',
    build(c) {
      return { clips: cuts(c, [0, c.total], () => 8), texts: [text(0, c.total, 'send this to a rapper', { style: 'pill', y: 0.18, size: 38 })], capStyle: { preset: 'highlight', y: 0.62, size: 78, words: 3 } };
    } },
  ...['player', 'exe', 'lab', 'scope'].map((look) => ({ id: 'look-' + look, look, name: { player: 'U2C Player', exe: 'U2C EXE', lab: 'U2C LAB', scope: 'U2C SCOPE' }[look], blurb: 'Your studio look, drawn from the audio. No footage needed.',
    build(c) { return { clips: [make({ at: 0, len: c.total, src: 'look:' + look })], texts: [] }; } })),
];

/** ctx: { total, drop (beat of the first drop inside the section), spb, bpm, key, title, sources } */
export function buildTemplate(id, ctx, seed = 1) {
  const t = TEMPLATES.find((q) => q.id === id) || TEMPLATES[0];
  if (!t.look && !ctx.sources.length) return { clips: [], texts: [] };
  return t.build({ ...ctx, pick: makePicker(ctx.sources, seed) });
}

/** Section defaults: start one bar before the first drop (else the loudest window), a whole phrase of about `sec` s. */
export function defaultSection(track, sec = 15) {
  const n0 = track.bars.length, want = sec / track.barDur;
  let bars = 2; for (const n of [2, 4, 8, 16, 32, 64]) if (n <= n0 && Math.abs(Math.log(n / want)) < Math.abs(Math.log(bars / want))) bars = n;
  const song = track.song;
  for (const q of song.phrases) if (q.label === 'drop') { const k = Math.max(0, q.bar - 2 + song.startIdx); if (k + bars <= n0) return { startBar: k, bars }; }
  let best = 0, bs = -1; for (let k = 0; k + bars <= n0; k++) { let s = 0; for (let j = k; j < k + bars; j++) s += song.bars[j]?.energy ?? 0; if (s > bs) { bs = s; best = k; } }
  return { startBar: best, bars };
}
/** Beat (inside the section) where the first drop starts; a quarter of the way in when there is none. */
export function dropBeat(track, startBar, bars) {
  const song = track.song;
  for (const q of song.phrases) if (q.label === 'drop') { const b = (q.bar - 1 + song.startIdx - startBar) * 4; if (b >= 0 && b < bars * 4) return b; }
  return Math.min(4, bars * 2);
}
