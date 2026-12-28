// Carry the beat and the look settings between U2C Cut (cut.html) and U2C Studio (index.html), in this browser only.
// One record per direction in IndexedDB; the page that opens with ?from=<the other> takes it once.
import { kv } from '../util/idb.js';
import { serializeSheet, beatsToBbt } from '../cues/schema.js';
import { look as lookOf, opts } from './lookopts.js';

const db = () => kv('u2c-handoff');
export async function give(from, record) { if (!(await db().put(from, record))) throw new Error('this browser cannot store the hand-over'); }
export async function takeHandoff(from) {
  if (new URLSearchParams(location.search).get('from') !== from) return null;
  history.replaceState(null, '', location.pathname);
  const rec = await db().get(from);
  if (rec) await db().del(from);
  return rec || null;
}

/** Cut -> Studio. */
export async function sendToStudio(app) {
  const S = app.S, lk = opts(S.p), clip = S.p.clips.find((c) => S.sel.has(c.id) && lookOf(c.src)) || S.p.clips.find((c) => lookOf(c.src));
  const look = clip ? lookOf(clip.src) : S.p.look || 'player';
  app.status('Opening U2C Studio…');
  await app.looks.ready();
  const sheet = serializeSheet(app.looks.sheet(look));
  if (!sheet.tags.producer && S.p.handle) sheet.tags.producer = S.p.handle;
  const inT = app.startSec();
  const marks = app.timeline.markers().map((m) => ({ at: beatsToBbt(m.b), label: m.label, kind: 'cue' }));
  if (marks.length) sheet.markers = marks;
  await give('cut', {
    audio: S.beat ? { blob: S.beat, name: S.beat.name || 'beat.wav' } : null,
    title: S.p.title, key: app.key(), producer: sheet.tags.producer || S.p.handle, look, stage: lk.stage || 'nigredo', aspect: S.p.aspect === '169' ? '169' : '916',
    preroll: !!lk.preroll, bpm: S.track.bpm, t0: S.track.t0, inT, outT: inT + app.dur(), sheet,
    covers: Object.entries(lk.covers || {}).map(([slot, id]) => S.coverFiles[id] && { slot: +slot, ...S.coverFiles[id] }).filter(Boolean),
  });
  location.href = 'index.html?from=cut';
}
