// The studio's own modules (keyframe timeline, inspector, shot list, presets, voice lab, ...) running on the Cut project.
// They all talk to an `app` object; this is that object. The cue store is the studio's (cues/store.js): it is filled from
// project.lk (lookopts.buildSheet) and every change made through it is written back (lookopts.fromSheet) as one Cut undo
// step, so undo, autosave, preview and export behave like any other edit.
import { createCueStore } from '../cues/store.js';
import { serializeSheet, newId, defaultEase, snapBeat, SNAPS } from '../cues/schema.js';
import { PRESETS, PLAYER_PRESETS } from '../cues/generate.js';
import { buildSheet, fromSheet, opts } from './lookopts.js';

export function createStudioKit(app) {
  const S = app.S, cues = createCueStore(), subs = new Set();
  const ui = { timeline: { snap: 'beat', magnet: true, density: 'fewer', closed: {}, collapsed: null, compact: null, pxPerBeat: 0 } };
  try { Object.assign(ui.timeline, JSON.parse(localStorage.getItem('u2c.cut.keys')) || {}); } catch {}
  let key = '', writing = false;
  const look = () => app.panels.lookId() || 'player';
  const aspect = () => (S.p.aspect === '169' ? '169' : '916');
  const spb = () => S.track.spb;
  const sx = { cues, app };
  sx.look = look;
  sx.presetNames = Object.fromEntries(PLAYER_PRESETS.map((k) => [k, PRESETS[k].name]));
  sx.ctx = () => { const e = app.looks.entry(); return { bars: e.bars, labels: e.labels, look: look(), aspect: aspect(), title: S.p.title, spb: spb() }; };
  const signature = () => JSON.stringify([look(), aspect(), S.p.title, S.p.lk, S.p.markers, S.p.startBar, S.p.bars, spb(), S.track.t0]);
  /** Bring the studio sheet up to date with the Cut project (after undo, a panel change, a new beat). */
  sx.sync = () => {
    if (!S.track) return false;
    if (writing) return true; // the sheet is the thing being written back
    const e = app.looks.entry(); if (!e?.ready) return false;
    const k = signature(); if (k === key) return true;
    key = k;
    const sheet = buildSheet(opts(S.p), sx.ctx()), t0 = app.startSec();
    sheet.markers = (S.p.markers || []).map((m) => ({ id: m.id, b: (m.s - t0) / spb(), label: m.label, kind: m.kind || 'cue' })).filter((m) => m.b >= -1e-6 && m.b <= app.total() + 1e-6);
    cues.replace(sheet, 'sync', true);
    subs.forEach((f) => f({}, ['project.inT', 'session.track'], 'sync'));
    return true;
  };
  function write(why) {
    const e = app.looks.entry(); if (!e?.ready) return;
    const live = why === 'preview';
    writing = true;
    app.begin();
    const lk = (S.p.lk ||= {}), preset = cues.sheet.meta.preset;
    if (preset && preset !== (lk.preset || 'default')) lk.preset = preset;
    const out = fromSheet(serializeSheet(cues.sheet), lk, sx.ctx());
    Object.assign(lk, { base: out.base, tags: out.tags, tracks: out.tracks });
    delete lk.base.look; delete lk.base.stage;
    const t0 = app.startSec(), total = app.total();
    const outside = (S.p.markers || []).filter((m) => { const b = (m.s - t0) / spb(); return b < -1e-6 || b > total + 1e-6; });
    const marks = (cues.sheet.markers || []).map((m) => ({ id: m.id, s: t0 + m.b * spb(), label: m.label, kind: m.kind }));
    if (marks.length || S.p.markers) S.p.markers = [...outside, ...marks].sort((a, b) => a.s - b.s);
    key = signature();
    if (live) { writing = false; app.draw(); return; }
    app.commit(why === 'view' ? 'lane view' : why);
    writing = false;
  }
  cues.subscribe((why) => { if (why !== 'sync' && why !== 'saved') write(why); });
  /** A studio edit, always on the current project. */
  sx.edit = (fn, label) => { sx.sync(); cues.edit(fn, label); };

  // ---- the parts of the studio app the modules read
  sx.store = {
    get project() {
      const t = app.startSec();
      return { look: look(), aspect: aspect(), title: S.p.title, producer: S.p.handle, key: S.p.key, stage: opts(S.p).stage || 'nigredo', inT: t, outT: t + app.dur(), loop: true, meta: S.p.meta || {}, timeline: ui.timeline, export: { fps: S.p.ex?.fps || 30 } };
    },
    get session() { return { track: S.track, buffer: S.buffer, exporting: app.exporting }; },
    set(patch) {
      const p = patch.project || {};
      if (p.timeline) { const { closed, ...rest } = p.timeline; Object.assign(ui.timeline, rest); if (closed) ui.timeline.closed = { ...ui.timeline.closed, ...closed }; try { localStorage.setItem('u2c.cut.keys', JSON.stringify(ui.timeline)); } catch {} subs.forEach((f) => f({}, ['project.timeline'])); }
      if (p.meta) app.edit((q) => { q.meta = { ...q.meta, ...p.meta }; }, 'metadata');
    },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    snapshot: () => JSON.parse(JSON.stringify(sx.store.project)),
  };
  sx.clock = { get playing() { return app.clock.playing; }, get ctx() { return app.clock.ctx; }, time: () => app.startSec() + S.playhead * spb(), pause: () => { if (app.clock.playing) app.toggle(); } };
  sx.clip = { current: () => app.looks.entry(), film: () => app.looks.film() };
  sx.registry = () => app.looks.registry(look());
  sx.lines = () => [0, 1, 2, 3].map((n) => cues.sheet.tags.social?.terminal?.[n] ?? app.looks.defaults.social.terminal[n]);
  sx.studio = { markDirty: () => app.draw(), layout() {}, sheetSync() {}, syncTools: () => sx.keys?.syncTools() };
  sx.toast = (t) => app.status(t);
  sx.panels = { sync: () => app.changed() };
  const playBeat = () => snapBeat(S.playhead, SNAPS[ui.timeline.snap] || 0);
  sx.actions = {
    seek: (sec) => app.seek((sec - app.startSec()) / spb()),
    loopChanged() {},
    togglePlay: () => app.toggle(),
    setProp(path, v, live = false) {
      sx.sync();
      const b = playBeat();
      // the U2C Player draws no 'hero' video cell, so a video switched on there starts as picture-in-picture
      const pip = path === 'video.on' && v && look() === 'player' && !cues.sheet.base['video.target'];
      const fn = (s) => {
        if (pip) s.base['video.target'] = 'pip';
        const tr = s.tracks.find((t) => t.path === path && t.keys.length);
        if (!tr) { s.base[path] = v; return; }
        tr.auto = false; const k = tr.keys.find((q) => Math.abs(q.b - b) < 1e-6);
        if (k) k.v = v; else { tr.keys.push({ id: newId(), b, v, ease: defaultEase(tr.kind) }); tr.keys.sort((a, c) => a.b - c.b); }
      };
      // live = a drag: preview only; the caller commits, so one drag is one undo step
      if (live) { cues.begin(); cues.preview(fn); } else cues.edit(fn, 'set ' + path);
    },
    setLook: (id) => app.setLook(id),
    setStage: (id) => app.edit((p) => { p.lk = { ...p.lk, stage: id }; delete p.lk.base?.['stage']; }, 'stage'),
    applyPreset: (id) => { if (look() !== 'player' && PLAYER_PRESETS.includes(id)) app.setLook('player'); app.applyPreset(id); sx.sync(); },
    setBpm: (v) => app.setBpm(v),
    setAspect: (a) => app.edit((p) => { p.aspect = a; }, 'format'),
  };
  return sx;
}

/** The studio's stylesheet, applied only inside `.sx` elements so it cannot reach Cut's own layout. */
export async function loadStudioCss() {
  const css = await (await fetch(new URL('../styles.css', import.meta.url))).text();
  const el = document.createElement('style');
  el.textContent = `@scope (.sx) {\n${css.replace(/:root/g, ':scope').replace(/@import[^;]+;/g, '')}\n}`;
  document.head.prepend(el);
}
