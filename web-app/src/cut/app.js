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
import { importMedia, kindOf, seek, videoEl } from './media.js';
import { drawFrame } from './render.js';
import { createLooks } from './looks.js';
import { createTimeline } from './timeline.js';
import { createPanels } from './panels.js';

const $ = (s) => document.querySelector(s);
const FPS = 30, db = kv('u2c-cut');
const clock = createClock();
const S = { p: M.newProject(), track: null, buffer: null, beat: null, vocal: null, media: [], sel: new Set(), tool: 'v', zoom: 28, snapOn: true, playhead: 0, edited: false, hits: [] };
const app = { S, M, clock, TEMPLATES };
window.u2cCut = app;
const status = (t) => { $('#status').textContent = t; };
app.status = status;
const spb = () => M.beatSec(S.track);
app.spb = spb;
app.startSec = () => M.sectionStart(S.p, S.track);
app.dur = () => M.sectionDur(S.p, S.track);
app.total = () => M.totalBeats(S.p);
app.mediaById = (id) => S.media.find((m) => m.id === id);

// ---- history: the project object is the only undoable thing
let past = [], future = [], pending = null;
app.begin = () => { if (pending == null) pending = JSON.stringify(S.p); };
app.commit = () => { if (pending != null && pending !== JSON.stringify(S.p)) { past.push(pending); if (past.length > 200) past.shift(); future = []; S.edited = true; } pending = null; app.changed(); };
app.edit = (fn) => { app.begin(); fn(S.p); app.commit(); };
app.undo = () => { if (!past.length) return; future.push(JSON.stringify(S.p)); S.p = JSON.parse(past.pop()); S.sel.clear(); app.changed(); };
app.redo = () => { if (!future.length) return; past.push(JSON.stringify(S.p)); S.p = JSON.parse(future.pop()); S.sel.clear(); app.changed(); };

let saveT = 0;
const persist = () => { clearTimeout(saveT); saveT = setTimeout(() => { db.put('project', { p: S.p, edited: S.edited }); }, 400); };
const persistFiles = () => db.put('files', { media: S.media.map(({ url, ...m }) => m), beat: S.beat, vocal: S.vocal && { blob: S.vocal.blob, name: S.vocal.name, offset: S.vocal.offset, volume: S.vocal.volume } });
app.persistFiles = persistFiles;
app.changed = () => { persist(); timeline.render(); panels.render(); draw(); refreshAudio(); $('#title').value === S.p.title || document.activeElement === $('#title') || ($('#title').value = S.p.title); };

// ---- templates
app.ctxFor = (p) => ({ total: M.totalBeats(p), drop: dropBeat(S.track, p.startBar, p.bars), spb: spb(), bpm: S.track.bpm, key: p.key || S.track.key, title: p.title, sources: S.media });
app.templated = (id, p = S.p, seed = p.seed) => {
  const out = buildTemplate(id, app.ctxFor(p), seed), tpl = TEMPLATES.find((t) => t.id === id);
  return { ...p, template: id, seed, clips: out.clips, texts: out.texts, capStyle: { ...p.capStyle, preset: 'highlight', y: 0.68, size: 64, words: 4, ...(out.capStyle || {}), on: p.capStyle.on, upper: p.capStyle.upper, offset: p.capStyle.offset }, look: tpl.look || null };
};
app.applyTemplate = (id, seed = S.p.seed) => {
  if (!S.track) return;
  const t = TEMPLATES.find((q) => q.id === id);
  if (!t.look && !S.media.length) status('Drop footage or photos to use this template. The U2C looks work without any.');
  app.begin(); S.p = app.templated(id, S.p, seed); S.sel.clear(); app.commit(); S.edited = false; persist();
};

// ---- media
app.importFiles = async (files) => {
  let added = 0;
  for (const f of files) {
    const kind = kindOf(f);
    try {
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
    status(`${added} file${added > 1 ? 's' : ''} in the project. Pick a template, or edit the timeline.`);
  }
};
app.removeMedia = (id) => {
  const m = app.mediaById(id); if (!m) return;
  S.media = S.media.filter((q) => q !== m); for (const [k, el] of pool) if (k.startsWith(id + '|')) { el.pause?.(); pool.delete(k); }
  URL.revokeObjectURL(m.url); persistFiles(); app.edit((p) => { p.clips = p.clips.filter((c) => c.src !== id); });
};

// ---- the beat
app.setBeat = async (file, restore = false) => {
  status(`Analysing ${file.name || 'the beat'}…`);
  const buffer = await decodeFile(file, clock.ctx), meta = metaFromFilename(file.name || 'beat.wav');
  clock.pause(); S.buffer = buffer; S.beat = file;
  S.track = await analyzeBuffer(buffer, meta, {});
  if (!restore) {
    Object.assign(S.p, defaultSection(S.track), { title: meta.title, key: '' });
    persistFiles();
    if (!S.edited) app.applyTemplate(S.p.template); else app.changed();
  }
  looks.stale = true; app.thumbsDirty = true;
  status(`${meta.title} · ${Math.round(S.track.bpm * 10) / 10} BPM · ${S.track.key}`);
};
app.demoBeat = async () => {
  S.buffer = await synthDemo(); S.beat = null; S.track = await analyzeBuffer(S.buffer, { name: 'demo beat', title: 'Night Shift', bpm: null }, {});
  Object.assign(S.p, defaultSection(S.track), { title: 'Night Shift' });
};
app.setBpm = (bpm) => { if (bpm >= 40 && bpm <= 250) { S.track = regrid(S.track, bpm, S.track.t0); app.thumbsDirty = true; app.changed(); status(`${Math.round(bpm * 10) / 10} BPM. Cuts stay on the grid.`); } };
app.setVocal = async (file) => {
  const buffer = await decodeFile(file, clock.ctx);
  S.vocal = { buffer, blob: file, name: file.name, offset: 0, volume: 1 }; persistFiles(); app.changed(); status(`Vocal track: ${file.name}`);
};

// ---- audio: one mix (beat + vocal + footage sound) that both the preview and the export play
const clipAudio = new Map();
async function footageAudio(m) {
  if (!clipAudio.has(m.id)) clipAudio.set(m.id, m.blob.arrayBuffer().then((a) => clock.ctx.decodeAudioData(a)).catch(() => null));
  return clipAudio.get(m.id);
}
app.footageAudio = footageAudio;
let mixKey = '', mix = null, mixJob = 0;
const audioKey = () => S.track && [S.beat?.name, S.p.startBar, S.p.bars, S.track.bpm, S.vocal?.name, S.vocal?.offset, S.vocal?.volume, ...S.p.clips.filter((c) => c.volume > 0).map((c) => [c.src, c.at, c.len, c.in, c.volume, c.speed].join())].join('|');
async function buildMix() {
  const sr = 48000, dur = app.dur(), start = app.startSec(), oc = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
  const play = (buffer, when, offset, length, volume = 1, rate = 1) => {
    if (when >= dur || length <= 0 || offset >= buffer.duration) return;
    const n = oc.createBufferSource(), g = oc.createGain(); n.buffer = buffer; n.playbackRate.value = rate; g.gain.value = volume; n.connect(g); g.connect(oc.destination); n.start(when, Math.max(0, offset), length);
  };
  play(S.buffer, 0, start, dur);
  if (S.vocal) { const from = start - S.vocal.offset; play(S.vocal.buffer, Math.max(0, -from), Math.max(0, from), dur, S.vocal.volume); }
  for (const c of S.p.clips) {
    const m = c.volume > 0 && app.mediaById(c.src); if (!m || m.kind !== 'video') continue;
    const b = await footageAudio(m); if (b) play(b, c.at * spb(), c.in, c.len * spb() * c.speed, c.volume, c.speed);
  }
  return oc.startRendering();
}
async function refreshAudio() {
  const k = audioKey(); if (!k || k === mixKey) return mix;
  mixKey = k; const job = ++mixJob, out = await buildMix();
  if (job !== mixJob) return mix;
  mix = out; if (clock.playing) startAudio(clock.time()); else clock.setBuffer(mix), clock.seek(S.playhead * spb());
  return mix;
}
const startAudio = (sec) => clock.playBuffer(mix, { offset: sec, loop: true, map: (x) => x, kind: 'loop' });

// ---- playback
app.seek = (beat) => {
  S.playhead = Math.max(0, Math.min(app.total() - 1e-3, beat));
  if (clock.playing) startAudio(S.playhead * spb()); else clock.seek(S.playhead * spb());
  draw(); timeline.playhead();
};
app.toggle = async () => {
  if (clock.playing) { clock.pause(); S.playhead = clock.time() / spb(); for (const el of pool.values()) el.pause?.(); draw(); }
  else { await refreshAudio(); if (mix) startAudio(S.playhead * spb()); }
  $('#play').textContent = clock.playing ? '❚❚' : '▶';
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

const looks = createLooks(() => ({ project: S.p, track: S.track, buffer: S.buffer, inT: app.startSec(), outT: app.startSec() + app.dur() }), () => { app.thumbsDirty = true; draw(); panels.render(); });
const env = (source) => ({ spb: spb(), startSec: app.startSec(), source, look: (id, sec, W, H) => looks.draw(id, sec, W, H) });

const view = $('#view'), vg = view.getContext('2d'), work = document.createElement('canvas');
function layoutMonitor() {
  const a = M.ASPECTS[S.p.aspect], box = $('#stage').getBoundingClientRect(), s = Math.min((box.width - 16) / a.W, (box.height - 16) / a.H);
  if (s <= 0) return;
  view.style.width = a.W * s + 'px'; view.style.height = a.H * s + 'px';
}
function draw() {
  if (!S.track || app.exporting) return;
  const a = M.ASPECTS[S.p.aspect];
  if (view.width !== a.W / 2) { view.width = a.W / 2; view.height = a.H / 2; layoutMonitor(); }
  if (work.width !== view.width || work.height !== view.height) { work.width = view.width; work.height = view.height; }
  syncVideos(S.playhead);
  // a video that is still seeking has no frame yet: keep the last picture instead of flashing black
  if (!clock.playing && S.p.clips.some((c) => S.playhead >= c.at && S.playhead < c.at + c.len && app.mediaById(c.src)?.kind === 'video' && (element(c).seeking || element(c).readyState < 2))) return;
  S.hits = drawFrame(work.getContext('2d'), S.p, S.playhead, env(element), view.width, view.height);
  vg.drawImage(work, 0, 0);
  const hit = S.sel.size === 1 && S.hits.find((h) => S.sel.has(h.id));
  if (hit && !clock.playing) { vg.strokeStyle = '#4b9cf5'; vg.lineWidth = 2; vg.strokeRect(...hit.box); }
}
app.draw = draw;
function frameLoop() {
  if (clock.playing && S.track) { S.playhead = Math.min(app.total() - 1e-3, clock.time() / spb()); draw(); timeline.playhead(); panels.tick(); }
  requestAnimationFrame(frameLoop);
}

// ---- thumbnails of every template, built from this footage
let thumbBusy = false;
app.drawThumbs = async (canvases) => {
  if (thumbBusy || !S.track || clock.playing) return; thumbBusy = true; app.thumbsDirty = false;
  const own = new Map();
  for (const [id, cv] of canvases) {
    if (clock.playing || app.exporting) { app.thumbsDirty = true; break; }
    const p = app.templated(id), b = Math.min(M.totalBeats(p) - 0.5, dropBeat(S.track, p.startBar, p.bars) + 0.6), sources = new Map();
    let missing = !p.clips.length;
    for (const c of M.activeAt(p.clips, b)) {
      const m = app.mediaById(c.src); if (!m) continue;
      if (m.kind === 'image') { const im = element(c); await im.decode().catch(() => {}); sources.set(c.id, im); continue; }
      let v = own.get(m.id + c.lane); if (!v) { v = videoEl(m.url); own.set(m.id + c.lane, v); await new Promise((r) => { v.onloadeddata = r; v.onerror = r; }); }
      await seek(v, sourceTime(c, b, m)); sources.set(c.id, v);
    }
    const g = cv.getContext('2d');
    if (missing) { g.fillStyle = '#111'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#777'; g.font = '16px sans-serif'; g.textAlign = 'center'; g.fillText('needs footage', cv.width / 2, cv.height / 2); continue; }
    if (p.look) await looks.ready().catch(() => {});
    const full = document.createElement('canvas'); full.width = 270; full.height = 480;
    drawFrame(full.getContext('2d'), { ...p, captions: [] }, b, env((c) => sources.get(c.id)), 270, 480);
    g.drawImage(full, 0, 0, cv.width, cv.height);
  }
  for (const v of own.values()) { v.removeAttribute('src'); v.load(); }
  thumbBusy = false;
};

// ---- export
app.render = async (project, { onProgress = () => {}, isCancelled = () => false, width } = {}) => {
  const libs = await (app.libs || (app.libs = loadLibs()));
  const a = M.ASPECTS[project.aspect], scale = width ? width / a.W : 1, W = Math.round(a.W * scale / 2) * 2, H = Math.round(a.H * scale / 2) * 2;
  const codecs = await canOffline(libs.mediabunny, W, H, 12, FPS);
  if (!libs.mediabunny) throw new Error('The video encoder library did not load. Check your connection and reload.');
  if (!codecs) throw new Error('This browser cannot encode video. Use a current Chrome or Edge.');
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const keep = S.p; S.p = project; app.exporting = true;
  try {
    if (project.clips.some((c) => String(c.src).startsWith('look:'))) await looks.ready();
    const audio = (await prepareAudio(await buildMix(), { inT: 0, outT: app.dur() }, { loudness: -14, loopSafe: false })).buffer;
    const els = new Map(), sources = new Map();
    const beforeFrame = async (t) => {
      const b = t / spb(); sources.clear();
      for (const c of M.activeAt(project.clips, b)) {
        const m = app.mediaById(c.src); if (!m) continue;
        const k = m.id + c.lane + c.region; let el = els.get(k);
        if (!el) { if (m.kind === 'image') { el = new Image(); el.src = m.url; await el.decode(); } else { el = videoEl(m.url); await new Promise((r, j) => { el.onloadeddata = r; el.onerror = () => j(new Error('cannot read ' + m.name)); }); } els.set(k, el); }
        if (m.kind === 'video') await seek(el, sourceTime(c, b, m));
        sources.set(c.id, el);
      }
    };
    const out = await exportOffline({ mb: libs.mediabunny, codecs, W, H, fps: FPS, mbps: 12, inT: 0, outT: app.dur(), audio, beforeFrame, onProgress, isCancelled,
      render: (t) => { drawFrame(g, project, t / spb(), env((c) => sources.get(c.id)), W, H); return cv; } });
    for (const el of els.values()) if (el.tagName === 'VIDEO') { el.removeAttribute('src'); el.load(); }
    return out;
  } finally { S.p = keep; app.exporting = false; draw(); }
};
app.exportTemplates = async (ids) => {
  const dlg = $('#dlg'); let cancelled = false;
  dlg.innerHTML = '<h2>Exporting</h2><p id="exMsg" role="status">Preparing…</p><progress id="exBar" max="1" value="0"></progress><div class="row" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" id="exCancel">Cancel</button></div>';
  dlg.querySelector('#exCancel').onclick = () => { cancelled = true; dlg.close(); };
  dlg.showModal(); if (clock.playing) app.toggle();
  try {
    let n = 0;
    for (const id of ids) {
      const project = id === null ? S.p : app.templated(id), name = TEMPLATES.find((t) => t.id === project.template)?.name || 'edit';
      dlg.querySelector('#exMsg').textContent = `${name}${ids.length > 1 ? ` (${++n} of ${ids.length})` : ''}`;
      const out = await app.render(project, { onProgress: (x) => { dlg.querySelector('#exBar').value = x; }, isCancelled: () => cancelled });
      if (!out) break;
      await saveFile(out.blob, `${slug(S.p.title)}-${slug(name)}-${S.p.aspect}.${out.ext}`);
    }
    if (!cancelled) { dlg.close(); status('Exported. Check your downloads.'); }
  } catch (e) { console.warn(e); dlg.querySelector('#exMsg').textContent = e.message; dlg.querySelector('#exCancel').textContent = 'Close'; }
};

// ---- wiring
const timeline = createTimeline(app), panels = createPanels(app);
app.timeline = timeline; app.panels = panels;
async function boot() {
  const saved = await db.get('project'), files = await db.get('files');
  if (saved) { S.p = { ...M.newProject(), ...saved.p }; S.edited = saved.edited; }
  for (const m of files?.media || []) S.media.push({ ...m, url: URL.createObjectURL(m.blob) });
  status('Analysing the beat…');
  if (files?.beat) await app.setBeat(files.beat, true); else await app.demoBeat();
  if (files?.vocal) { const b = await decodeFile(files.vocal.blob, clock.ctx); S.vocal = { ...files.vocal, buffer: b }; }
  if (!saved) app.applyTemplate(S.media.length ? 'cookup' : 'look-player');
  app.changed(); timeline.fit();
  if (!files?.beat) status('Demo beat loaded. Drop your beat and your footage anywhere.');
  document.documentElement.dataset.ready = '1';
  frameLoop();
}
new ResizeObserver(() => { layoutMonitor(); }).observe($('#stage'));
let depth = 0; const dz = $('#dropzone'), hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; dz.hidden = false; } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; dz.hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); depth = 0; dz.hidden = true; if (e.dataTransfer.files.length) app.importFiles([...e.dataTransfer.files]); });
$('#pick').addEventListener('change', (e) => { app.importFiles([...e.target.files]); e.target.value = ''; });
$('#undo').onclick = app.undo; $('#redo').onclick = app.redo;
$('#export').onclick = () => app.exportTemplates([null]);
$('#newSeq').onclick = async () => { if (!confirm('Clear the project and the timeline? This cannot be undone.')) return; await db.del('project'); await db.del('files'); location.reload(); };
$('#title').addEventListener('change', (e) => app.edit((p) => { const old = p.title; p.title = e.target.value.trim() || 'Untitled'; for (const t of p.texts) if (t.text === old) t.text = p.title; app.thumbsDirty = true; }));
boot().catch((e) => { console.error(e); status('Could not start: ' + e.message); });
