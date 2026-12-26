// Every U2C Cut template, checked without a browser:  node web-app/tests/cut-templates.mjs
import assert from 'node:assert/strict';
import { TEMPLATES, buildTemplate } from '../src/cut/templates.js';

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
  runs++;
  return out;
}

const NEW = ['flip', 'guess', 'versus', 'stems', 'rate', 'bars16'];
for (const id of ['cookup', 'dropswitch', 'splitcam', 'typebeat', 'photodump', 'fourup', 'lyrics', 'look-player', 'look-exe', 'look-lab', 'look-scope', ...NEW]) assert.ok(TEMPLATES.some((t) => t.id === id), `missing template ${id}`);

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
console.log(`cut templates OK: ${TEMPLATES.length} templates, ${runs} builds`);
