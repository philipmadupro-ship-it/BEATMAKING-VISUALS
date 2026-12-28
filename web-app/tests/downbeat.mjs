// Bar 1 and file-name facts, checked without a browser:  node web-app/tests/downbeat.mjs
// Each beat is synthesised with a known first downbeat; the analysed grid must put a bar line there (within 40 ms).
import assert from 'node:assert/strict';
import { analyzeMono, makeGrid } from '../src/analysis/dsp.js';
import { metaFromFilename } from '../src/analysis/index.js';

const SR = 44100;
let seed = 1;
const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;

/** pat: { bpm, bars, lead (s of silence), bar(n) -> { kick, snare, hat, stab, bass: [beats] }, pickup: [beats before bar 1, snare] } */
function synth({ bpm, bars = 16, lead = 0, bar, pickup = [] }) {
  const b = 60 / bpm, start = lead + (pickup.length ? Math.ceil(Math.max(...pickup)) * b : 0);
  const x = new Float32Array(Math.ceil((start + bars * 4 * b + 0.3) * SR));
  const add = (t, len, f) => { const s = Math.round(t * SR); for (let i = 0; i < len * SR && s + i < x.length; i++) if (s + i >= 0) x[s + i] += f(i / SR); };
  const kick = (t) => add(t, 0.4, (u) => 0.6 * Math.sin(2 * Math.PI * (48 * u + 6 * (1 - Math.exp(-30 * u)))) * Math.exp(-5 * u));
  const snare = (t) => add(t, 0.2, (u) => (0.4 * noise() + 0.15 * Math.sin(2 * Math.PI * 185 * u)) * Math.exp(-18 * u));
  const hat = (t) => { let p = 0; add(t, 0.04, (u) => { const n = noise(), v = n - p; p = n; return 0.07 * v * Math.exp(-70 * u); }); };
  const stab = (t) => add(t, 0.5, (u) => 0.06 * (Math.sin(2 * Math.PI * 220 * u) + Math.sin(2 * Math.PI * 277 * u)) * Math.min(1, u / 0.01) * Math.exp(-4 * u));
  const bass = (t) => add(t, 2 * b, (u) => 0.3 * Math.sin(2 * Math.PI * 46.25 * u) * Math.min(1, u / 0.005) * Math.exp(-2 * u));
  const fns = { kick, snare, hat, stab, bass };
  for (const o of pickup) snare(start - o * b);
  for (let n = 0; n < bars; n++) for (const [name, at] of Object.entries(bar(n))) for (const p of at) fns[name](start + (n * 4 + p) * b);
  return { x, start };
}

const eighths = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], sixteenths = Array.from({ length: 16 }, (_, i) => i / 4);
const trap = (full = () => true) => (n) => (full(n) ? { kick: [0, 1.75, 2.5], snare: [2], hat: sixteenths, stab: [0, 2.5] } : { stab: [0, 1, 2, 3] });
const boombap = () => ({ kick: [0, 2.5], snare: [1, 3], hat: eighths, stab: [0] });
const boombap13 = () => ({ kick: [0, 2], snare: [1, 3], hat: eighths });
// the app's demo beat (synthDemo): intro 4 bars without drums, full, a 2-bar break, back
const demo = (n) => ({ hat: eighths, stab: [0, 2.5], ...((n >= 4 && n < 12) || n >= 14 ? { kick: n % 2 ? [0, 0.75, 1.75, 2.5] : [0, 1.75, 2.5, 3.5], snare: n % 4 === 3 ? [2, 3.75] : [2], bass: [0] } : n >= 12 ? { bass: [0] } : {}) });

const CASES = [
  ['demo pattern, 140', { bpm: 140, bar: demo }],
  ['trap, 148, pad intro 8 bars then drop', { bpm: 148, bars: 32, bar: trap((n) => (n >= 8 && n < 24) || n >= 28) }],
  ['trap, 140, drums from bar 1', { bpm: 140, bar: trap() }],
  ['trap, 130, silent lead-in 1.3 s', { bpm: 130, lead: 1.3, bar: trap() }],
  ['trap, 142, one-beat snare pickup', { bpm: 142, bar: trap(), pickup: [1, 0.5] }],
  ['trap, 150, two-beat fill pickup', { bpm: 150, bar: trap(), pickup: [2, 1.5, 1, 0.75, 0.5, 0.25] }],
  ['boom bap, 92', { bpm: 92, bar: boombap }],
  ['boom bap, 96, kick on 1 and 3, silent lead-in', { bpm: 96, lead: 0.9, bar: boombap13 }],
  ['boom bap, 90, three-beat pickup', { bpm: 90, bar: boombap, pickup: [3] }],
  ['boom bap, 94, intro then drop', { bpm: 94, bar: (n) => (n < 4 ? { stab: [0, 2] } : boombap()) }],
];

let bad = 0;
for (const [name, pat] of CASES) {
  seed = 1;
  const { x, start } = synth(pat), a = analyzeMono(x, SR, x.length / SR), g = makeGrid(a, a.bpmDetected);
  const bar = 240 / pat.bpm, d = (((g.t0 - start) % bar) + bar) % bar, err = Math.min(d, bar - d);
  const pass = Math.abs(a.bpmDetected - pat.bpm) < 0.1 && err < 0.04;
  if (!pass) bad++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${a.bpmDetected} BPM, bar 1 at ${g.t0.toFixed(3)} s (true ${(start % bar).toFixed(3)}), ${(err / (bar / 4)).toFixed(2)} beats off`);
  if (name.startsWith('demo')) assert.ok(g.t0 < 0.03, `demo bar 1 must be at 0, got ${g.t0}`);
}
assert.equal(bad, 0, `${bad} beats with a wrong bar line`);

const KEYS = [['Black Coupe 148bpm Am.wav', 'Black Coupe', 148, 'A min'], ['night_shift_F#maj_140.mp3', 'night shift', 140, 'F# maj'], ['loop-fmin-128.wav', 'loop', 128, 'F min'],
  ['COLD FRONT (Bbmaj) 92 BPM.wav', 'COLD FRONT', 92, 'A# maj'], ['dark C# minor 150bpm.wav', 'dark', 150, 'C# min'], ['A Major Problem.wav', 'A Major Problem', null, null], ['I Am Him 140.wav', 'I Him', 140, null], ['Night Shift.wav', 'Night Shift', null, null]];
for (const [file, title, bpm, key] of KEYS) {
  const m = metaFromFilename(file);
  assert.equal(m.key, key, `${file}: key ${m.key}`); assert.equal(m.bpm, bpm, `${file}: bpm ${m.bpm}`);
  assert.equal(m.title, title, `${file}: title ${m.title}`);
}
console.log(`downbeat OK: ${CASES.length} beats, ${KEYS.length} file names`);
