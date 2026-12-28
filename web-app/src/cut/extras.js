// What the studio has beside the timeline, inside Cut's Properties: its presets, shot order, cover treatments, voice lab and
// video layer (the studio's own modules on the studio kit), plus metadata, post text, batch export, files and history.
import { createPresets } from '../ui/presets.js';
import { createShotList } from '../ui/shotlist.js';
import { createCoverPresets } from '../ui/addlayer.js';
import { createVoiceLab } from '../ui/voicelab.js';
import { createVideoLayer } from '../ui/video.js';
import { createMpc, padForKey } from '../ui/mpc.js';
import { QUEUE_PRESETS } from '../ui/queue.js';
import { buildCaptions, DEFAULT_FORMAT } from '../export/captions.js';
import { saveFile } from '../export/save.js';
import { slug } from '../util/draw.js';
import { TEMPLATES } from './templates.js';
import * as LK from './lookopts.js';
import { CREDITS } from '../lib/cdn.js';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const SFX = [['stove', 'Stove'], ['labamb', 'Room tone'], ['clink', 'Glass']];
export const NAME_TEMPLATE = '{title}_{preset}_{aspect}_{len}s';
const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** File name from the studio's tokens; anything unsafe becomes "-". */
export function fileName(template, v) {
  return String(template || NAME_TEMPLATE).replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m)).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'video';
}
/** YouTube chapters from markers (seconds from the start of the video). The first chapter has to be 0:00. */
export function chapters(markers) {
  const list = [...markers].sort((a, b) => a.s - b.s).map((m) => ({ s: Math.max(0, m.s), label: m.label || 'Part' }));
  if (!list.length || list[0].s >= 1) list.unshift({ s: 0, label: 'Intro' });
  return list.map((m, i) => `${clockText(i ? m.s : 0)} ${m.label}`).join('\n');
}

export function createExtras(app, sx) {
  const S = app.S, made = new Map();
  const stash = document.body.appendChild(h('<div id="sxStash" hidden></div>'));
  /** A studio module lives in one element for the whole session; the panel moves that element where it is shown. */
  function host(id, markup, factory) {
    let m = made.get(id);
    if (!m) { const el = h(`<div class="sx sx-host" data-host="${id}">${markup}</div>`); stash.append(el); m = { el }; made.set(id, m); try { m.api = factory(); } catch (e) { console.warn('[cut] ' + id, e); el.textContent = 'This panel could not load: ' + e.message; } }
    return m;
  }
  const presets = () => host('presets', '<div id="presetPane"></div>', () => createPresets(sx));
  const shots = () => host('shots', '<div id="shotList"></div>', () => createShotList(sx));
  const treatments = () => host('treat', '<div id="coverPresets" class="cvp-row"></div>', () => createCoverPresets(sx));
  const lab = () => host('lab', '<div id="voiceLab"></div>', () => createVoiceLab(sx));
  const video = () => host('video', '<label class="btn small">Add video file<input type="file" id="vidFile" accept="video/*" hidden></label> <button class="btn small" id="vidClear" hidden>Remove</button> <label class="tog"><input type="checkbox" id="vidOn"> Show it</label> <select id="vidTarget" aria-label="Where the video shows"><option value="pip">Corner picture</option><option value="full">Whole frame</option><option value="waveform">Waveform window</option><option value="hero">Hero card</option></select><p class="hint" id="vidInfo">A screen recording of your DAW blends into the film.</p>', () => {
    const api = createVideoLayer(sx), el = made.get('video').el;
    el.querySelector('#vidFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) { S.videoFile = { blob: f, name: f.name }; app.persistFiles(); } }, true);
    el.querySelector('#vidClear').addEventListener('click', () => { S.videoFile = null; app.persistFiles(); });
    app.videoLayer = api;
    const target = el.querySelector('#vidTarget'), shown = () => { target.value = sx.cues.ev().value('video.target', 0, 'hero'); };
    target.addEventListener('change', () => { target.blur(); sx.actions.setProp('video.target', target.value); });
    sx.cues.subscribe(shown); shown();
    return api;
  });

  // ---- the studio's intro voice take and your own lab sounds, saved with the project files
  sx.media = {
    get voice() { return S.voiceTake; },
    async setVoice(blob, name = 'voice') { S.voiceTake = { blob, name }; app.persistFiles(); app.changed(); },
    get sfx() { return S.sfx || {}; },
  };
  let mpc = null;
  function openMpc() { if (!mpc) { mpc = createMpc(sx); mpc.el.classList.add('cut-mpc'); } mpc.setCollapsed(false); }
  // pad keys play the pads while the MPC is open, before Cut's own shortcuts see them
  addEventListener('keydown', (e) => {
    if (!mpc?.el.querySelector('[data-g]') || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.target.matches?.('input, textarea, select')) return;
    const i = padForKey(e.key); if (i < 0) return;
    e.preventDefault(); e.stopImmediatePropagation(); mpc.play(i);
  }, true);

  // ---- metadata, post text
  const field = (label, value, set, attrs = '') => { const r = h(`<div class="prop"><label>${label}</label><input class="field" aria-label="${label}" value="${esc(value)}" ${attrs}></div>`), i = r.lastElementChild; i.onchange = () => { const v = i.value; i.blur(); set(v.trim()); }; i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); }; return r; };
  const metaTag = (k, v) => app.edit((p) => {
    const tags = { ...(p.lk?.tags || {}) };
    if (k === 'date') { if (v) tags.date = v; else delete tags.date; }
    else { tags.player = { ...tags.player, meta: { ...tags.player?.meta, tags: v } }; if (!v) delete tags.player.meta.tags; }
    p.lk = { ...p.lk, tags };
  }, 'metadata');
  const meta = (k, v) => app.edit((p) => { p.meta = { ...p.meta }; if (v == null || Number.isNaN(v)) delete p.meta[k]; else p.meta[k] = v; }, 'metadata');
  function metadata(sec) {
    const m = S.p.meta || {}, t = LK.tagsOf(LK.opts(S.p));
    sec.append(field('Date on the card', t.date || '', (v) => metaTag('date', v), 'placeholder="today"'),
      field('Card tags', t.player?.meta?.tags || '', (v) => metaTag('tags', v), 'placeholder="from the look"'),
      field('Bit depth', m.bits || '', (v) => meta('bits', v ? parseInt(v, 10) : null), 'placeholder="from the file"'),
      field('Sample rate (Hz)', m.sr || '', (v) => meta('sr', v ? parseInt(v, 10) : null), 'placeholder="from the file"'),
      field('Size (MB)', m.bytes ? (m.bytes / 1048576).toFixed(1) : '', (v) => meta('bytes', v ? Math.round(parseFloat(v) * 1048576) : null), 'placeholder="from the file"'),
      field('Duration (s)', m.duration || '', (v) => meta('duration', v ? parseFloat(v) : null), 'placeholder="from the file"'));
  }
  const captionText = () => {
    const q = S.p.post || {}, handle = S.p.handle || '@uche2crazy';
    return buildCaptions({ ...q, lines: { title: { text: S.p.title }, key: { text: app.key() }, tag: { text: 'prod. ' + handle.replace(/^@/, '') }, handle: { text: handle } } }, S.track.bpm, q.titleFormat || DEFAULT_FORMAT);
  };
  const copy = (text, what) => navigator.clipboard.writeText(text).then(() => app.status(`${what} copied.`), () => app.status('This browser would not let me copy. Use Save as .txt.'));
  function post(sec) {
    const q = S.p.post || {}, set = (k) => (v) => app.edit((p) => { p.post = { ...p.post, [k]: v }; }, 'post text');
    const c = captionText();
    sec.append(field('Artist A', q.artistA || '', set('artistA'), 'placeholder="Artist"'), field('Artist B', q.artistB || '', set('artistB'), 'placeholder="Artist"'),
      field('Price', q.price || '', set('price'), 'placeholder="$30"'), field('Link', q.link || '', set('link'), 'placeholder="your store link"'),
      field('Title format', q.titleFormat || '', set('titleFormat'), `placeholder="${esc(DEFAULT_FORMAT)}"`));
    const out = h('<textarea class="field post-out" aria-label="Post text" rows="8" readonly></textarea>'); out.value = c.txt;
    const row = h('<div class="row"></div>');
    const btn = (label, fn) => { const b = h(`<button class="btn small">${label}</button>`); b.onclick = fn; row.append(b); };
    btn('Copy title', () => copy(captionText().title, 'Title')); btn('Copy caption', () => copy(captionText().ig, 'Caption')); btn('Copy description', () => copy(captionText().yt, 'Description'));
    btn('Copy tags', () => copy(captionText().tags.join(', '), 'Tags')); btn('Save as .txt', () => saveFile(new Blob([captionText().txt], { type: 'text/plain' }), slug(S.p.title) + '_captions.txt'));
    sec.append(h(`<p class="hint">Title is ${c.titleLen} characters${c.titleLen > 70 ? ': keep the key words in the first 60' : ''}.</p>`), out, row);
  }

  // ---- batch export: looks x lengths, named from a template
  const batch = { items: [], looks: new Set(['current']), running: false, cancel: false };
  const tplKey = 'u2c.cut.nametpl';
  const template = () => localStorage.getItem(tplKey) || NAME_TEMPLATE;
  const lookIds = () => TEMPLATES.filter((t) => t.look).map((t) => [t.look, t.name]);
  function variant(job) {
    const tr = S.track; let p = JSON.parse(JSON.stringify(S.p));
    p.aspect = job.aspect;
    const whole = tr.bars.length - tr.song.startIdx, bars = job.len === 'full' ? whole : Math.max(1, Math.min(tr.bars.length, Math.round(job.len / tr.barDur)));
    const was = p.bars * 4; p.startBar = Math.min(job.len === 'full' ? tr.song.startIdx : p.startBar, tr.bars.length - bars); p.bars = bars; p.hand = true;
    if (!S.edited) p = app.templated(p.template, p);
    else { for (const c of p.clips) if (String(c.src).startsWith('look:') && Math.abs(c.at + c.len - was) < 1e-6) c.len = bars * 4 - c.at; app.clampToSection(p); }
    if (job.look && job.look !== 'current') {
      for (const c of p.clips) if (String(c.src).startsWith('look:')) c.src = 'look:' + job.look;
      if (!p.clips.some((c) => String(c.src).startsWith('look:'))) p.clips = [{ ...app.M.clipDefaults(), src: 'look:' + job.look, at: 0, len: bars * 4 }];
    }
    return p;
  }
  function nameOf(job, n = 1) {
    const d = new Date(), pad = (x) => String(x).padStart(2, '0'), p = S.p;
    const look = job.look && job.look !== 'current' ? job.look : app.panels.lookId() || 'edit';
    return fileName(template(), { title: slug(p.title), preset: job.key || 'custom', aspect: job.aspect, len: job.len === 'full' ? 'full' : job.len, look, stage: p.lk?.stage || 'nigredo', bpm: Math.round(S.track.bpm), key: app.key().replace(/\s+/g, ''), date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}${pad(d.getMinutes())}`, n });
  }
  function addJob(key, pr) {
    for (const look of batch.looks) batch.items.push({ id: app.M.uid('q'), key, label: pr.label, aspect: pr.aspect, len: pr.len, look, status: 'queued' });
    app.panels.render();
  }
  async function runBatch() {
    if (batch.running) return; batch.running = true; batch.cancel = false; const dlg = document.querySelector('#dlg');
    dlg.innerHTML = '<h2>Batch export</h2><p id="exMsg" role="status">Preparing…</p><progress id="exBar" max="1" value="0"></progress><div class="row" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" id="exCancel">Cancel</button></div>';
    dlg.querySelector('#exCancel').onclick = () => { batch.cancel = true; dlg.querySelector('#exMsg').textContent = 'Cancelling…'; };
    dlg.oncancel = (e) => { e.preventDefault(); batch.cancel = true; };
    dlg.showModal(); if (app.clock.playing) app.toggle();
    const todo = batch.items.filter((j) => j.status !== 'done');
    let n = 0, done = 0;
    for (const job of todo) {
      if (batch.cancel) break;
      dlg.querySelector('#exMsg').textContent = `${job.label} · ${job.look === 'current' ? 'this edit' : job.look} (${++n} of ${todo.length})`;
      try {
        const p = variant(job), name = nameOf(job, n);
        const out = await app.render(p, { onProgress: (x) => { dlg.querySelector('#exBar').value = x; }, isCancelled: () => batch.cancel });
        if (!out || batch.cancel) break;
        await saveFile(out.blob, `${name}.${out.ext}`); job.status = 'done'; job.file = `${name}.${out.ext}`; done++;
      } catch (e) { console.warn(e); job.status = 'failed: ' + e.message; app.lastError = e.message; }
    }
    batch.running = false; dlg.oncancel = null; dlg.close();
    app.status(batch.cancel ? `Batch cancelled after ${done} file${done === 1 ? '' : 's'}.` : `Batch done: ${done} of ${todo.length} files.`);
    app.panels.render();
  }
  function batchSection(sec) {
    const looks = h('<div class="row chips" role="group" aria-label="Looks in the batch"></div>');
    for (const [id, name] of [['current', 'This edit'], ...lookIds()]) {
      const b = h(`<button class="btn small" aria-pressed="${batch.looks.has(id)}">${esc(name)}</button>`);
      b.onclick = () => { if (!batch.looks.delete(id)) batch.looks.add(id); if (!batch.looks.size) batch.looks.add('current'); app.panels.render(); };
      looks.append(b);
    }
    const add = h('<div class="row" role="group" aria-label="Add to the batch"></div>');
    for (const [key, pr] of Object.entries(QUEUE_PRESETS)) { const b = h(`<button class="btn small">+ ${esc(pr.label)}</button>`); b.onclick = () => addJob(key, pr); add.append(b); }
    sec.append(looks, add);
    for (const j of batch.items) {
      const r = h(`<div class="capline batch-row"><span title="${esc(j.file || nameOf(j))}">${esc(j.label)} · ${esc(j.look === 'current' ? 'this edit' : j.look)}</span><i>${esc(j.status)}</i><button aria-label="Remove from batch">×</button></div>`);
      r.lastElementChild.onclick = () => { batch.items = batch.items.filter((q) => q !== j); app.panels.render(); };
      sec.append(r);
    }
    sec.append(field('File names', template(), (v) => { if (v) localStorage.setItem(tplKey, v); else localStorage.removeItem(tplKey); app.panels.render(); }, 'title="{title} {preset} {aspect} {len} {look} {stage} {bpm} {key} {date} {time} {n}"'),
      h(`<p class="hint">Next: ${esc(nameOf(batch.items[0] || { key: 'tiktok', aspect: '916', len: 30, look: 'current' }))}</p>`));
    const row = h('<div class="row"></div>'), go = h(`<button class="btn small primary"${batch.items.length ? '' : ' disabled'}>Export batch (${batch.items.filter((j) => j.status !== 'done').length})</button>`), clear = h('<button class="btn small">Clear</button>');
    go.onclick = runBatch; clear.onclick = () => { batch.items = []; app.panels.render(); }; row.append(go, clear); sec.append(row);
  }

  // ---- cue sheet, chapters
  function files(sec) {
    const row = h('<div class="row"><button class="btn small">Export cue sheet</button><label class="btn small">Import cue sheet<input type="file" accept=".json,application/json" hidden></label><button class="btn small">Copy YouTube chapters</button></div>');
    const [out, inp, chap] = row.children;
    out.onclick = () => app.keys.exportCues();
    inp.firstElementChild.onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) app.keys.importCues(f); };
    chap.onclick = () => { const marks = app.timeline.markers().map((m) => ({ s: m.b * app.spb(), label: m.label })); copy(chapters(marks), 'Chapters'); };
    const more = h('<div class="row"><button class="btn small" title="Drop your cue edits and camera changes; keep your words, windows and colours">Rebuild cues from analysis</button><button class="btn small" title="Play the last bar into the first, to hear and see the loop">Check the loop</button></div>');
    const [rebuild, seam] = more.children;
    rebuild.onclick = () => { app.edit((p) => { if (p.lk) { p.lk = { ...p.lk, tracks: {} }; } }, 'rebuild cues'); app.status('Cues rebuilt from the analysis. Undo brings your edits back.'); };
    seam.onclick = () => { app.viewer.setLoop(true); if (app.clock.playing) app.toggle(); app.seek(Math.max(0, app.total() - 4)); app.toggle(); };
    sec.append(row, more, h('<p class="hint">The cue sheet is the studio\'s file: every track and key of this video. Chapters come from your markers.</p>'),
      h(`<details class="credits"><summary>Credits and licences</summary>${CREDITS.map((c) => `<p><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a> ${esc(c.use)} (${esc(c.licence)})</p>`).join('')}</details>`));
  }
  function history(sec) {
    const { past, future } = app.history();
    const list = h('<ol class="hist" aria-label="Edit history"></ol>');
    const item = (label, steps, cls) => { const li = h(`<li><button class="${cls}">${esc(label)}</button></li>`); li.firstElementChild.onclick = () => app.jump(steps); list.append(li); };
    future.slice(0, 5).reverse().forEach((label, i, a) => item(label, a.length - i, 'redo'));
    past.slice(-12).reverse().forEach((label, i) => item(label, -i, i ? '' : 'now'));
    if (!past.length) list.append(h('<li class="hint">Nothing to undo yet.</li>'));
    sec.append(list);
  }

  return {
    /** Before the panel is emptied: the modules find their elements by id, so these have to stay in the page. */
    park() { for (const m of made.values()) stash.append(m.el); },
    /** Add the studio's groups to the Properties panel (called with the sequence and look views). */
    render(box, section, lookId) {
      const add = (name, note, fill) => { const sec = section(name, note, null, true); box.append(sec); fill(sec); return sec; };
      const inside = (name, label, el) => { const sec = box.querySelector(`:scope > [data-sec="${name}"]`); if (sec) { sec.append(h(`<h4 class="sub">${label}</h4>`), el); } return !!sec; };
      const ready = sx.sync();
      if (ready && lookId) {
        add('Presets', 'quick and saved', (s) => s.append(presets().el));
        inside('Camera', 'Shot order', shots().el);
        inside('Covers', 'Cover treatment', treatments().el);
      }
      add('Voice', 'intro take, lab sounds, pads', (s) => {
        const row = h(`<div class="row"><label class="btn small">${S.voiceTake ? 'Replace voice take' : 'Load voice take'}<input type="file" accept="audio/*" hidden></label><span class="mut">${esc(S.voiceTake?.name || 'No take: the intro has no voice')}</span></div>`);
        row.querySelector('input').onchange = (e) => { const f = e.target.files[0]; if (f) sx.media.setVoice(f, f.name); };
        if (S.voiceTake) { const x = h('<button class="btn small">Remove</button>'); x.onclick = () => { S.voiceTake = null; app.persistFiles(); app.changed(); }; row.append(x); }
        s.append(row);
        for (const [id, name] of SFX) {
          const have = S.sfx?.[id], r = h(`<div class="row"><span class="sfx-name">${name}</span><label class="btn small">${have ? 'Replace' : 'Use your own'}<input type="file" accept="audio/*" aria-label="${name} sound" hidden></label><span class="mut">${esc(have?.name || 'built-in')}</span></div>`);
          r.querySelector('input').onchange = (e) => { const f = e.target.files[0]; if (f) { S.sfx = { ...S.sfx, [id]: { blob: f, name: f.name } }; app.persistFiles(); app.changed(); } };
          if (have) { const x = h('<button class="btn small">Reset</button>'); x.onclick = () => { const n = { ...S.sfx }; delete n[id]; S.sfx = n; app.persistFiles(); app.changed(); }; r.append(x); }
          s.append(r);
        }
        const pads = h('<div class="row"><button class="btn small">Open the MPC pads</button></div>'); pads.firstElementChild.onclick = openMpc; s.append(pads);
        if (ready) s.append(lab().el);
      });
      if (ready) { const el = video().el; if (!inside('Layers', 'Video layer', el)) add('Video layer', 'screen recording', (s) => s.append(el)); }
      add('Metadata', 'what the card says', metadata);
      add('Post text', 'title, caption, tags', post);
      add('Batch', 'several videos at once', batchSection);
      add('Files', 'cue sheet, chapters', files);
      add('History', `${app.history().past.length} steps`, history);
    },
    /** The starred preset of the studio's preset list, for a new beat. */
    applyDefaultPreset() { let id = null; try { id = localStorage.getItem('u2c.presets.default'); } catch {} if (id && sx.sync()) presets().api?.apply(id); },
    /** Restore the video layer of a reopened project. */
    async loadVideo(file) { if (!file) return; sx.sync(); try { await video().api.load(file.blob instanceof File ? file.blob : new File([file.blob], file.name)); } catch (e) { app.status('Could not read the video layer: ' + e.message); } },
    clearVideo() { made.get('video')?.el.querySelector('#vidClear').click(); },
    batch, variant, nameOf, runBatch, openMpc,
  };
}
