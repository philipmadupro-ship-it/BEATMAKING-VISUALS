// The look options of a Cut project (pure, no DOM). Stored in project.lk, so undo, redo, autosave and reload carry them:
//   { stage, preset, seed, preroll, base: {path: value}, tags: {deep tag overrides}, tracks: {path: {kind, keys}}, covers: {slot: id} }
// The sheet is the studio's generated sheet with those overrides on top. Key times are beats from the section start.
import { generateSheet } from '../cues/generate.js';
import { parseSheet, serializeSheet, defaultEase, laneOf, mergeDeep, flattenTags, newId } from '../cues/schema.js';
import { DEFAULT_TAGS } from '../v8/tags.js';
import { UFX_PATHS } from '../v8/usereffects.js';

export const CUE_PATHS = {
  CAM: ['camera.shot'],
  TXT: ['term.line', 'text.cue'],
  FX: ['fx.invert', 'fx.glitch', 'fx.flash', 'logo.hero', ...UFX_PATHS],
};
export const CUE_KIND = { 'camera.shot': 'shot', 'term.line': 'clip', 'text.cue': 'clip', 'fx.invert': 'clip', 'fx.glitch': 'clip', 'fx.flash': 'event', 'logo.hero': 'clip', ...Object.fromEntries(UFX_PATHS.map((p) => [p, 'clip'])) };
export const look = (src) => (String(src).startsWith('look:') ? String(src).slice(5) : null);
export const opts = (p) => p.lk || {};

/** Lane switches set in the keyframe timeline (mute, solo, lock, target, lane height). */
const flagsOf = (t) => Object.fromEntries(['mute', 'lock', 'solo', 'target', 'h'].filter((f) => t[f]).map((f) => [f, t[f]]));
const clone = (v) => JSON.parse(JSON.stringify(v));
const meta = (lk, title, spb) => ({ title, seed: lk.seed ?? 'cut', spb });
const generated = (lk, { bars, labels, look: l, aspect, title, spb }) =>
  generateSheet({ bars, labels, look: l, stage: lk.stage || 'nigredo', aspect, preset: lk.preset || 'default', meta: meta(lk, title, spb) });

/** The cue sheet one look draws with: generated from the beat, then the user's overrides. */
export function buildSheet(lk, ctx) {
  const g = generated(lk, ctx);
  for (const [path, t] of Object.entries(lk.tracks || {})) {
    const i = g.tracks.findIndex((q) => q.path === path);
    const next = { id: newId('t'), path, kind: t.kind, lane: i >= 0 ? g.tracks[i].lane : laneOf(path), ...flagsOf(t), auto: false, keys: t.keys.map((k) => ({ ...k, id: newId(), ease: k.ease || defaultEase(t.kind) })) };
    if (i >= 0) g.tracks[i] = next; else g.tracks.push(next);
  }
  // a constant override of an animated property replaces its track (an un-edited auto track would win over the base value)
  for (const [path, v] of Object.entries(lk.base || {})) {
    const i = g.tracks.findIndex((q) => q.path === path);
    if (i >= 0) g.tracks[i] = { ...g.tracks[i], auto: false, keys: [{ id: newId(), b: 0, v, ease: defaultEase(g.tracks[i].kind), ...(g.tracks[i].kind === 'shot' ? { transition: 'cut' } : {}) }] };
    g.base[path] = v;
  }
  g.tags = clone(lk.tags || {});
  return g;
}

/** The reverse, for a sheet edited in U2C Studio: keep only what differs from what would be generated anyway. */
export function fromSheet(doc, lk, ctx) {
  const sheet = parseSheet(doc), gen = generated(lk, ctx), base = {}, tracks = {};
  for (const [path, v] of Object.entries(sheet.base)) if (JSON.stringify(gen.base[path]) !== JSON.stringify(v)) base[path] = v;
  for (const t of sheet.tracks) {
    const flags = flagsOf(t);
    if ((t.auto && !Object.keys(flags).length) || t.path === 'look' || t.path === 'stage') continue;
    const keys = t.keys.map(({ id, ...k }) => k);
    if (keys.length === 1 && keys[0].b === 0 && !['clip', 'event'].includes(t.kind) && !Object.keys(flags).length && !keys[0].ty) base[t.path] = keys[0].v;
    else tracks[t.path] = { kind: t.kind, keys, ...flags };
  }
  return { base, tags: clone(sheet.tags || {}), tracks };
}
export const toDoc = (sheet) => serializeSheet(sheet);

export const tagsOf = (lk) => mergeDeep(DEFAULT_TAGS, lk.tags || {});
export const flatTags = (lk) => flattenTags(tagsOf(lk));
export const getPath = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

/** Remove one tag override (and any object or list left empty by it). A list item goes back to the default text. */
export function unsetTag(lk, path) {
  const parts = path.split('.'), chain = [];
  let o = lk.tags;
  for (let i = 0; o && i < parts.length - 1; i++) { chain.push([o, parts[i]]); o = o[parts[i]]; }
  if (!o) return;
  if (Array.isArray(o)) o[parts.at(-1)] = getPath(DEFAULT_TAGS, path); else delete o[parts.at(-1)];
  for (let i = chain.length - 1; i >= 0; i--) {
    const [parent, k] = chain[i], v = parent[k], same = Array.isArray(v) && JSON.stringify(v) === JSON.stringify(getPath(DEFAULT_TAGS, parts.slice(0, i + 1).join('.')));
    if (same || (!Array.isArray(v) && typeof v === 'object' && !Object.keys(v).length)) delete parent[k];
  }
}
export function setBase(p, path, v) { const lk = (p.lk ||= {}); (lk.base ||= {})[path] = v; if (lk.tracks) delete lk.tracks[path]; }
export function resetBase(p, path) { const lk = p.lk; if (!lk) return; delete lk.base?.[path]; delete lk.tracks?.[path]; }
export const overridden = (lk, path) => path in (lk.base || {}) || path in (lk.tracks || {});

/** The keys of one cue path as the sheet has them now (copied, ready to edit). */
export function cueKeys(sheet, path) {
  const t = sheet.tracks.find((q) => q.path === path);
  return t ? t.keys.map(({ id, ...k }) => ({ ...k })) : [];
}
/** Store an edited key list as the user's own track. */
export function setCues(p, sheet, path, keys) {
  const lk = (p.lk ||= {});
  delete lk.base?.[path];
  (lk.tracks ||= {})[path] = { kind: CUE_KIND[path], keys: keys.sort((a, b) => a.b - b.b) };
}
