// Every U2C Cut template, checked without a browser:  node web-app/tests/cut-templates.mjs
import assert from 'node:assert/strict';
import { TEMPLATES, ROLE_NAMES, buildTemplate, defaultSection, dropBeat } from '../src/cut/templates.js';
import { clearY, drawText } from '../src/cut/render.js';

const video = (id, dur) => ({ id, kind: 'video', dur, hot: [0.5, 3, 6.5, dur - 0.2] });
const SETS = { 1: [video('a', 12)], 2: [video('a', 12), { id: 'p', kind: 'image', dur: 0, hot: [] }], 4: [video('a', 12), video('b', 2.5), video('c', 40), { id: 'p', kind: 'image', dur: 0, hot: [] }] };
const onGrid = (v) => Math.abs(v * 4 - Math.round(v * 4)) < 1e-9;
const strip = (o) => JSON.stringify(o, (k, v) => (k === 'id' ? undefined : v));
let runs = 0;

function check(tpl, ctx, label) {
  const out = buildTemplate(tpl.id, ctx, 7), src = new Map(ctx.sources.map((s) => [s.id, s]));
  assert.equal(strip(out), strip(buildTemplate(tpl.id, ctx, 7)), `${label}: not deterministic`);
  assert.ok(out.clips.length, `${label}: no clips`);
  const lanes = {};
  for (const c of out.clips) {
    assert.ok(onGrid(c.at) && onGrid(c.len) && c.len > 0, `${label}: off grid ${c.at}+${c.len}`);
    assert.ok(c.at >= 0 && c.at + c.len <= ctx.total + 1e-9, `${label}: outside the section ${c.at}+${c.len}`);
    (lanes[c.lane] ||= []).push(c);
    if (String(c.src).startsWith('look:')) continue;
    const s = src.get(c.src);
    assert.ok(s, `${label}: unknown source ${c.src}`);
    if (s.kind === 'video') assert.ok(c.in >= 0 && c.in < s.dur && c.in <= Math.max(0, s.dur - c.len * ctx.spb) + 1e-3, `${label}: in ${c.in} outside ${c.src}`);
    else assert.equal(c.in, 0, `${label}: photo with an in point`);
  }
  for (const [lane, l] of Object.entries(lanes)) {
    l.sort((a, b) => a.at - b.at);
    for (let i = 1; i < l.length; i++) assert.ok(l[i].at >= l[i - 1].at + l[i - 1].len - 1e-9, `${label}: overlap on ${lane} at ${l[i].at}`);
  }
  // no black hole on the bottom or only picture lane: something is on screen on every quarter beat
  for (let b = 0; b < ctx.total; b += 0.25) assert.ok(out.clips.some((c) => b >= c.at && b < c.at + c.len), `${label}: nothing on screen at ${b}`);
  for (const t of out.texts) assert.ok(onGrid(t.at) && onGrid(t.len) && t.len > 0 && t.at >= 0 && t.at + t.len <= ctx.total + 1e-9, `${label}: title "${t.text}" ${t.at}+${t.len}`);
  for (const t of out.texts.filter((q) => !q.kind)) {
    assert.ok(t.role in ROLE_NAMES, `${label}: title "${t.text}" has no role`);
    assert.ok(t.size >= (t.role === 'hook' ? 84 : 54) && (t.role !== 'hook' || t.size <= 110), `${label}: "${t.text}" ${t.role} at ${t.size} px`);
    assert.ok(t.x >= 0.12 && t.x <= 0.88 && t.y >= 0.15 && t.y <= 0.78, `${label}: "${t.text}" outside the safe zone`);
  }
  assert.equal(out.capStyle.size, 84, `${label}: caption size`);
  if (tpl.id === 'fourup') { // the tiles end on the drop (or on the middle bar line when there is no room for a build)
    const d = ctx.drop >= 4 && ctx.drop <= ctx.total - 4 ? ctx.drop : 4 * Math.floor(ctx.total / 8) || ctx.total / 2;
    for (const region of ['q0', 'q1', 'q2', 'q3']) assert.ok(out.clips.some((q) => q.region === region && q.at === 0), `${label}: ${region} is black at the start`);
    for (const c of out.clips.filter((q) => q.region.startsWith('q') && !q.dim)) assert.equal(c.at + c.len, d, `${label}: tiles end at ${c.at + c.len}, drop ${d}`);
  }
  runs++;
  return out;
}

const NEW = ['flip', 'guess', 'versus', 'stems', 'rate', 'bars16'];
for (const id of ['cookup', 'dropswitch', 'splitcam', 'typebeat', 'photodump', 'fourup', 'lyrics', 'look-player', 'look-exe', 'look-lab', 'look-scope', 'dropfirst', 'wrapped', 'wish', ...NEW]) assert.ok(TEMPLATES.some((t) => t.id === id), `missing template ${id}`);

for (const tpl of TEMPLATES) for (const [n, sources] of Object.entries(SETS)) for (const bars of [2, 4, 8, 16, 32]) {
  const total = bars * 4, drops = [...new Set([0, 4, 8, total / 2, total - 4])].filter((d) => d >= 0 && d < total);
  for (const drop of drops) for (const bpm of [70, 140, 180]) {
    const out = check(tpl, { total, drop, spb: 60 / bpm, bpm, key: 'F min', title: 'Night Shift', sources }, `${tpl.id} src=${n} bars=${bars} drop=${drop} bpm=${bpm}`);
    if (NEW.includes(tpl.id)) { // hook on frame 0, and the last beat is the first picture again
      assert.ok(out.texts.some((t) => t.at === 0 && !t.kind), `${tpl.id}: no hook at 0`);
      const first = out.clips.filter((c) => c.at === 0), last = out.clips.filter((c) => c.at === total - 1);
      for (const f of first) assert.ok(last.some((l) => l.lane === f.lane && l.src === f.src && l.region === f.region && l.scale === f.scale), `${tpl.id} bars=${bars} drop=${drop}: end does not loop`);
    }
  }
}
for (const tpl of TEMPLATES.filter((t) => t.look)) for (const bars of [2, 8]) check(tpl, { total: bars * 4, drop: 4, spb: 0.4, bpm: 150, key: 'F min', title: 'x', sources: [] }, `${tpl.id} with no footage`);
for (const t of TEMPLATES) assert.equal(t.lead, ['flip', 'guess', 'versus', 'stems', 'fourup', 'dropfirst', 'wrapped'].includes(t.id) ? 4 : ['rate', 'wish'].includes(t.id) ? 2 : 1, `${t.id}: lead ${t.lead}`);

// the default section starts `lead` bars before the drop
const labels = ['intro', 'intro', 'drop', 'drop', 'break', 'drop'];
const track = { bars: Array.from({ length: 24 }, (_, i) => i * 1.7), barDur: 1.7, song: { startIdx: 0, bars: [], phrases: labels.map((label, i) => ({ bar: i * 4 + 1, label })) } };
for (const [lead, start] of [[1, 7], [2, 6], [4, 4]]) {
  const s = defaultSection(track, 15, lead);
  assert.deepEqual(s, { startBar: start, bars: 8 });
  assert.equal(dropBeat(track, s.startBar, s.bars), lead * 4);
}
assert.equal(defaultSection(track, 15).startBar, 7);
assert.equal(defaultSection(track, 7, 4).startBar, 6, 'a 4-bar section keeps half of it for the drop');

// captions move off titles and stay inside 15-78 %
const H = 1920, cap = [200, 0.68 * H - 60, 600, 120], title = [300, 0.66 * H, 400, 100];
assert.equal(clearY(cap, 0.68, [], H), 0.68);
const y = clearY(cap, 0.68, [title], H);
assert.ok((y * H + 60 <= title[1] || y * H - 60 >= title[1] + title[3]) && y * H - 60 >= 0.15 * H && y * H + 60 <= 0.78 * H, `caption still on the title: ${y}`);
// the free supporting line is one role only, so typed words cannot land on a label
const all = TEMPLATES.flatMap((tpl) => buildTemplate(tpl.id, { total: 32, drop: 16, spb: 0.4, bpm: 150, key: 'F min', title: 'x', sources: SETS[4] }, 1).texts);
assert.deepEqual([...new Set(all.filter((t) => t.role === 'sub').map((t) => t.text))], ['wait for the flip']);
// with photos both halves share every file; with video only they keep one each
for (const id of ['splitcam', 'versus']) {
  const used = (sources) => ['top', 'bottom'].map((r) => new Set(buildTemplate(id, { total: 64, drop: 16, spb: 0.4, bpm: 150, key: 'F', title: 'x', sources }, 1).clips.filter((c) => c.region === r && c.at < 63).map((c) => c.src)));
  const [top, bottom] = used(SETS[4]);
  assert.equal(new Set([...top, ...bottom]).size, 4, `${id}: a file is never used`);
  assert.deepEqual(used(SETS[4].slice(0, 3)).map((s) => s.size), [1, 1], `${id}: video only`);
}
// no title box leaves the frame, wherever it is put and however long it is
let px = 0;
const g = { save() {}, restore() {}, set font(f) { px = parseFloat(f.split(' ')[1]); }, measureText: (s) => ({ width: s.length * px * 0.6 }) };
for (const [W, H] of [[1080, 1920], [1920, 1080]]) for (const x of [0, 0.19, 0.5, 0.9, 1]) for (const y of [0, 0.5, 1]) for (const align of ['center', 'left'])
  for (const str of ['A', 'a much longer supporting line that goes on and on '.repeat(3), 'Supercalifragilisticexpialidocious']) for (const size of [54, 260]) {
    const [bx, by, bw, bh] = drawText(g, W, H, { text: str, style: 'box', size, x, y, align, upper: true }, null, -1, { dry: true });
    assert.ok(bx >= 0 && by >= 0 && bx + bw <= W + 1e-6 && by + bh <= H + 1e-6, `"${str.slice(0, 12)}" ${size} at ${x},${y}: ${[bx, by, bw, bh].map(Math.round)}`);
  }
console.log(`cut templates OK: ${TEMPLATES.length} templates, ${runs} builds`);
