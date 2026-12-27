// The four U2C Studio looks as full-frame clips: the studio's renderer, fed the same clip data and the studio's cue sheet
// with this project's look options (cut/lookopts.js) on top.
import { createClipManager } from '../engine/clip.js';
import { createRenderer, makeSurface } from '../engine/render.js';
import { createEvaluator } from '../cues/schema.js';
import { DEFAULT_TAGS } from '../v8/tags.js';
import { buildRegistry } from '../v8/registry.js';
import { loadAssets } from '../v8/assets.js';
import { loadFonts } from '../v8/core.js';
import { PRE_S } from '../cues/generate.js';
import { buildSheet, opts, tagsOf } from './lookopts.js';

export { PRE_S };
export function createLooks(get, onReady) {
  const app = { store: { session: {}, project: {} }, assets: null };
  app.clip = createClipManager(app);
  // v21 metadata overrides (project.meta), applied to the film data the way the studio's Meta tab does
  const film0 = app.clip.film;
  app.clip.film = (e, aspect) => {
    if (e?.D) {
      const D = e.D, m = app.store.project.meta || {};
      if (!D.__orig) Object.defineProperty(D, '__orig', { value: { fileInfo: { ...(D.fileInfo || {}) }, duration: D.song.duration }, enumerable: false });
      const fi = { ...D.__orig.fileInfo }; if (m.bits != null) fi.bits = m.bits || null; if (m.sr) fi.sr = m.sr; if (m.bytes != null) fi.bytes = m.bytes;
      D.fileInfo = fi; D.song.duration = m.duration || D.__orig.duration;
    }
    return film0(e, aspect);
  };
  let info = {};
  const render = createRenderer(app), sheets = new Map(), surfaces = new Map(), registries = new Map();
  let loading = null, builtIn = null;
  const images = new Map(); // cover id -> decoded image (or a pending promise)
  const load = () => loading || (loading = Promise.all([loadAssets(new URL('../../assets/', import.meta.url).href), Promise.race([loadFonts(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {})]).then(([a]) => { app.assets = a; builtIn = a.intro.covers.slice(); onReady(); }).catch((e) => console.warn('[cut] looks unavailable', e)));
  function sync() {
    const { project: p, track, buffer, inT, outT } = get();
    app.store.session = { track, buffer };
    app.store.project = { inT, outT, title: p.title, key: p.key || track.key, aspect: p.aspect === '169' ? '169' : '916', export: { loudness: -14 }, producer: p.handle, meta: p.meta || {} };
    return app.store.project;
  }
  function entry() { const p = sync(); return app.clip.entry(p.inT, p.outT, { onReady }); }
  // ---- covers: the film reads app.assets.intro.covers[i]; put the user's pictures there (or the built-in ones back)
  function decode(id, blob) {
    const have = images.get(id); if (have) return Promise.resolve(have);
    const url = URL.createObjectURL(blob), im = new Image(); im.src = url;
    const job = im.decode().then(() => { images.set(id, im); return im; }).catch(() => null).finally(() => URL.revokeObjectURL(url));
    images.set(id, job);
    return job;
  }
  function covers() {
    if (!app.assets) return [];
    const { project: p, coverFiles = {} } = get(), list = app.assets.intro.covers, want = opts(p).covers || {}, jobs = [];
    let changed = false;
    list.forEach((cur, i) => {
      const file = coverFiles[want[i]];
      let next = builtIn[i];
      if (file) {
        const have = images.get(want[i]);
        if (have instanceof HTMLImageElement) next = have;
        else { jobs.push(decode(want[i], file.blob).then(() => { covers(); onReady(); })); next = cur; }
      }
      if (next !== cur) { list[i] = next; changed = true; }
    });
    if (changed) list.v = (list.v || 0) + 1;
    return jobs;
  }
  function sheetFor(look) {
    const e = entry(); if (!e.ready) return null;
    const p = app.store.project, lk = opts(get().project), k = [look, p.aspect, e.key, JSON.stringify([lk.stage, lk.preset, lk.seed, lk.base, lk.tags, lk.tracks])].join('|');
    let sheet = sheets.get(k);
    if (!sheet) {
      if (sheets.size > 40) sheets.clear();
      sheet = buildSheet(lk, { bars: e.bars, labels: e.labels, look, aspect: p.aspect, title: p.title, spb: get().track.spb });
      sheets.set(k, sheet);
    }
    return { sheet, entry: e, lk };
  }
  return {
    /** Resolves when a frame of any look can be drawn for the current section. */
    async ready() { await load(); await entry().promise; await Promise.all(covers()); },
    /** The cue sheet in force for a look (null while the beat is being measured). */
    sheet(look) { return app.assets ? sheetFor(look)?.sheet || null : (load(), null); },
    /** Every property of the look, for the Advanced list. */
    registry(look) {
      const p = sync(), e = entry(), lk = opts(get().project), k = [look, p.aspect, lk.stage, e.bars, JSON.stringify(lk.tags)].join('|');
      let r = registries.get(k);
      if (!r) { if (registries.size > 20) registries.clear(); r = buildRegistry({ look, aspect: p.aspect, stage: lk.stage || 'nigredo', bars: e.bars, tags: lk.tags || {} }); registries.set(k, r); }
      return r;
    },
    /** What a property is at `beat` (from the section start). */
    value(look, path, beat, def) { const s = sheetFor(look); return s ? createEvaluator(s.sheet).value(path, beat, def) : def; },
    covers: () => (app.assets ? app.assets.intro.covers : []),
    draw(look, sec, W, H, blur = null) {
      if (!app.assets) { load(); return null; }
      covers();
      const s = sheetFor(look); if (!s) return null;
      const { sheet, entry: e, lk } = s, p = app.store.project;
      const size = `${W}x${H}|${p.aspect}`;
      let surf = surfaces.get(size);
      if (!surf) { const w = p.aspect === '916' ? Math.round(H * 9 / 16) : W; surf = makeSurface(w, p.aspect === '916' ? H : Math.round(w * 9 / 16)); surfaces.set(size, surf); }
      const one = (t, s, inf) => render(t, s, { ...p, look, stage: lk.stage || 'nigredo' }, get().track, { entry: e, sheet, tags: { ...tagsOf(lk) }, fps: blur?.fps || 30, preroll: lk.preroll ? PRE_S : 0, info: inf || (info = {}) });
      // motion blur (export only): the studio's own shutter pass, on the look's frames
      return blur ? blur.pass(one, p.inT + sec, surf, blur.fps, blur.shutter) : one(p.inT + sec, surf);
    },
    defaults: DEFAULT_TAGS,
    /** The clip entry of the section (studio modules ask for `app.clip.current()`). */
    entry: () => (app.assets ? entry() : null),
    /** What the last preview frame reported (camera position, look). */
    info: () => info,
    /** The film a look draws with (it knows its own click and typing moments); draw one frame first. */
    film() { return app.assets ? app.clip.film(entry(), app.store.project.aspect) : null; },
  };
}
