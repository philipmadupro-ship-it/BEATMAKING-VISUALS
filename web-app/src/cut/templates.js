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
    const pool = Array.isArray(only) ? only : only ? [only] : order;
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
/** What the Text panel calls each role. */
export const ROLE_NAMES = { hook: 'Hook', name: 'Track name', sub: 'Supporting line', flip: 'Drop title', answer: 'Reveal line', all: 'Full-beat line',
  labelA: 'Label A', labelB: 'Label B', layer: 'Layer', reveal: 'Countdown', count: 'Count-in', barcount: 'Bar counter', chip: 'BPM and key', cta: 'Call to action' };
/** With photos in the project every file is shared between the two halves; with video only, one file each. */
function halves(c) {
  const all = c.sources, mix = all.length > 2 && all.some((s) => s.kind !== 'video');
  if (!mix) return [all[0], all[1] || all[0]];
  return [all.filter((_, i) => i % 2 === 0), all.filter((_, i) => i % 2 === 1)];
}
const chip = (c) => `${Math.round(c.bpm)} BPM · ${c.key}`;
// Every title has a role, so the app can keep the user's words across template switches. 'sub' is only the free supporting
// line: structural labels (A, B, stem names, counters) have their own, so no typed line can land on them. Sizes are px on a
// 1080 px frame: hooks 84-110, supporting lines at least 54. Each template picks its own style and placement.
const native = { style: 'native', upper: false };
const hand = { style: 'hand', upper: false };
const editorial = { style: 'editorial', align: 'left', x: 0.12, upper: false };

// ---- shared by the formats researched in docs-cut-templates.md
/** The beat where the payoff lands: the drop, or (when the section starts on it) the middle bar line. */
const payoff = (c) => (c.drop >= 4 && c.drop <= c.total - 4 ? c.drop : 4 * Math.floor(c.total / 8) || c.total / 2);
const sourceOf = (c, p) => c.sources.find((s) => s.id === p.src);
/** The same shot, `at` beats further into the footage (so a re-framing does not restart the action). */
function later(c, p, at, len) {
  const s = sourceOf(c, p);
  if (!s || s.kind !== 'video') return { src: p.src, in: 0 };
  return { src: p.src, in: Math.round(Math.max(0, Math.min(s.dur - len * c.spb - 0.05, p.in + at * c.spb)) * 1000) / 1000 };
}
/** Loop-friendly end: the last beat is the opening picture and hook again, running into frame 0. */
function loop(c, clips, texts) {
  const at = c.total - 1;
  const trim = (l) => l.filter((q) => q.at < at).map((q) => (q.at + q.len > at ? { ...q, len: at - q.at } : q));
  const head = clips.filter((q) => q.at === 0).map((q) => {
    const s = sourceOf(c, q);
    return { ...q, id: uid(), at, len: 1, push: false, in: s && s.kind === 'video' ? Math.round(Math.max(0, q.in - c.spb) * 1000) / 1000 : 0 };
  });
  const heads = texts.filter((q) => q.at === 0).map((q) => ({ ...q, id: uid('t'), at, len: 1, ref: { at: 0, len: q.len, shift: at } }));
  return { clips: [...trim(clips), ...head], texts: [...trim(texts), ...heads] };
}
const bar = (at, len, y = 0.765) => text(at, len, 'progress bar', { kind: 'bar', y, size: 14 });
const dots = (at, len, y) => text(at, len, 'beat dots', { kind: 'dots', y, size: 34 });

const FORMATS = [
  { id: 'flip', lead: 4, name: 'Sample Flip', blurb: 'The sample in a black-and-white card, then the flip full screen on the drop.',
    build(c) {
      const d = payoff(c);
      const before = pieces(0, d, () => 8).flatMap(([at, len]) => { const p = c.pick(len * c.spb); return [make({ at, len, ...p, lane: 'V1', region: 'backdrop', mono: true }), make({ at, len, ...p, lane: 'V2', region: 'card', mono: true })]; });
      const after = cuts(c, [d, c.total], (b) => (b < d + 8 ? 4 : 2), () => ({ punch: true }));
      return loop(c, [...before, ...after], [text(0, d, 'the sample', { ...editorial, role: 'hook', y: 0.2, size: 110 }), text(0, d, 'wait for the flip', { ...hand, role: 'sub', y: 0.72, size: 72 }),
        text(d, c.total - d, 'the flip', { ...editorial, role: 'flip', y: 0.2, size: 110 }), text(d, c.total - d, chip(c), { ...editorial, role: 'chip', y: 0.75, size: 62 })]);
    } },
  { id: 'guess', lead: 4, name: 'Guess the Sample', blurb: 'An extreme close-up that pulls back in four steps, full picture on the drop.',
    build(c) {
      const d = payoff(c), n = 4, step = d / n, first = c.pick(d * c.spb);
      const teaser = Array.from({ length: n }, (_, i) => make({ at: i * step, len: step, ...later(c, first, i * step, step), scale: Math.round((3.2 - 1.8 * (i / (n - 1))) * 100) / 100 }));
      const reveal = cuts(c, [d, c.total], () => 4, () => ({ punch: true }));
      return loop(c, [...teaser, ...reveal], [text(0, d, 'guess the sample', { role: 'hook', style: 'clean', y: 0.2, size: 84 }), text(0, d, d > 8 ? 'reveal in {left}' : 'reveal in {beat}', { role: 'reveal', style: 'pill', y: 0.73, size: 56 }),
        text(d, c.total - d, 'got it?', { role: 'answer', style: 'clean', y: 0.2, size: 100 }), text(d, c.total - d, 'comment your guess', { role: 'cta', style: 'pill', y: 0.73, size: 56 })]);
    } },
  { id: 'versus', lead: 4, name: 'Who Cooked', blurb: 'A against B: one half lit at a time, both on the drop. Comment bait.',
    build(c) {
      const d = payoff(c), [A, B] = halves(c);
      const turn = d >= 16 ? 4 : d / 2;
      const half = (lane, region, src, lit) => pieces(0, c.total, (x) => (x < d ? Math.min(turn, d - x) : 8)).map(([at, len]) => {
        const on = at >= d || (Math.floor(at / turn) % 2 === 0) === lit;
        return make({ lane, region, at, len, ...c.pick(len * c.spb, src), dim: on ? 0 : 0.7, mono: !on, punch: at >= d });
      });
      return loop(c, [...half('V2', 'top', A, true), ...half('V1', 'bottom', B, false)], [
        text(0, c.total, 'A', { role: 'labelA', style: 'outline', x: 0.19, y: 0.2, size: 140 }), text(0, c.total, 'B', { role: 'labelB', style: 'outline', x: 0.81, y: 0.72, size: 140 }),
        text(0, d, 'who cooked harder?', { role: 'hook', y: 0.5, size: 84 }), text(d, c.total - d, 'comment A or B', { role: 'cta', style: 'pill', y: 0.5, size: 60 })]);
    } },
  { id: 'stems', lead: 4, name: 'Stem Stack', blurb: 'A layer is ticked off every quarter of the build and the cuts get faster. Rename the layers to match your beat.',
    build(c) {
      const d = payoff(c), per = d / 4;
      const clips = [8, 4, 2, 1].flatMap((step, i) => cuts(c, [i * per, (i + 1) * per], () => step));
      clips.push(...cuts(c, [d, c.total], () => 2, () => ({ punch: true })));
      const layers = ['+ melody', '+ drums', '+ 808', '+ the sauce'].map((name, i) => text(i * per, d - i * per, name, { ...editorial, role: 'layer', y: 0.2 + i * 0.065, size: 64 }));
      return loop(c, clips, [...layers, bar(0, d), text(d, c.total - d, 'all of it', { role: 'all', style: 'outline', y: 0.22, size: 110 })]);
    } },
  // `look` makes this one work with no footage: the U2C scope look stands in.
  { id: 'rate', lead: 2, name: 'Rate the Drop', look: 'scope', blurb: 'A filling bar and a 4-3-2-1 count into the drop, then asks for a score. No footage needed.',
    build(c) {
      const d = payoff(c);
      const clips = !c.sources.length ? [make({ at: 0, len: c.total, src: 'look:scope', region: 'card' })]
        : [...cuts(c, [0, d], () => 8), ...cuts(c, [d, c.total], (b) => (b < d + 8 ? 1 : 2), () => ({ punch: true }))];
      const texts = [text(0, c.total, 'rate this drop 1-10', { role: 'hook', style: 'box', y: 0.2, size: 84 }), bar(0, d),
        text(d - 4, 4, '{beat}', { role: 'count', style: 'clean', y: 0.47, size: 340 }),
        text(d, c.total - d, 'your score?', { role: 'cta', style: 'box', y: 0.73, size: 72 })];
      return c.sources.length ? loop(c, clips, texts) : { clips, texts };
    } },
  { id: 'bars16', name: 'Your Bars', blurb: 'Open beat for a rapper: footage on top, a bar counter and beat dots below to write to.',
    build(c) {
      // the counter sits on a blurred copy of the same shot, not on black
      const clips = cuts(c, [0, c.total], () => 8, (i, at) => ({ lane: 'V2', region: 'upper', punch: at >= c.drop && c.drop > 0 }))
        .flatMap((q) => [{ ...q, id: uid(), lane: 'V1', region: 'backdrop', punch: false, scale: 2.2, y: 0.3 }, q]);
      return { ...loop(c, clips, [text(0, c.total, 'open beat. your turn', { ...hand, role: 'hook', y: 0.2, size: 96 }),
        text(0, c.total, 'bar {bar} / {bars}', { role: 'barcount', style: 'clean', y: 0.655, size: 60 }), dots(0, c.total, 0.705),
        text(0, c.total, chip(c), { ...native, role: 'chip', y: 0.75, size: 62 })]), capStyle: { preset: 'highlight', y: 0.52, words: 4 } };
    } },
];

export const TEMPLATES = [
  { id: 'cookup', name: 'Cook Up', blurb: 'Hook line, cuts every 2 bars, then every bar with a punch at the drop.',
    build(c) {
      const clips = [...cuts(c, [0, c.drop], () => 8), ...cuts(c, [c.drop, c.total], () => 4, () => ({ punch: true }))];
      return { clips, texts: [text(0, Math.min(8, c.total), 'POV: you found the loop', { ...native, role: 'hook', y: 0.2, size: 84 }),
        text(c.drop, c.total - c.drop, chip(c), { ...native, role: 'chip', y: 0.73, size: 62 })] };
    } },
  { id: 'dropswitch', name: 'Drop Switch', blurb: 'One held shot until the drop, then a cut on every beat.',
    build(c) {
      const first = c.pick(c.drop * c.spb);
      const clips = c.drop > 0 && first ? [make({ at: 0, len: c.drop, ...first })] : [];
      clips.push(...cuts(c, [c.drop, c.total], (b) => (b >= c.total - 4 ? 0.5 : (b - c.drop) % 16 < 8 ? 1 : 2), () => ({ punch: true })));
      return { clips, texts: c.drop > 0 ? [text(0, c.drop, 'wait for the drop', { role: 'hook', style: 'outline', y: 0.5, size: 110 })] : [] };
    } },
  { id: 'splitcam', name: 'Split Cam', blurb: 'Screen on top, hands below. Each half swaps on its own bars.',
    build(c) {
      const [A, B] = halves(c);
      const half = (lane, region, src, offset) => pieces(0, c.total, (x) => (x === 0 && offset ? offset : 8)).map(([at, len]) => make({ lane, region, at, len, ...c.pick(len * c.spb, src), punch: region === 'bottom' && at >= c.drop }));
      return { clips: [...half('V2', 'top', A, 0), ...half('V1', 'bottom', B, 4)], texts: [text(0, c.total, chip(c), { role: 'chip', style: 'pill', y: 0.5, size: 62 })] };
    } },
  { id: 'typebeat', name: 'Type Beat', blurb: 'Footage in a card over itself, title on top, store line under it.',
    build(c) {
      const list = pieces(0, c.total, (x) => (x < c.drop ? 8 : 4)).map(([at, len]) => ({ at, len, p: c.pick(len * c.spb) })).filter((q) => q.p);
      const clips = list.flatMap(({ at, len, p }) => [make({ at, len, ...p, lane: 'V1', region: 'backdrop' }), make({ at, len, ...p, lane: 'V2', region: 'card' })]);
      return { clips, texts: [text(0, c.total, '[FREE] type beat', { ...editorial, role: 'hook', y: 0.178, size: 84 }),
        text(0, c.total, c.title, { ...editorial, role: 'name', y: 0.236, size: 60 }),
        text(0, c.total, chip(c), { ...editorial, role: 'chip', y: 0.695, size: 62 }),
        text(c.drop, c.total - c.drop, 'link in bio', { ...editorial, style: 'box', role: 'cta', y: 0.752, size: 54 })] };
    } },
  { id: 'photodump', name: 'Photo Dump', blurb: 'A new picture on every beat, double time in the last bar.',
    build(c) {
      const clips = cuts(c, [0, c.total], (b) => (b >= c.total - 4 ? 0.5 : b >= c.drop ? 1 : 2), (i) => ({ punch: true, scale: i % 2 ? 1.08 : 1 }));
      return { clips, texts: [text(0, Math.min(4, c.total), c.title, { ...hand, role: 'hook', y: 0.45, size: 110 })] };
    } },
  { id: 'fourup', lead: 4, name: '4 Loops', blurb: 'A tile lights up every quarter of the build, then full screen on the drop.',
    build(c) {
      const build = payoff(c), per = build / 4;
      const clips = ['q0', 'q1', 'q2', 'q3'].flatMap((region, i) => {
        const lane = `V${i + 1}`, at = i * per, p = c.pick(build * c.spb), lit = make({ lane, region, at, len: build - at, ...later(c, p, at, build - at) });
        return at ? [make({ lane, region, at: 0, len: at, ...p, dim: 0.65, mono: true }), lit] : [lit]; // waiting tiles: dim, black and white
      });
      clips.push(...cuts(c, [build, c.total], () => 4, () => ({ punch: true })));
      return { clips, texts: [text(0, build, 'which loop?', { role: 'hook', style: 'box', y: 0.5, size: 96 })] };
    } },
  { id: 'lyrics', name: 'Open Verse', blurb: 'Slow cuts, big word-by-word captions. Add lyrics in the Captions tab.',
    build(c) {
      return { clips: cuts(c, [0, c.total], () => 8), texts: [text(0, c.total, 'send this to a rapper', { ...native, role: 'hook', y: 0.2, size: 84 })], capStyle: { preset: 'highlight', y: 0.62, words: 3 } };
    } },
  ...FORMATS,
  ...['player', 'exe', 'lab', 'scope'].map((look) => ({ id: 'look-' + look, look, name: { player: 'U2C Player', exe: 'U2C EXE', lab: 'U2C LAB', scope: 'U2C SCOPE' }[look], blurb: 'Your studio look, drawn from the audio. No footage needed.',
    build(c) { return { clips: [make({ at: 0, len: c.total, src: 'look:' + look })], texts: [] }; } })),
];
// bars of build before the drop that the template wants in the section
for (const t of TEMPLATES) t.lead ??= 1;

/** ctx: { total, drop (beat of the first drop inside the section), spb, bpm, key, title, sources } */
export function buildTemplate(id, ctx, seed = 1) {
  const t = TEMPLATES.find((q) => q.id === id) || TEMPLATES[0];
  if (!t.look && !ctx.sources.length) return { clips: [], texts: [] };
  const out = t.build({ ...ctx, pick: makePicker(ctx.sources, seed) });
  return { ...out, capStyle: { size: 84, ...out.capStyle } };
}

/** The phrases where a drop starts (not the later phrases of the same drop). */
export const dropStarts = (song) => song.phrases.filter((q, i) => q.label === 'drop' && song.phrases[i - 1]?.label !== 'drop');
/** Section defaults: a whole phrase of about `sec` s that starts `lead` bars before the first drop (at most half the
 *  section), else the loudest window. */
export function defaultSection(track, sec = 15, lead = 1) {
  const n0 = track.bars.length, want = sec / track.barDur;
  let bars = 2; for (const n of [2, 4, 8, 16, 32, 64]) if (n <= n0 && Math.abs(Math.log(n / want)) < Math.abs(Math.log(bars / want))) bars = n;
  const song = track.song, pre = Math.min(lead, bars >> 1), at = dropStarts(song).map((q) => q.bar - 1 + song.startIdx);
  // a drop with its whole build in the file first; a drop near the very start only when there is no other
  for (const d of [...at.filter((d) => d >= pre), ...at.filter((d) => d < pre)]) { const k = Math.max(0, d - pre); if (k + bars <= n0) return { startBar: k, bars }; }
  let best = 0, bs = -1; for (let k = 0; k + bars <= n0; k++) { let s = 0; for (let j = k; j < k + bars; j++) s += song.bars[j]?.energy ?? 0; if (s > bs) { bs = s; best = k; } }
  return { startBar: best, bars };
}
/** Beat (inside the section) where the first drop starts; a quarter of the way in when there is none. */
export function dropBeat(track, startBar, bars) {
  const song = track.song, beat = (q) => (q.bar - 1 + song.startIdx - startBar) * 4;
  for (const list of [dropStarts(song), song.phrases.filter((q) => q.label === 'drop')])
    for (const q of list) { const b = beat(q); if (b >= 0 && b < bars * 4) return b; }
  return Math.min(4, bars * 2);
}
