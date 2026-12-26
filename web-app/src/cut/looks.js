// The four U2C Studio looks as full-frame clips: the same film renderer, fed the same clip data and a generated cue sheet.
import { createClipManager } from '../engine/clip.js';
import { createRenderer, makeSurface } from '../engine/render.js';
import { generateSheet } from '../cues/generate.js';
import { mergeDeep } from '../cues/schema.js';
import { DEFAULT_TAGS } from '../v8/tags.js';
import { loadAssets } from '../v8/assets.js';

export function createLooks(get, onReady) {
  const app = { store: { session: {}, project: {} }, assets: null };
  app.clip = createClipManager(app);
  const render = createRenderer(app), sheets = new Map(), surfaces = new Map();
  let loading = null;
  const load = () => loading || (loading = loadAssets(new URL('../../assets/', import.meta.url).href).then((a) => { app.assets = a; onReady(); }).catch((e) => console.warn('[cut] looks unavailable', e)));
  function sync() {
    const { project: p, track, buffer, inT, outT } = get();
    app.store.session = { track, buffer };
    app.store.project = { inT, outT, title: p.title, key: p.key || track.key, aspect: p.aspect === '169' ? '169' : '916', export: { loudness: -14 }, producer: p.handle };
    return app.store.project;
  }
  function entry() { const p = sync(); return app.clip.entry(p.inT, p.outT, { onReady }); }
  return {
    /** Resolves when a frame of any look can be drawn for the current section. */
    async ready() { await load(); await entry().promise; },
    draw(look, sec, W, H) {
      if (!app.assets) { load(); return null; }
      const e = entry(); if (!e.ready) return null;
      const p = app.store.project, k = [look, p.aspect, e.key].join('|');
      let sheet = sheets.get(k);
      if (!sheet) { sheet = generateSheet({ bars: e.bars, labels: e.labels, look, stage: 'nigredo', aspect: p.aspect, preset: 'default', meta: { title: p.title, seed: 'cut', spb: get().track.spb } }); sheets.set(k, sheet); }
      const size = `${W}x${H}|${p.aspect}`;
      let surf = surfaces.get(size);
      if (!surf) { const w = p.aspect === '916' ? Math.round(H * 9 / 16) : W; surf = makeSurface(w, p.aspect === '916' ? H : Math.round(w * 9 / 16)); surfaces.set(size, surf); }
      return render(p.inT + sec, surf, { ...p, look, stage: 'nigredo' }, get().track, { entry: e, sheet, tags: mergeDeep(DEFAULT_TAGS, sheet.tags), fps: 30 });
    },
  };
}
