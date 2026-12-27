// Named projects for U2C Cut: save, save as, open, duplicate, rename, delete, and .u2cproj files both ways. Records live in
// this browser (IndexedDB 'u2c-cut-projects'). The file is the studio's format (project, sheet, covers, audio) with one extra
// part, `cut`, that holds the timeline and the media, so a Cut file also opens in the studio and a studio file opens here.
import { kv, blobToDataURL, dataURLToBlob } from '../util/idb.js';
import { serializeSheet, beatsToBbt } from '../cues/schema.js';
import { saveFile } from '../export/save.js';
import { slug } from '../util/draw.js';
import * as LK from './lookopts.js';

const db = kv('u2c-cut-projects');
const CUR = 'u2c.cut.current', FORMAT = 'u2cproj';
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : new Date(t).toLocaleDateString(); };

export function createProjects(app) {
  const S = app.S;
  let current = localStorage.getItem(CUR) || null;
  const setCurrent = (id) => { current = id; if (id) localStorage.setItem(CUR, id); else localStorage.removeItem(CUR); };

  function thumb() {
    const view = document.querySelector('#view'), w = 96, hh = Math.round(w * view.height / view.width) || w;
    const c = document.createElement('canvas'); c.width = w; c.height = hh; c.getContext('2d').drawImage(view, 0, 0, w, hh);
    return c.toDataURL('image/jpeg', 0.7);
  }
  /** Everything the open project is made of. Blobs stay blobs here; only a file turns them into text. */
  const snapshot = (name, id = newId(), created = Date.now()) => ({
    id, name: name || S.p.title, created, at: Date.now(), thumb: thumb(), p: JSON.parse(JSON.stringify(S.p)),
    files: { beat: S.beat, beatName: S.beat?.name, vocal: S.vocal && { blob: S.vocal.blob, name: S.vocal.name, offset: S.vocal.offset, volume: S.vocal.volume },
      voiceTag: S.voiceTag && { blob: S.voiceTag.blob, name: S.voiceTag.name }, voiceTake: S.voiceTake, sfx: S.sfx, videoFile: S.videoFile,
      covers: S.coverFiles, media: S.media.map(({ url, ...m }) => m) },
  });
  const list = async () => (await db.all()).sort((a, b) => b.at - a.at);
  async function save(name) {
    const prev = current ? await db.get(current) : null;
    const r = snapshot(name || prev?.name, prev?.id, prev?.created);
    if (!(await db.put(r.id, r))) { app.status('Could not save: this browser is not storing files.'); return null; }
    setCurrent(r.id); app.status(`Saved “${r.name}”.`); return r;
  }
  const saveAs = (name) => { setCurrent(null); return save(name); };
  /** Put a record in place of the open project (the page then reloads from storage, the same way it does after a reload). */
  async function load(r) {
    const f = r.files || {};
    const ok = await app.replaceStored({ p: r.p }, { beat: f.beat || null, vocal: f.vocal || null, voiceTag: f.voiceTag || null, voiceTake: f.voiceTake || null, sfx: f.sfx || {}, videoFile: f.videoFile || null, covers: f.covers || {}, media: f.media || [] });
    if (!ok) { app.status('Could not open: this browser is not storing files.'); return false; }
    setCurrent(r.id); location.reload(); return true;
  }
  const open = async (id) => { const r = await db.get(id); if (r) return load(r); app.status('That project is no longer in this browser.'); return false; };
  async function duplicate(id) { const r = await db.get(id); if (!r) return null; const c = { ...r, id: newId(), name: r.name + ' copy', created: Date.now(), at: Date.now() }; await db.put(c.id, c); return c; }
  async function rename(id, name) { const r = await db.get(id); if (!r || !name) return false; r.name = name; r.at = Date.now(); await db.put(id, r); return true; }
  async function remove(id) { await db.del(id); if (current === id) setCurrent(null); return true; }

  // ---- files
  const data = async (x) => (x?.blob ? { ...x, blob: undefined, data: await blobToDataURL(x.blob), type: x.blob.type } : null);
  const blobOf = async (x) => (x?.data ? { ...x, data: undefined, blob: await dataURLToBlob(x.data) } : null);
  async function fileDoc(withAudio = true) {
    await app.looks.ready();
    const r = snapshot((current && (await db.get(current))?.name) || S.p.title), lk = LK.opts(S.p), look = app.panels.lookId() || 'player';
    const sheet = serializeSheet(app.looks.sheet(look)), t0 = app.startSec(), f = r.files;
    sheet.markers = app.timeline.markers().map((m) => ({ at: beatsToBbt(m.b), label: m.label, kind: 'cue' }));
    const covers = [];
    for (const [s, id] of Object.entries(lk.covers || {})) if (S.coverFiles[id]) covers.push({ slot: +s, name: S.coverFiles[id].name, data: await blobToDataURL(S.coverFiles[id].blob) });
    const audio = !S.beat ? { name: 'demo', demo: true } : withAudio ? { name: S.beat.name || 'beat.wav', type: S.beat.type, data: await blobToDataURL(S.beat) } : { name: S.beat.name || 'beat.wav', included: false };
    const media = [];
    for (const m of f.media) media.push({ ...m, blob: undefined, data: await blobToDataURL(m.blob), type: m.blob.type });
    const sfx = {};
    for (const [k, v] of Object.entries(f.sfx || {})) sfx[k] = await data(v);
    const coverFiles = {};
    for (const [k, v] of Object.entries(f.covers || {})) coverFiles[k] = await data(v);
    return { format: FORMAT, version: 1, app: 'U2C Cut', name: r.name, created: r.created, saved: r.at, thumb: r.thumb,
      project: { title: S.p.title, key: app.key(), producer: S.p.handle, look, stage: lk.stage || 'nigredo', aspect: S.p.aspect === '169' ? '169' : '916', inT: t0, outT: t0 + app.dur(), bpm: app.S.track.bpm, t0: app.S.track.t0 },
      sheet, tags: sheet.tags || {}, covers, audio,
      cut: { p: r.p, files: { vocal: await data(f.vocal), voiceTag: await data(f.voiceTag), voiceTake: await data(f.voiceTake), videoFile: await data(f.videoFile), sfx, covers: coverFiles, media } } };
  }
  async function exportFile(withAudio = true) {
    const doc = await fileDoc(withAudio), blob = new Blob([JSON.stringify(doc)], { type: 'application/json' }), name = slug(doc.name) + '.u2cproj';
    await saveFile(blob, name); return { doc, blob, name };
  }
  async function importFile(file) {
    try {
      const doc = JSON.parse(await file.text());
      if (doc.format !== FORMAT || !doc.sheet || !doc.project) throw new Error('not a U2C project file (.u2cproj)');
      const audio = doc.audio?.data ? new File([await dataURLToBlob(doc.audio.data)], doc.audio.name || 'beat.wav', { type: doc.audio.type }) : null;
      const covers = [];
      for (const c of doc.covers || []) covers.push({ slot: c.slot, name: c.name, blob: await dataURLToBlob(c.data) });
      if (!doc.cut) { // a studio file: the same road as "open in Cut" from the studio
        const pr = doc.project, tr = S.track;
        await app.applyStudio({ audio, title: pr.title || doc.name, key: pr.key, aspect: pr.aspect === '169' ? '169' : '916', producer: pr.producer, bpm: pr.bpm || null, t0: pr.t0 ?? null,
          inT: pr.inT ?? 0, outT: pr.outT ?? (tr.duration), look: pr.look || 'player', stage: pr.stage || 'nigredo', preset: doc.sheet.meta?.preset, seed: doc.sheet.meta?.seed, preroll: false,
          sheet: { ...doc.sheet, tags: doc.sheet.tags || doc.tags || {} }, covers, labels: [] });
        setCurrent(null); app.changed(); app.status(`Opened the studio project “${doc.name}”.${doc.audio && !audio && !doc.audio.demo ? ' It has no audio inside: it uses the beat that is loaded.' : ''}`); return true;
      }
      const c = doc.cut.files || {}, f = { beat: audio, vocal: await blobOf(c.vocal), voiceTag: await blobOf(c.voiceTag), voiceTake: await blobOf(c.voiceTake), videoFile: await blobOf(c.videoFile), sfx: {}, covers: {}, media: [] };
      for (const [k, v] of Object.entries(c.sfx || {})) f.sfx[k] = await blobOf(v);
      for (const [k, v] of Object.entries(c.covers || {})) f.covers[k] = await blobOf(v);
      for (const m of c.media || []) f.media.push({ ...m, data: undefined, blob: new File([await dataURLToBlob(m.data)], m.name || 'media', { type: m.type }) });
      const r = { id: newId(), name: doc.name || 'Imported project', created: doc.created || Date.now(), at: Date.now(), thumb: doc.thumb, p: doc.cut.p, files: f };
      if (!(await db.put(r.id, r))) throw new Error('this browser is not storing files');
      return load(r);
    } catch (e) { console.warn(e); app.status('Could not open the file: ' + e.message); app.lastError = e.message; return false; }
  }

  async function startNew() { await app.clearStored(); setCurrent(null); location.reload(); }
  /** New never throws work away by itself: it asks, and saving first is the default. */
  function newProject() {
    const dlg = document.querySelector('#dlg');
    dlg.innerHTML = '<h2>New project</h2><p class="hint">Save this one first? A saved project stays in Projects.</p><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" id="pjCancel">Cancel</button><button class="btn" id="pjDiscard">Do not save</button><button class="btn primary" id="pjKeep">Save and start new</button></div>';
    dlg.querySelector('#pjCancel').onclick = () => dlg.close();
    dlg.querySelector('#pjDiscard').onclick = startNew;
    dlg.querySelector('#pjKeep').onclick = async () => { if (await save()) startNew(); else dlg.close(); };
    dlg.showModal();
  }

  async function dialog() {
    const dlg = document.querySelector('#dlg'), rows = await list();
    dlg.classList.add('wide');
    dlg.innerHTML = `<h2>Projects</h2><div class="row"><button class="btn primary" id="pjSave">Save</button><button class="btn" id="pjSaveAs">Save as copy</button><button class="btn" id="pjNew">New</button><span class="spacer"></span><label class="btn">Open file<input type="file" id="pjImport" accept=".u2cproj,application/json" hidden></label><button class="btn" id="pjExport">Export file</button></div>
      <label><input type="checkbox" id="pjAudio" checked>Put the beat inside the exported file</label><ul class="pj-list"></ul><div class="row" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" id="pjClose">Close</button></div>`;
    const ul = dlg.querySelector('.pj-list');
    if (!rows.length) ul.append(h('<li class="hint">No saved projects yet. Your current work is kept automatically; Save gives it a name.</li>'));
    for (const r of rows) {
      const li = h(`<li class="pj${r.id === current ? ' cur' : ''}"><img src="${r.thumb}" alt=""><input class="field" aria-label="Project name" value="${esc(r.name)}"><span class="mut">${ago(r.at)}</span><button class="btn small" data-a="open">Open</button><button class="btn small" data-a="dup">Duplicate</button><button class="btn small" data-a="del">Delete</button></li>`);
      li.querySelector('input').onchange = (e) => rename(r.id, e.target.value.trim());
      li.querySelector('[data-a=open]').onclick = () => open(r.id);
      li.querySelector('[data-a=dup]').onclick = async () => { await duplicate(r.id); dialog(); };
      const del = li.querySelector('[data-a=del]');
      del.onclick = async () => { if (del.textContent !== 'Sure?') { del.textContent = 'Sure?'; return; } await remove(r.id); dialog(); };
      ul.append(li);
    }
    dlg.querySelector('#pjSave').onclick = async () => { await save(); dialog(); };
    dlg.querySelector('#pjSaveAs').onclick = async () => { await saveAs(`${S.p.title} copy`); dialog(); };
    dlg.querySelector('#pjNew').onclick = () => { dlg.close(); newProject(); };
    dlg.querySelector('#pjImport').onchange = (e) => { const f = e.target.files[0]; if (f) { dlg.close(); importFile(f); } };
    dlg.querySelector('#pjExport').onclick = () => exportFile(dlg.querySelector('#pjAudio').checked);
    dlg.querySelector('#pjClose').onclick = () => dlg.close();
    dlg.onclose = () => { dlg.classList.remove('wide'); dlg.onclose = null; };
    if (!dlg.open) dlg.showModal();
  }
  addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopImmediatePropagation(); if (S.track) save(); } }, true);
  return { list, save, saveAs, open, duplicate, rename, remove, exportFile, importFile, fileDoc, newProject, dialog, get current() { return current; } };
}
