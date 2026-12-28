// U2C Cut: state, media, audio, preview and export. The timeline and the panels are their own modules.
import { createClock } from '../engine/clock.js';
import { analyzeBuffer, decodeFile, metaFromFilename, synthDemo, regrid } from '../analysis/index.js';
import { exportOffline, canOffline } from '../export/offline.js';
import { prepareAudio } from '../export/audio.js';
import { saveFile } from '../export/save.js';
import { loadLibs } from '../lib/cdn.js';
import { kv } from '../util/idb.js';
import { slug } from '../util/draw.js';
import * as M from './model.js';
import { TEMPLATES, buildTemplate, defaultSection, dropBeat } from './templates.js';
// the same frame the template panel shows: a moment with the template's own words on it
const posterBeat = (p, drop) => {
  const t = p.texts.find((q) => q.role === 'hook') || p.texts.filter((q) => q.role === 'layer' && !q.ref).pop(), after = drop + 0.6;
  return Math.max(0, Math.min(M.totalBeats(p) - 0.5, t && !(after >= t.at && after < t.at + t.len) ? t.at + t.len - 0.5 : after));
};
import { importMedia, kindOf, seek, videoEl } from './media.js';
import { drawFrame } from './render.js';
import { createBlur } from '../engine/render.js';
import { createLooks, PRE_S } from './looks.js';
import * as LK from './lookopts.js';
import { PLAYER_PRESETS } from '../cues/generate.js';
import { bbtToBeats } from '../cues/schema.js';
import { sendToStudio, takeHandoff } from './handoff.js';
import { createTimeline } from './timeline.js';
import { createPanels } from './panels.js';
import { icon } from './icons.js';
import { createStudioKit, loadStudioCss } from './studiokit.js';
import { createKeysView } from './keysview.js';
import { createExtras } from './extras.js';
import { createProjects } from './projects.js';
import { createViewer } from './viewer.js';
import { createPalette } from './palette.js';
import { VOICE_ATS } from '../v8/tags.js';
import { mixUiSounds } from '../export/uisounds.js';
import { measure } from '../export/audio.js';

const $ = (s) => document.querySelector(s);
const FPS = 30, db = kv('u2c-cut');
const clock = createClock();
const S = { p: M.newProject(), track: null, buffer: null, beat: null, vocal: null, voiceTag: null, media: [], coverFiles: {}, introAt: null, sel: new Set(), tool: 'v', zoom: 28, snapOn: true, playhead: 0, hits: [], base: null, voiceTake: null, sfx: {}, videoFile: null };
// "edited" lives in the project, so undo and reload bring it back with the timeline it describes
Object.defineProperty(S, 'edited', { get: () => !!S.p.edited, set: (v) => { S.p.edited = v; } });
const app = { S, M, clock, TEMPLATES };
window.u2cCut = app;
const status = (t) => { $('#status').textContent = t; };
app.status = status;
const spb = () => M.beatSec(S.track);
app.spb = spb;
app.key = () => S.p.key || S.track.key;
app.startSec = () => M.sectionStart(S.p, S.track);
app.dur = () => M.sectionDur(S.p, S.track);
app.total = () => M.totalBeats(S.p);
app.mediaById = (id) => S.media.find((m) => m.id === id);

// ---- history: the project object is the only undoable thing
let past = [], future = [], pending = null;
app.begin = () => { if (pending == null) pending = JSON.stringify(S.p); };
let names = [], redoNames = [];
app.commit = (label) => { if (pending != null && pending !== JSON.stringify(S.p)) { past.push(pending); names.push(label || describe(JSON.parse(pending), S.p)); if (past.length > 200) { past.shift(); names.shift(); } future = []; redoNames = []; S.edited = true; } pending = null; app.changed(); };
app.history = () => ({ past: names, future: [...redoNames].reverse() });
/** Walk `steps` through the history: negative undoes, positive redoes. */
app.jump = (steps) => { for (let i = 0; i < Math.abs(steps); i++) (steps < 0 ? app.undo : app.redo)(); };
app.canUndo = () => past.length > 0;
app.edit = (fn, label) => { app.begin(); fn(S.p); app.commit(label); };
// undo keeps the selection (ids that no longer exist simply match nothing), so the properties stay on what you were editing
app.undo = () => { if (!past.length) return; redoNames.push(names.pop()); future.push(JSON.stringify(S.p)); S.p = JSON.parse(past.pop()); pending = null; app.changed(); };
app.redo = () => { if (!future.length) return; names.push(redoNames.pop()); past.push(JSON.stringify(S.p)); S.p = JSON.parse(future.pop()); pending = null; app.changed(); };

let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = 0; db.put('project', { p: S.p }); };
const persist = () => { if (replacing) return; clearTimeout(saveT); saveT = setTimeout(save, 250); };
addEventListener('pagehide', () => { if (saveT) save(); });
const persistFiles = () => replacing ? Promise.resolve(true) : db.put('files', { voiceTake: S.voiceTake, sfx: S.sfx, videoFile: S.videoFile, voiceTag: S.voiceTag && { blob: S.voiceTag.blob, name: S.voiceTag.name }, covers: S.coverFiles, media: S.media.map(({ url, ...m }) => m), beat: S.beat, vocal: S.vocal && { blob: S.vocal.blob, name: S.vocal.name, offset: S.vocal.offset, volume: S.vocal.volume } })
  .then((ok) => { if (!ok) status('This browser could not store the files. They will be gone after a reload.'); });
app.persistFiles = persistFiles;
// opening or starting a project writes storage and reloads; nothing still pending may overwrite it
let replacing = false;
app.replaceStored = async (project, files) => { replacing = true; clearTimeout(saveT); saveT = 0; return (await db.put('project', project)) && (await db.put('files', files)); };
app.clearStored = async () => { replacing = true; clearTimeout(saveT); saveT = 0; await db.del('project'); await db.del('files'); };
/** A short name for one undo step, from what changed. */
function describe(a, b) {
  const diff = (k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]);
  const list = (k, one) => { const x = a[k] || [], y = b[k] || []; return y.length > x.length ? `add ${one}` : y.length < x.length ? `delete ${one}` : `change ${one}`; };
  if (diff('template')) return `template ${b.template}`;
  if (diff('bpm') || diff('t0')) return 'beat grid';
  if (diff('startBar') || diff('bars')) return 'section';
  if (diff('aspect')) return 'format';
  if (diff('title')) return 'title';
  if (diff('clips')) return list('clips', 'clip');
  if (diff('texts')) return list('texts', 'text');
  if (diff('markers')) return list('markers', 'marker');
  if (diff('lk')) { const k = Object.keys({ ...a.lk, ...b.lk }).find((q) => JSON.stringify(a.lk?.[q]) !== JSON.stringify(b.lk?.[q])); return `look ${k === 'base' || k === 'tracks' ? Object.keys({ ...a.lk?.[k], ...b.lk?.[k] }).find((q) => JSON.stringify(a.lk?.[k]?.[q]) !== JSON.stringify(b.lk?.[k]?.[q])) || k : k}`; }
  return Object.keys(b).find(diff) || 'edit';
}
app.changed = () => { syncProject(); app.sx?.sync(); persist(); timeline.render(); panels.render(); draw(); app.viewer?.refresh(); refreshAudio(); $('#title').value === S.p.title || document.activeElement === $('#title') || ($('#title').value = S.p.title); };

/** Bar 1 is a phase: any downbeat describes the same grid, so keep it inside the first bar. */
const inBar = (t, bpm) => ((t % (240 / bpm)) + 240 / bpm) % (240 / bpm);
const nearestBar = (track, sec) => track.bars.reduce((best, t, i) => (Math.abs(t - sec) < Math.abs(track.bars[best] - sec) ? i : best), 0);

// ---- what has to follow the project after any change (and after undo)
const trash = new Map(); // media removed from the bin, kept until reload so undo can bring it back
function syncProject() {
  if (!S.base) return;
  const bpm = S.p.bpm || S.base.bpm, t0 = inBar(S.p.t0 ?? S.base.t0, bpm);
  if (S.track.bpm !== bpm || Math.abs(S.track.t0 - t0) > 1e-6) { S.track = S.p.bpm == null && S.p.t0 == null ? S.base : regrid(S.base, bpm, t0); app.thumbsDirty = true; }
  const n = S.track.bars.length; S.p.bars = Math.max(1, Math.min(S.p.bars, n)); S.p.startBar = Math.max(0, Math.min(S.p.startBar, n - S.p.bars));
  let back = false;
  for (const c of S.p.clips) if (trash.has(c.src)) { const m = trash.get(c.src); trash.delete(c.src); m.url = URL.createObjectURL(m.blob); S.media.push(m); back = true; }
  if (back) persistFiles();
  if (S.playhead > app.total() - 1e-3) app.seek(app.total());
}
/** Cut everything that hangs over the end of the section. */
app.clampToSection = (p) => {
  const total = M.totalBeats(p), fit = (list) => list.filter((c) => c.at < total - 1e-6).map((c) => ({ ...c, len: Math.min(c.len, total - c.at) }));
  p.clips = fit(p.clips); p.texts = fit(p.texts);
};

// ---- templates
app.ctxFor = (p) => ({ total: M.totalBeats(p), drop: dropBeat(S.track, p.startBar, p.bars), spb: spb(), bpm: S.track.bpm, key: p.key || S.track.key, title: p.title, sources: S.media });
/** Where a template wants the section: `lead` bars before the drop, unless the user placed it by hand. */
app.placed = (p, id = p.template) => {
  if (p.hand) return p;
  const lead = TEMPLATES.find((t) => t.id === id)?.lead ?? 1;
  return { ...p, ...defaultSection(S.track, p.bars * S.track.barDur, lead) };
};
/** The user's words go back into the new template's titles by role (templates.js ROLE_NAMES; a second one is "layer2"). */
function words(texts, copy = {}) {
  const seen = {};
  for (const t of [...texts].sort((a, b) => a.at - b.at)) {
    t.def = { style: t.style, size: t.size, x: t.x, y: t.y, upper: t.upper, color: t.color, align: t.align };
    if (!t.role || t.kind) continue;
    const list = (seen[t.role] ||= []); let i = list.indexOf(t.text); if (i < 0) i = list.push(t.text) - 1;
    t.ck = t.role + (i ? i + 1 : ''); t.orig = t.text;
    if (copy[t.ck] != null) t.text = copy[t.ck];
  }
  return texts;
}
app.templated = (id, p = S.p, seed = p.seed) => {
  const q = app.placed(p, id), out = buildTemplate(id, app.ctxFor(q), seed), tpl = TEMPLATES.find((t) => t.id === id);
  const total = M.totalBeats(q), own = p.texts.filter((t) => t.own && t.at < total - 1e-6).map((t) => ({ ...t, len: Math.min(t.len, total - t.at) }));
  const cs = { ...p.capStyle, preset: 'highlight', y: 0.68, size: 64, words: 4, ...(out.capStyle || {}), on: p.capStyle.on, upper: p.capStyle.upper, offset: p.capStyle.offset };
  if (p.capStyle.userAccent) cs.accent = p.capStyle.accent; else cs.accent = out.capStyle?.accent;
  return { ...q, template: id, seed, peek: out.peek || null, clips: out.clips, texts: [...words(out.texts, p.copy), ...own], capStyle: cs, look: tpl.look || null };
};
app.applyTemplate = (id, seed = S.p.seed) => {
  if (!S.track) return;
  const t = TEMPLATES.find((q) => q.id === id);
  if (!t.look && !S.media.length) status('Drop footage or photos to use this template. The U2C looks work without any.');
  app.begin(); S.p = app.templated(id, S.p, seed); S.sel.clear(); app.commit(); S.edited = false; persist();
};

// ---- the user's words
/** Change one title; template titles are remembered by role, and their twins (the loop's last beat) follow. */
app.setText = (p, t, value) => {
  t.text = value;
  if (!t.ck) return;
  p.copy = { ...p.copy, [t.ck]: value };
  for (const q of p.texts) if (q.ck === t.ck) q.text = value;
};
/** An emptied template title goes back to the template's own words. */
app.settleText = (p, t) => {
  if (!t.ck || t.text.trim()) return;
  delete p.copy[t.ck];
  for (const q of p.texts) if (q.ck === t.ck) q.text = q.orig;
};
app.setCopy = (key, value) => app.edit((p) => {
  const v = value.trim();
  p.copy = { ...p.copy, [key]: v };
  if (!v) delete p.copy[key];
  for (const q of p.texts) if (q.ck === key) q.text = v || q.orig;
});
app.setKey = (value) => {
  const from = app.key(), v = value.trim();
  app.edit((p) => {
    p.key = v; const to = v || S.track.key;
    for (const t of p.texts) if (t.text && from) { t.text = t.text.split(from).join(to); if (t.orig) t.orig = t.orig.split(from).join(to); }
    app.thumbsDirty = true;
  });
};

// ---- media
app.importFiles = async (files) => {
  let added = 0;
  app.lastError = null;
  for (const f of files) {
    const kind = kindOf(f);
    try {
      if (/\.(srt|lrc|vtt)$/i.test(f.name)) { await panels.importLyrics(f); continue; }
      if (kind === 'audio') await app.setBeat(f);
      else if (kind) { status(`Reading ${f.name}…`); const item = await importMedia(f, (x) => status(`Reading ${f.name}… ${Math.round(x * 100)}%`)); S.media.push(item); added++; panels.render(); }
      else status(`${f.name}: not a video, photo or song`);
    } catch (e) { console.warn(e); status(e.message); app.lastError = e.message; }
  }
  if (added) {
    persistFiles();
    // first footage: build the video straight away. A look on the timeline counts as empty.
    const onlyLook = S.p.clips.every((c) => String(c.src).startsWith('look:'));
    if (!S.p.clips.length || !S.edited || onlyLook) app.applyTemplate(S.p.template.startsWith('look-') ? 'cookup' : S.p.template);
    else app.changed();
    status(app.lastError || `${added} file${added > 1 ? 's' : ''} in the project. Pick a template, or edit the timeline.`);
  }
};
app.removeMedia = (id) => {
  const m = app.mediaById(id); if (!m) return;
  S.media = S.media.filter((q) => q !== m); for (const [k, el] of pool) if (k.startsWith(id + '|')) { el.pause?.(); pool.delete(k); }
  images.delete(id); URL.revokeObjectURL(m.url); trash.set(id, m); persistFiles(); app.edit((p) => { p.clips = p.clips.filter((c) => c.src !== id); });
  status(`Removed ${m.name} and its clips. Undo brings them back.`);
};

// ---- the beat
app.setBeat = async (file, restore = false) => {
  status(`Analysing ${file.name || 'the beat'}…`);
  const buffer = await decodeFile(file, clock.ctx), meta = metaFromFilename(file.name || 'beat.wav');
  const track = await analyzeBuffer(buffer, meta, {});
  if (clock.playing) app.toggle();
  S.buffer = buffer; S.beat = file; S.base = S.track = track; beatRev++; app.thumbsDirty = true;
  if (restore) syncProject();
  else {
    const old = S.p.title;
    app.begin();
    Object.assign(S.p, defaultSection(S.track), { title: meta.title, key: meta.key || '', bpm: null, t0: null, hand: false });
    for (const t of S.p.texts) if (t.text === old) t.text = meta.title;
    app.clampToSection(S.p);
    persistFiles();
    if (!S.edited) { pending = null; app.applyTemplate(S.p.template); } else app.commit('new beat');
    app.looks.ready().then(() => app.extras?.applyDefaultPreset()).catch(() => {});
  }
  status(`${meta.title} · ${Math.round(S.track.bpm * 10) / 10} BPM · ${app.key()}`);
};
app.demoBeat = async (restore) => {
  S.buffer = await synthDemo(); S.beat = null; S.base = S.track = await analyzeBuffer(S.buffer, { name: 'demo beat', title: 'Night Shift', bpm: null }, {});
  if (!restore) Object.assign(S.p, defaultSection(S.track), { title: 'Night Shift' });
  syncProject();
};
app.setBpm = (bpm) => {
  if (!(bpm >= 40 && bpm <= 250)) return status('BPM must be between 40 and 250.');
  const from = app.startSec();
  app.edit((p) => {
    p.bpm = Math.abs(bpm - S.base.bpm) < 0.001 ? null : bpm;
    const t0 = p.t0 ?? S.base.t0, next = p.bpm || p.t0 != null ? regrid(S.base, p.bpm || S.base.bpm, t0) : S.base; // same place in the song, new grid
    p.startBar = nearestBar(next, from);
  });
  status(`${Math.round(bpm * 10) / 10} BPM. Cuts stay on the grid.`);
};
/** Move the grid so `t0` (song seconds) is a downbeat. `keep` is where the section should stay. */
app.setT0 = (t0, keep = app.startSec()) => {
  const bpm = S.p.bpm || S.base.bpm, phase = inBar(t0, bpm);
  app.edit((p) => { p.t0 = phase; p.startBar = nearestBar(regrid(S.base, bpm, phase), keep); });
  status(`Bar 1 at ${phase.toFixed(3)} s. Cuts follow the grid.`);
};
app.nudgeT0 = (sec) => app.setT0(S.track.t0 + sec, app.startSec() + sec);
app.setVocal = async (file) => {
  const buffer = await decodeFile(file, clock.ctx);
  S.vocal = { buffer, blob: file, name: file.name, offset: 0, volume: 1 }; vocalRev++; persistFiles(); app.changed(); status(`Vocal track: ${file.name}`);
};
app.removeVocal = () => { S.vocal = null; vocalRev++; persistFiles(); app.changed(); };
app.setVoiceTag = async (file) => {
  S.voiceTag = { buffer: await decodeFile(file, clock.ctx), blob: file, name: file.name }; persistFiles();
  app.edit((p) => { p.ex = { ...(p.ex || {}), voiceTag: true }; }); app.changed(); status(`Voice tag: ${file.name}`);
};

// ---- audio: one mix (beat + vocal + footage sound) that both the preview and the export play
const clipAudio = new Map();
async function footageAudio(m) {
  if (!clipAudio.has(m.id)) clipAudio.set(m.id, m.blob.arrayBuffer().then((a) => clock.ctx.decodeAudioData(a)).catch(() => null));
  return clipAudio.get(m.id);
}
app.footageAudio = footageAudio;
let mixKey = '', mix = null, mixing = null, beatRev = 0, vocalRev = 0;
const audioKey = () => S.track && JSON.stringify([beatRev, vocalRev, S.p.startBar, S.p.bars, S.p.peek, S.track.bpm, S.track.t0, S.vocal?.offset, S.vocal?.volume, S.p.mute, S.p.clips.filter((c) => c.volume > 0).map((c) => [c.src, c.at, c.len, c.in, c.volume, c.speed])]);
async function buildMix(lead = 0) {
  const sr = 48000, dur = app.dur() + lead, start = app.startSec() - lead, mute = S.p.mute || {}, oc = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
  const play = (buffer, when, offset, length, volume = 1, rate = 1, loop = false) => {
    if (when >= dur || length <= 0 || (!loop && offset >= buffer.duration)) return;
    const n = oc.createBufferSource(), g = oc.createGain(); n.buffer = buffer; n.playbackRate.value = rate; g.gain.value = volume; n.connect(g); g.connect(oc.destination);
    if (loop) { n.loop = true; n.loopEnd = buffer.duration; n.start(when, offset % buffer.duration); n.stop(Math.min(dur, when + length / rate)); } // the picture loops too
    else n.start(when, Math.max(0, offset), length);
  };
  if (!mute.beat) {
    // p.peek: those first beats play the audio from beat p.peek.at (the drop) instead of their own
    const pk = S.p.peek, a = pk ? lead : 0, b = pk ? lead + pk.len * spb() : 0;
    if (pk) {
      if (a > 0) play(S.buffer, 0, start, a);
      play(S.buffer, a, app.startSec() + pk.at * spb(), b - a);
      play(S.buffer, b, start + b, dur - b);
    } else play(S.buffer, 0, start, dur);
  }
  if (S.vocal && !mute.vocal) { const from = start - S.vocal.offset; play(S.vocal.buffer, Math.max(0, -from), Math.max(0, from), dur, S.vocal.volume); }
  if (!mute.footage) for (const c of S.p.clips) {
    const m = c.volume > 0 && app.mediaById(c.src); if (!m || m.kind !== 'video') continue;
    const b = await footageAudio(m); if (b) play(b, c.at * spb() + lead, c.in, c.len * spb() * c.speed, c.volume, c.speed, true);
  }
  return oc.startRendering();
}
/** The mix for the project as it is now. Callers that arrive while it is rendering wait for the same one. */
function refreshAudio() {
  const k = audioKey(); if (!k || app.exporting) return mixing;
  if (k === mixKey) return mixing;
  mixKey = k;
  const job = buildMix().then((out) => {
    if (job !== mixing) return mixing;
    mix = out; if (clock.playing) startAudio(clock.time()); else { clock.setBuffer(mix); clock.seek(S.playhead * spb()); }
    return mix;
  });
  mixing = job;
  return job;
}
const startAudio = (sec) => clock.playBuffer(mix, { offset: sec, loop: app.loopOn !== false, map: (x) => x, kind: 'loop' });

// ---- playback
app.seek = (beat) => {
  S.playhead = Math.max(0, Math.min(app.total() - 1e-3, beat)); S.introAt = null;
  if (clock.playing) startAudio(S.playhead * spb()); else clock.seek(S.playhead * spb());
  draw(); timeline.playhead(); panels.tick(); app.grain?.(); app.viewer?.show();
};
app.toggle = async () => {
  if (clock.playing) { clock.pause(); S.playhead = clock.time() / spb(); for (const el of pool.values()) el.pause?.(); draw(); }
  else { S.introAt = null; clock.ctx.resume(); await refreshAudio(); if (mix && !clock.playing) startAudio(S.playhead * spb()); }
};

// ---- video elements: one per (media, lane, odd/even cut) so the next cut is already seeked
const pool = new Map(), images = new Map();
const slotOf = (c) => `${c.src}|${c.lane}|${c.region === 'backdrop' ? 'b' : ''}|${S.p.clips.filter((q) => q.lane === c.lane && q.at < c.at - 1e-6).length % 2}`;
function element(c) {
  const m = app.mediaById(c.src); if (!m) return null;
  if (m.kind === 'image') { let im = images.get(m.id); if (!im) { im = new Image(); im.onload = () => draw(); im.src = m.url; images.set(m.id, im); } return im; }
  const k = slotOf(c); let v = pool.get(k);
  if (!v) { v = videoEl(m.url); v.addEventListener('seeked', () => { if (!clock.playing) draw(); }); v.addEventListener('loadeddata', () => draw()); pool.set(k, v); }
  return v;
}
const sourceTime = (c, b, m) => { const t = c.in + Math.max(0, b - c.at) * spb() * c.speed; return m.dur ? t % Math.max(0.1, m.dur - 0.02) : t; };
function syncVideos(b) {
  const live = new Set();
  for (const c of S.p.clips) {
    const active = b >= c.at - 1e-6 && b < c.at + c.len, soon = !active && c.at > b && c.at - b < 2;
    if (!active && !soon) continue;
    const m = app.mediaById(c.src); if (!m || m.kind !== 'video') continue;
    const v = element(c); if (live.has(v)) continue; live.add(v);
    const want = sourceTime(c, active ? b : c.at, m);
    if (active && clock.playing) { v.playbackRate = c.speed; if (Math.abs(v.currentTime - want) > 0.2) v.currentTime = want; if (v.paused) v.play().catch(() => {}); }
    else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > 0.02 && !v.seeking) v.currentTime = want; }
  }
  for (const v of pool.values()) if (!live.has(v) && !v.paused) v.pause();
}

const looks = createLooks(() => ({ project: S.p, track: S.track, buffer: S.buffer, inT: app.startSec(), outT: app.startSec() + app.dur(), coverFiles: S.coverFiles }), () => { app.thumbsDirty = true; app.sx?.sync(); draw(); panels.render(); timeline.render(); });
app.looks = looks;

// ---- look options (project.lk, see lookopts.js)
app.setTitle = (value) => app.edit((p) => { const old = p.title; p.title = value.trim() || 'Untitled'; for (const t of p.texts) if (t.text === old) t.text = p.title; app.thumbsDirty = true; });
app.setLook = (id) => app.edit((p) => {
  const selected = p.clips.filter((c) => LK.look(c.src) && S.sel.has(c.id));
  for (const c of selected.length ? selected : p.clips.filter((c) => LK.look(c.src))) c.src = 'look:' + id;
  if (p.clips.every((c) => LK.look(c.src)) && p.template.startsWith('look-')) { p.template = 'look-' + id; p.look = id; }
  if (p.lk?.preset && id !== 'player' && PLAYER_PRESETS.includes(p.lk.preset) && p.lk.preset !== 'default') delete p.lk.preset;
});
/** A built-in camera preset rebuilds the generated cues; a preset saved in U2C Studio brings its own settings. */
app.applyPreset = (id, saved) => {
  if (saved) {
    const d = saved.data, own = { stage: d.stage, preset: d.preset, base: { ...d.base }, tags: d.tags || {}, tracks: {}, user: saved.id };
    for (const t of d.tracks || []) if (!t.auto) own.tracks[t.path] = { kind: t.kind, keys: t.keys.map(({ id: _, ...k }) => k) };
    delete own.base.look; delete own.base.stage;
    app.edit((p) => { p.lk = { ...p.lk, ...own }; });
    if (d.look) app.setLook(d.look);
  } else app.edit((p) => { p.lk = { ...p.lk, preset: id }; delete p.lk.user; if (p.lk.tracks) delete p.lk.tracks['camera.shot']; });
};
app.setCover = async (slot, file) => {
  if (!/^image\//.test(file.type)) return status('A cover has to be a picture.');
  const id = M.uid('cv');
  try { await createImageBitmap(file); } catch { return status(`${file.name}: this picture cannot be read.`); }
  S.coverFiles[id] = { blob: file, name: file.name }; persistFiles();
  app.edit((p) => { p.lk = { ...p.lk, covers: { ...p.lk?.covers, [slot]: id } }; });
  status(`Cover ${slot === 0 ? 'of the beat' : slot} replaced.`);
};
app.openStudio = () => sendToStudio(app).catch((e) => { console.warn(e); status('Could not hand over to the studio: ' + e.message); });
const env = (source, p = S.p) => ({ spb: spb(), startSec: M.sectionStart(p, S.track), source, look: (id, sec, W, H) => looks.draw(id, sec, W, H) });

const view = $('#view'), vg = view.getContext('2d'), work = document.createElement('canvas');
function layoutMonitor() {
  const a = M.ASPECTS[S.p.aspect], box = $('#stage').getBoundingClientRect(), s = Math.min((box.width - 16) / a.W, (box.height - 16) / a.H);
  if (s <= 0) return;
  view.style.width = a.W * s + 'px'; view.style.height = a.H * s + 'px';
}
function draw() {
  if (!S.track || app.exporting) return;
  const a = M.ASPECTS[S.p.aspect];
  if (view.width !== Math.round(a.W * app.res)) { view.width = Math.round(a.W * app.res); view.height = Math.round(a.H * app.res); layoutMonitor(); }
  if (work.width !== view.width || work.height !== view.height) { work.width = view.width; work.height = view.height; }
  syncVideos(S.playhead);
  app.videoLayer?.sync(app.startSec() + S.playhead * spb());
  // hit boxes follow the playhead even while the picture waits, so a click never lands on a clip that is gone
  // the title being typed on the picture is hidden underneath its edit box
  const shown = app.editing ? { ...S.p, texts: S.p.texts.filter((t) => t.id !== app.editing) } : S.p;
  const intro = S.introAt != null && S.p.lk?.preroll && S.p.clips.find((c) => LK.look(c.src));
  S.hits = drawFrame(work.getContext('2d'), shown, S.playhead, env(element), view.width, view.height);
  if (intro) { const cv = looks.draw(LK.look(intro.src), S.introAt - PRE_S, view.width, view.height); if (cv) work.getContext('2d').drawImage(cv, 0, 0, view.width, view.height); S.hits = []; }
  // a video that is still seeking has no frame yet: keep the last picture instead of flashing black
  if (!clock.playing && S.p.clips.some((c) => S.playhead >= c.at && S.playhead < c.at + c.len && app.mediaById(c.src)?.kind === 'video' && (element(c).seeking || element(c).readyState < 2))) return;
  vg.drawImage(work, 0, 0);
  app.overlay?.(vg, env(element));
  const hit = S.sel.size === 1 && S.hits.find((h) => S.sel.has(h.id));
  if (hit && !clock.playing) {
    vg.strokeStyle = '#ffffff'; vg.lineWidth = 2; vg.strokeRect(...hit.box);
    for (const [x, y] of app.handles(hit)) { vg.fillStyle = '#090907'; vg.fillRect(x - 6, y - 6, 12, 12); vg.strokeRect(x - 6, y - 6, 12, 12); }
  }
}
/** Corner handles of a selected title or clip, in preview pixels, kept inside the picture. Looks have none. */
app.handles = (hit) => {
  if (hit.kind === 'caption' || String(S.p.clips.find((c) => c.id === hit.id)?.src).startsWith('look:')) return [];
  const [x, y, w, h] = hit.box, cx = (v) => Math.max(7, Math.min(view.width - 7, v)), cy = (v) => Math.max(7, Math.min(view.height - 7, v));
  return [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) => [cx(px), cy(py)]);
};
app.draw = draw;
function frameLoop() {
  requestAnimationFrame(frameLoop);
  if (clock.playing && app.loopOn === false && mix && clock.time() >= mix.duration - 0.02) app.toggle();
  if (clock.playing && S.track) { S.playhead = Math.min(app.total() - 1e-3, clock.time() / spb()); draw(); timeline.playhead(); panels.tick(); }
}
clock.onChange((playing) => { $('#play').innerHTML = icon(playing ? 'pause' : 'play'); });

// ---- one still frame of a project (template cards, Review)
async function still(p, b, w, h, own) {
  const sources = new Map();
  for (const c of M.activeAt(p.clips, b)) {
    const m = app.mediaById(c.src); if (!m) continue;
    if (m.kind === 'image') { const im = element(c); await im.decode().catch(() => {}); sources.set(c.id, im); continue; }
    let v = own.get(m.id + c.lane); if (!v) { v = videoEl(m.url); own.set(m.id + c.lane, v); await new Promise((r) => { v.onloadeddata = r; v.onerror = r; }); }
    await seek(v, sourceTime(c, b, m)); sources.set(c.id, v);
  }
  if (p.look) await looks.ready().catch(() => {});
  const full = document.createElement('canvas'); full.width = w; full.height = h;
  const now = S.p; S.p = p; // a look reads the section from the project; drawing is synchronous
  try { drawFrame(full.getContext('2d'), p, b, env((c) => sources.get(c.id)), w, h); } finally { S.p = now; }
  return full;
}

app.still = still;

/** The studio's Review, short: the key moments as they will export, and the checks that matter before you post. */
app.review = async () => {
  const dlg = $('#dlg'); if (clock.playing) app.toggle();
  dlg.classList.add('wide');
  dlg.innerHTML = '<h2>Review</h2><div class="rev" id="revFrames"><p class="hint">Drawing the key moments…</p></div><ul id="revChecks"></ul><div class="row" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" id="revWords">Edit words</button><button class="btn" id="revClose">Close</button><button class="btn primary" id="revExport">Export</button></div>';
  dlg.querySelector('#revClose').onclick = () => dlg.close(); dlg.querySelector('#revWords').onclick = () => { dlg.close(); S.sel.clear(); panels.showTab('right', 'props'); app.changed(); $('#props [data-ptab="text"]')?.click(); }; dlg.querySelector('#revExport').onclick = () => { dlg.close(); app.exportTemplates([null]); };
  dlg.onclose = () => { dlg.classList.remove('wide'); dlg.onclose = null; };
  dlg.showModal();
  const p = S.p, a = M.ASPECTS[p.aspect], w = p.aspect === '169' ? 240 : 135, h = Math.round(w * a.H / a.W), total = app.total(), drop = dropBeat(S.track, p.startBar, p.bars);
  const cut = [...new Set(p.clips.map((c) => c.at).filter((x) => x > 0))].slice(0, 4).map((x, i) => [`Cut ${i + 1}`, x]);
  const lookId = panels.lookId(), cam = lookId ? LK.cueKeys(looks.sheet(lookId) || { tracks: [] }, 'camera.shot').filter((k) => k.b > 0 && k.b < total).slice(0, 4).map((k) => [k.v === 'wide' ? 'Wide' : 'Camera move', k.b + 0.6]) : [];
  const moments = [['First frame', 0], ['Drop', drop + 0.6], ...cut, ...cam, ['Last frame', total - 1 / 30 / spb()]].filter(([, b]) => b >= 0 && b < total).sort((x, y) => x[1] - y[1]);
  const own = new Map(), box = dlg.querySelector('#revFrames'); box.innerHTML = '';
  for (const [name, b] of moments) {
    const cv = await still(p, b, w, h, own); if (!dlg.open) break;
    const el = document.createElement('button'); el.className = 'rev-fr'; el.append(cv); el.insertAdjacentHTML('beforeend', `<span>${name} · ${(b * spb()).toFixed(1)} s</span>`);
    el.onclick = () => { dlg.close(); app.seek(b); }; box.append(el);
  }
  for (const v of own.values()) { v.removeAttribute('src'); v.load(); }
  const ex = p.ex || {}, { stats } = await prepareAudio(await buildMix(), { inT: 0, outT: app.dur() }, { loudness: ex.loudness ?? -14 });
  const checks = [[`Length ${(app.dur() + (p.lk?.preroll && lookId ? PRE_S : 0)).toFixed(1)} s · ${a.label} · ${ex.fps || FPS} fps${ex.draft ? ' · draft' : ''}`],
    [`Beat ${stats.outLufs.toFixed(1)} LUFS, peak ${stats.peakDb.toFixed(1)} dBTP`, stats.peakDb > -0.9 ? 'warn' : ''],
    [ex.mblur !== false && lookId ? 'Motion blur on' : 'Motion blur off'],
    ...(lookId ? [[p.lk?.covers?.[0] ? 'Beat cover is yours' : 'Beat cover is the built-in one: add yours under Look, Covers', p.lk?.covers?.[0] ? '' : 'warn']] : []),
    ...(p.texts.some((t) => String(t.text || '').length > 34) ? [['A long title may shrink to fit', 'warn']] : [])];
  if (dlg.open) dlg.querySelector('#revChecks').innerHTML = checks.map(([t, l]) => `<li class="${l || ''}">${t}</li>`).join('');
};

// ---- thumbnails of every template, built from this footage
let thumbBusy = false;
app.drawThumbs = async (canvases) => {
  if (thumbBusy || !S.track || clock.playing) { app.thumbsDirty = true; return; } thumbBusy = true; app.thumbsDirty = false;
  const own = new Map();
  for (const [id, cv] of canvases) {
    if (clock.playing || app.exporting) { app.thumbsDirty = true; break; }
    const p = app.templated(id), b = posterBeat(p, dropBeat(S.track, p.startBar, p.bars));
    const g = cv.getContext('2d');
    if (!p.clips.length) { g.fillStyle = '#111'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#777'; g.font = '16px sans-serif'; g.textAlign = 'center'; g.fillText('needs footage', cv.width / 2, cv.height / 2); continue; }
    g.drawImage(await still({ ...p, captions: [] }, b, 270, 480, own), 0, 0, cv.width, cv.height);
  }
  for (const v of own.values()) { v.removeAttribute('src'); v.load(); }
  thumbBusy = false;
  if (app.thumbsDirty && !clock.playing && !app.exporting) setTimeout(() => panels.render(), 50);
};

// ---- export
app.render = async (project, { onProgress = () => {}, isCancelled = () => false, width } = {}) => {
  const libs = await (app.libs || (app.libs = loadLibs()));
  const a = M.ASPECTS[project.aspect], draft = !!project.ex?.draft && !width, scale = width ? width / a.W : draft ? 2 / 3 : 1, W = Math.round(a.W * scale / 2) * 2, H = Math.round(a.H * scale / 2) * 2;
  if (!libs.mediabunny) { app.libs = null; throw new Error('The video encoder library did not load. Check your connection and try again.'); }
  const ex = project.ex || {}, fps = ex.fps || FPS, mbps = draft ? Math.max(4, (ex.mbps || 12) / 2) : ex.mbps || 12, loudness = ex.loudness ?? -14;
  const codecs = await canOffline(libs.mediabunny, W, H, mbps, fps);
  if (!codecs) throw new Error('This browser cannot encode video. Use a current Chrome or Edge.');
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const keep = S.p; S.p = project; app.exporting = true;
  try {
    if (project.clips.some((c) => String(c.src).startsWith('look:'))) await looks.ready();
    // loop-safe needs the beat just before the section: render that much extra in front and fade the end into it
    const lead = ex.loopSafe ? Math.min(spb(), app.startSec()) : 0;
    const prepared = await prepareAudio(await buildMix(lead), { inT: lead, outT: lead + app.dur() }, { loudness, loopSafe: lead > 0, xf: lead || undefined, voiceTag: ex.voiceTag && S.voiceTag ? S.voiceTag.buffer : null, voiceEvery: ex.voiceEvery || 25 });
    app.lastLufs = loudness === 'off' ? null : prepared.stats.outLufs;
    // click-to-play intro: PRE_S silent seconds in front, the look browsing before bar 1
    const opener = project.clips.find((c) => LK.look(c.src) && c.at < 1e-6), pre = project.lk?.preroll && opener ? PRE_S : 0;
    let audio = prepared.buffer;
    const player = opener && LK.look(opener.src) === 'player';
    if (pre || (player && (ex.clicks !== false || ex.keys !== false))) {
      looks.draw(LK.look(opener.src), -pre, 108, 192); // the film knows its click and typing moments once it has drawn
      audio = await mixUiSounds(prepared.buffer, { PRE: pre, ex, look: LK.look(opener.src), film: looks.film(), ac: clock.ctx, media: { voice: S.voiceTake, sfx: S.sfx || {} }, tags: (path) => { if (path) return undefined; const t = LK.tagsOf(LK.opts(project)); return { ...t, voice: { ats: VOICE_ATS, ...t.voice } }; } });
      // the sounds sit on the mastered beat: hold the -1 dBTP ceiling
      const over = measure(audio).peakDb + 1;
      if (over > 0) { const k = Math.pow(10, -over / 20); for (let ch = 0; ch < audio.numberOfChannels; ch++) { const d = audio.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] *= k; } }
    }
    app.lastAudio = audio;
    const els = new Map(), sources = new Map();
    const blur = ex.mblur !== false ? { pass: createBlur(), fps, shutter: ex.shutter ?? 0.5 } : null;
    const beforeFrame = async (t) => {
      const b = Math.max(0, t - pre) / spb(); sources.clear();
      await app.videoLayer?.seek(app.startSec() + Math.max(0, t - pre), { inT: app.startSec() });
      for (const c of M.activeAt(project.clips, b)) {
        const m = app.mediaById(c.src); if (!m) continue;
        const k = m.id + c.lane + c.region; let el = els.get(k);
        if (!el) { if (m.kind === 'image') { el = new Image(); el.src = m.url; await el.decode(); } else { el = videoEl(m.url); await new Promise((r, j) => { el.onloadeddata = r; el.onerror = () => j(new Error('cannot read ' + m.name)); }); } els.set(k, el); }
        if (m.kind === 'video') await seek(el, sourceTime(c, b, m) + 0.004); // past the frame edge: files round timestamps to 1 ms, and landing just short repeats a frame
        sources.set(c.id, el);
      }
    };
    const out = await exportOffline({ mb: libs.mediabunny, codecs, W, H, fps, mbps, inT: 0, outT: pre + app.dur(), audio, beforeFrame, onProgress, isCancelled,
      render: (t) => {
        if (t < pre - 1e-6) { const f = looks.draw(LK.look(opener.src), t - pre, W, H, blur); g.drawImage(f, 0, 0, W, H); }
        else drawFrame(g, project, (t - pre) / spb(), { ...env((c) => sources.get(c.id)), look: (id, sec, w, h) => looks.draw(id, sec, w, h, blur) }, W, H);
        return cv;
      } });
    for (const el of els.values()) if (el.tagName === 'VIDEO') { el.removeAttribute('src'); el.load(); }
    return out;
  } finally { S.p = keep; app.exporting = false; draw(); }
};
/** The same edit in the other shape. Window positions are per shape, so those overrides stay behind. */
const otherFormat = (p) => {
  const q = { ...p, aspect: p.aspect === '916' ? '169' : '916' }, geo = /^win\.[^.]+\.(x|y|w|h)$/;
  if (p.lk) q.lk = { ...p.lk, base: Object.fromEntries(Object.entries(p.lk.base || {}).filter(([k]) => !geo.test(k))), tracks: Object.fromEntries(Object.entries(p.lk.tracks || {}).filter(([k]) => !geo.test(k))) };
  return q;
};
app.exportTemplates = async (ids) => {
  const dlg = $('#dlg'); let cancelled = false;
  dlg.innerHTML = '<h2>Exporting</h2><p id="exMsg" role="status">Preparing…</p><progress id="exBar" max="1" value="0"></progress><div class="row" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" id="exCancel">Cancel</button></div>';
  // stays open until the render has stopped, so nothing can be edited while the project is swapped
  dlg.querySelector('#exCancel').onclick = () => { if (dlg.dataset.done) return dlg.close(); cancelled = true; dlg.querySelector('#exMsg').textContent = 'Cancelling…'; };
  delete dlg.dataset.done; dlg.oncancel = (e) => { if (!dlg.dataset.done) { e.preventDefault(); cancelled = true; } };
  dlg.showModal(); if (clock.playing) app.toggle();
  try {
    const jobs = ids.flatMap((id) => { const p = id === null ? S.p : app.templated(id); return S.p.ex?.both ? [p, otherFormat(p)] : [p]; });
    let n = 0;
    for (const project of jobs) {
      const name = TEMPLATES.find((t) => t.id === project.template)?.name || 'edit';
      dlg.querySelector('#exMsg').textContent = `${name} ${M.ASPECTS[project.aspect].label}${jobs.length > 1 ? ` (${++n} of ${jobs.length})` : ''}`;
      const out = await app.render(project, { onProgress: (x) => { dlg.querySelector('#exBar').value = x; }, isCancelled: () => cancelled });
      if (!out || cancelled) break;
      await saveFile(out.blob, `${slug(S.p.title)}-${slug(name)}-${project.aspect}${project.ex?.draft ? '-draft' : ''}.${out.ext}`);
    }
    dlg.dataset.done = '1'; dlg.close(); status(cancelled ? 'Export cancelled.' : app.lastLufs != null && app.lastLufs < -15 && (S.p.ex?.loudness ?? -14) === -14 ? `Exported at ${app.lastLufs.toFixed(1)} LUFS: the beat's peaks stop it reaching -14. Use a mastered file for a louder video.` : 'Exported. Check your downloads.');
  } catch (e) { console.warn(e); app.lastError = e.message; dlg.dataset.done = '1'; dlg.querySelector('#exMsg').textContent = e.message; dlg.querySelector('#exCancel').textContent = 'Close'; }
};

// ---- wiring
/** What came back from U2C Studio: the beat, its grid and section, and the look with every setting. */
async function applyStudio(h) {
  if (h.audio) await app.setBeat(h.audio);
  else if (S.beat) { S.beat = null; await app.demoBeat(false); await db.del('files'); persistFiles(); }
  app.begin();
  S.p.title = h.title; S.p.key = h.key || ''; if (!(S.p.aspect === '45' && h.aspect === '916')) S.p.aspect = h.aspect; if (h.producer) S.p.handle = h.producer;
  S.p.bpm = h.bpm && Math.abs(h.bpm - S.base.bpm) > 0.001 ? h.bpm : null; S.p.t0 = h.t0 != null && Math.abs(inBar(h.t0, h.bpm || S.base.bpm) - inBar(S.base.t0, S.base.bpm)) > 1e-4 ? inBar(h.t0, h.bpm || S.base.bpm) : null;
  const grid = S.p.bpm || S.p.t0 != null ? regrid(S.base, S.p.bpm || S.base.bpm, S.p.t0 ?? S.base.t0) : S.base;
  S.p.bars = Math.max(1, Math.min(grid.bars.length, Math.round((h.outT - h.inT) / grid.barDur)));
  S.p.startBar = nearestBar(grid, h.inT); S.p.hand = true;
  syncProject();
  const covers = {};
  for (const c of h.covers || []) { const id = M.uid('cv'); S.coverFiles[id] = { blob: c.blob, name: c.name }; covers[c.slot] = id; }
  persistFiles();
  const ctx = { bars: S.p.bars, labels: h.labels || [], look: h.look, aspect: S.p.aspect === '169' ? '169' : '916', title: S.p.title, spb: S.track.spb };
  const keep = { stage: h.stage, preset: h.preset, seed: h.seed, preroll: h.preroll };
  S.p.lk = { ...keep, ...LK.fromSheet(h.sheet, keep, ctx), covers };
  const looksOnly = S.p.clips.every((c) => LK.look(c.src));
  if (looksOnly) { S.p.template = 'look-' + h.look; S.p.look = h.look; S.p.clips = [{ ...M.clipDefaults(), src: 'look:' + h.look, at: 0, len: app.total() }]; S.p.texts = S.p.texts.filter((t) => t.own); app.clampToSection(S.p); }
  else for (const c of S.p.clips) if (LK.look(c.src)) c.src = 'look:' + h.look;
  const t0 = app.startSec();
  S.p.markers = (h.sheet.markers || []).map((m) => ({ id: M.uid('m'), s: t0 + bbtToBeats(m.at ?? 0) * app.spb(), label: m.label }));
  S.sel.clear(); app.commit(); app.thumbsDirty = true;
}
const timeline = createTimeline(app), panels = createPanels(app);
app.timeline = timeline; app.panels = panels;
app.sx = createStudioKit(app); app.keys = createKeysView(app, app.sx); app.extras = createExtras(app, app.sx); app.projects = createProjects(app);
app.viewer = createViewer(app); app.palette = createPalette(app);
$('#palBtn').onclick = () => app.palette.open();
loadStudioCss().catch((e) => console.warn('[u2c] studio styles', e));
async function boot() {
  const saved = await db.get('project'), files = await db.get('files'), back = await takeHandoff('studio');
  S.coverFiles = files?.covers || {}; S.voiceTake = files?.voiceTake || null; S.sfx = files?.sfx || {}; S.videoFile = files?.videoFile || null;
  if (saved) { S.p = { ...M.newProject(), ...saved.p }; if (saved.edited) S.edited = true; }
  for (const m of files?.media || []) S.media.push({ ...m, url: URL.createObjectURL(m.blob) });
  status('Analysing the beat…');
  if (files?.beat) await app.setBeat(files.beat, true); else await app.demoBeat(!!saved);
  if (files?.voiceTag) S.voiceTag = { ...files.voiceTag, buffer: await decodeFile(files.voiceTag.blob, clock.ctx).catch(() => null) };
  if (files?.vocal) { const b = await decodeFile(files.vocal.blob, clock.ctx); S.vocal = { ...files.vocal, buffer: b }; }
  if (!saved) app.applyTemplate(S.media.length ? 'cookup' : 'look-player');
  if (back) await applyStudio(back);
  app.changed(); timeline.fit();
  if (S.videoFile) app.looks.ready().then(() => app.extras.loadVideo(S.videoFile)).catch(() => {});
  if (back) status('Back from U2C Studio: beat and look settings carried over.');
  else if (!files?.beat) status('Demo beat loaded. Drop your beat and your footage anywhere.');
  document.documentElement.dataset.ready = '1';
  frameLoop();
}
new ResizeObserver(() => { layoutMonitor(); }).observe($('#stage'));
// the timeline and the picture do not take focus, so commit whatever field is being typed in before they act
addEventListener('pointerdown', (e) => { const a = document.activeElement; if (a && a !== e.target && a.matches('input, textarea, select') && e.target.closest('#lanes, #ruler, #stage')) a.blur(); }, true);
let depth = 0; const dz = $('#dropzone'), hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; dz.hidden = false; } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; dz.hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); depth = 0; dz.hidden = true; if (e.dataTransfer.files.length) app.importFiles([...e.dataTransfer.files]); });
$('#pick').addEventListener('change', (e) => { app.importFiles([...e.target.files]); e.target.value = ''; });
$('#undo').onclick = app.undo; $('#redo').onclick = app.redo;
$('#export').onclick = () => app.exportTemplates([null]);
app.applyStudio = applyStudio;
$('#newSeq').onclick = () => app.projects.newProject();
$('#projBtn').onclick = () => app.projects.dialog();
$('#title').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
$('#title').addEventListener('change', (e) => app.setTitle(e.target.value));
// both ways back to the studio carry the project
for (const a of [$('#studioBtn'), $('.appbar .home')]) a.onclick = (e) => { e.preventDefault(); app.openStudio(); };
boot().catch((e) => { console.error(e); status('Could not start: ' + e.message); });
