// Left: project bin and templates. Right: Properties (follows the selection) and Captions.
// Also the program monitor's direct manipulation, the resizable panel edges and the tabs.
import { ASPECTS } from './model.js';
import { TEMPLATES, defaultSection } from './templates.js';
import { groupWords, fromText, fromSrt, fromLrc, toSrt, spread } from './lyricsmodel.js';
import { transcribe } from './lyrics.js';
import { saveFile } from '../export/save.js';
import { slug } from '../util/draw.js';
import { timecode } from './timeline.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const section = (title, note = '') => h(`<div class="sec"><h3>${title}<small>${note}</small></h3></div>`);

export function createPanels(app) {
  const S = app.S;

  // ---- controls
  /** Adobe-style "hot text": drag sideways to change, click to type. */
  function hot(label, value, { min = -1e9, max = 1e9, step = 1, digits = 0, unit = '', set }) {
    const row = h(`<div class="prop"><label>${label}</label><button class="hot" aria-label="${label}">${value.toFixed(digits)}${unit}</button></div>`), b = row.lastElementChild;
    const clamp = (v) => Math.max(min, Math.min(max, v));
    let d = null;
    b.addEventListener('pointerdown', (e) => { d = { x: e.clientX, v: value, moved: false }; b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointermove', (e) => { if (!d) return; const dx = e.clientX - d.x; if (!d.moved && Math.abs(dx) < 3) return; if (!d.moved) app.begin(); d.moved = true; value = clamp(d.v + Math.round(dx / 3) * step); b.textContent = value.toFixed(digits) + unit; set(value); app.draw(); });
    b.addEventListener('pointerup', () => { if (!d) return; const moved = d.moved; d = null; if (moved) app.commit(); else type(); });
    b.addEventListener('keydown', (e) => { const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (e.key === 'Enter') { e.preventDefault(); type(); } else if (k) { e.preventDefault(); e.stopPropagation(); app.begin(); set(clamp(value + k * step)); app.commit(); } });
    function type() { const i = h(`<input class="field" value="${value.toFixed(digits)}">`); b.replaceWith(i); i.focus(); i.select(); const done = () => { const v = parseFloat(i.value); if (isFinite(v) && v !== value) { app.begin(); set(clamp(v)); app.commit(); } else app.changed(); }; i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = value; i.blur(); } }); i.addEventListener('blur', done); }
    return row;
  }
  function seg(label, value, options, set) {
    const row = h(`<div class="prop"><label>${label}</label><div class="seg" role="group" aria-label="${label}"></div></div>`);
    for (const [v, name] of options) { const b = h(`<button aria-pressed="${v === value}">${name}</button>`); b.onclick = () => { app.begin(); set(v); app.commit(); }; row.lastElementChild.appendChild(b); }
    return row;
  }
  const button = (label, fn, cls = '') => { const b = h(`<button class="btn small ${cls}">${label}</button>`); b.onclick = fn; return b; };
  const row = (...kids) => { const r = h('<div class="row"></div>'); r.append(...kids); return r; };
  const filePick = (label, accept, fn) => { const l = h(`<label class="btn small">${label}<input type="file" accept="${accept}" hidden></label>`); l.firstElementChild.onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) Promise.resolve(fn(f)).catch((err) => app.status(err.message)); }; return l; };

  // ---- project bin
  function beatcard() {
    const box = $('#beatcard'), tr = S.track; box.innerHTML = '';
    box.append(h(`<b>${esc(S.beat ? S.beat.name : 'Demo beat (synthesised)')}</b>`), h(`<div class="meta">${Math.round(tr.bpm * 10) / 10} BPM · ${esc(tr.key)} · ${timecode(tr.duration).slice(0, 5)} · ${tr.song.phrases.filter((q) => q.label === 'drop').length} drop(s)</div>`));
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 26; const g = cv.getContext('2d'), P = tr.peaks, a = app.startSec() / tr.duration, b = (app.startSec() + app.dur()) / tr.duration;
    for (let x = 0; x < 320; x++) { const c = Math.floor(x / 320 * P.cols), v = Math.max(P.max[c], -P.min[c]); g.fillStyle = x / 320 >= a && x / 320 < b ? '#4b9cf5' : '#555'; g.fillRect(x, 13 - v * 12, 1, v * 24); }
    cv.title = 'Click to move the section'; cv.style.cursor = 'pointer';
    cv.onclick = (e) => { const t = e.offsetX / cv.clientWidth * tr.duration; const next = tr.bars.findIndex((q) => q > t); setSection(next < 0 ? tr.bars.length - 1 : Math.max(0, next - 1), S.p.bars); };
    box.append(cv, row(filePick('Replace beat', 'audio/*', (f) => app.setBeat(f)), button('÷2', () => app.setBpm(tr.bpm / 2)), button('×2', () => app.setBpm(tr.bpm * 2))));
  }
  function setSection(startBar, bars) {
    const n = S.track.bars.length; bars = Math.max(1, Math.min(bars, n)); startBar = Math.max(0, Math.min(startBar, n - bars));
    app.begin(); S.p.startBar = startBar; S.p.bars = bars;
    if (!S.edited) S.p = app.templated(S.p.template);
    else { const total = bars * 4; S.p.clips = S.p.clips.filter((c) => c.at < total).map((c) => ({ ...c, len: Math.min(c.len, total - c.at) })); S.p.texts = S.p.texts.filter((c) => c.at < total).map((c) => ({ ...c, len: Math.min(c.len, total - c.at) })); }
    app.thumbsDirty = true; app.seek(Math.min(S.playhead, bars * 4 - 1)); app.commit(); app.timeline.fit();
  }
  app.setSection = setSection;
  let binKey = null;
  function bin() {
    const k = S.media.map((m) => m.id).join(); if (k === binKey) return; binKey = k;
    const box = $('#bin'); box.innerHTML = '';
    if (!S.media.length) { const e = h('<div class="empty">Drop footage or photos here.<br>They are cut to the beat as soon as they land.<div style="margin-top:8px"><label class="btn small" for="pick">Choose files</label></div></div>'); box.append(e); return; }
    for (const m of S.media) {
      const el = h(`<div class="asset" draggable="true" tabindex="0" title="${esc(m.name)}: drag to the timeline, or double-click to add at the playhead"><img src="${m.thumb}" alt=""><button class="x" aria-label="Remove ${esc(m.name)}">✕</button><span><b>${esc(m.name)}</b><i>${m.kind === 'video' ? timecode(m.dur).slice(0, 5) : 'photo'}</i></span></div>`);
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/u2c-media', m.id); e.dataTransfer.effectAllowed = 'copy'; });
      const add = () => app.timeline.addMedia(m.id, 'V1', Math.floor(S.playhead));
      el.addEventListener('dblclick', add); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); if (e.key === 'Delete') app.removeMedia(m.id); });
      el.querySelector('.x').onclick = () => app.removeMedia(m.id);
      box.append(el);
    }
  }

  // ---- templates
  const cards = new Map();
  for (const t of TEMPLATES) {
    const b = h(`<button class="tpl" data-id="${t.id}" title="${esc(t.blurb)}"><canvas width="135" height="240"></canvas><b>${t.name}</b></button>`);
    b.onclick = () => { app.applyTemplate(t.id); app.status(`${t.name}: ${t.blurb}`); };
    $('#tpls').append(b); cards.set(t.id, b);
  }
  let thumbKey = '', thumbT = 0;
  function templates() {
    for (const [id, b] of cards) b.setAttribute('aria-pressed', id === S.p.template);
    const k = [S.media.map((m) => m.id), S.p.startBar, S.p.bars, S.p.seed, S.p.title, S.track.bpm, S.p.aspect].join('|');
    if ($('[data-pane=templates]').hidden || (k === thumbKey && !app.thumbsDirty)) return;
    thumbKey = k; clearTimeout(thumbT);
    thumbT = setTimeout(() => app.drawThumbs([...cards].map(([id, b]) => [id, b.firstElementChild])), 250);
  }
  $('#shuffle').onclick = () => app.applyTemplate(S.p.template, S.p.seed + 1);
  $('#exportAll').onclick = () => {
    const dlg = $('#dlg');
    dlg.innerHTML = `<h2>Export several templates</h2><p class="hint">Same footage, same section, one video each.</p>${TEMPLATES.filter((t) => t.look || S.media.length).map((t) => `<label><input type="checkbox" value="${t.id}"${!t.look ? ' checked' : ''}>${t.name}</label>`).join('')}<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" value="x">Cancel</button><button class="btn primary" id="go">Export</button></div>`;
    dlg.querySelector('[value=x]').onclick = () => dlg.close();
    dlg.querySelector('#go').onclick = () => { const ids = [...dlg.querySelectorAll('input:checked')].map((i) => i.value); dlg.close(); if (ids.length) app.exportTemplates(ids); };
    dlg.showModal();
  };

  // ---- properties
  function props() {
    const box = $('#props'); if (box.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
    const top = box.scrollTop; box.innerHTML = '';
    const clips = S.p.clips.filter((c) => S.sel.has(c.id)), text = S.p.texts.find((t) => S.sel.has(t.id));
    if (clips.length) clipProps(box, clips);
    else if (text) textProps(box, text);
    else sequenceProps(box);
    box.scrollTop = top;
  }
  function clipProps(box, clips) {
    const c = clips[0], m = app.mediaById(c.src), all = (fn) => (v) => S.p.clips.filter((q) => S.sel.has(q.id)).forEach((q) => fn(q, v));
    const name = m ? m.name : 'U2C ' + String(c.src).slice(5).toUpperCase();
    const motion = section('Motion', clips.length > 1 ? `${clips.length} clips` : esc(name));
    if (m) motion.append(
      hot('Scale', c.scale * 100, { min: 20, max: 500, unit: ' %', set: all((q, v) => (q.scale = v / 100)) }),
      hot('Position X', c.x * 100, { min: -100, max: 100, set: all((q, v) => (q.x = v / 100)) }),
      hot('Position Y', c.y * 100, { min: -100, max: 100, set: all((q, v) => (q.y = v / 100)) }),
      seg('Fit', c.fit, [['cover', 'Fill'], ['contain', 'Fit']], all((q, v) => (q.fit = v))),
      seg('Layout', c.region, [['full', 'Full'], ['top', 'Top'], ['bottom', 'Bottom'], ['card', 'Card'], ['backdrop', 'Blur']], all((q, v) => (q.region = v))),
      seg('Beat punch', c.punch, [[false, 'Off'], [true, 'On']], all((q, v) => (q.punch = v))),
      seg('Black & white', c.mono, [[false, 'Off'], [true, 'On']], all((q, v) => (q.mono = v))),
      row(button('Reset', () => app.edit(() => all((q) => Object.assign(q, { scale: 1, x: 0, y: 0, fit: 'cover' }))()))));
    box.append(motion);
    if (m && m.kind === 'video') {
      const time = section('Footage', `${timecode(m.dur).slice(0, 5)} long`);
      time.append(hot('Starts at', c.in, { min: 0, max: m.dur, step: 0.1, digits: 2, unit: ' s', set: (v) => (c.in = v) }),
        hot('Speed', c.speed * 100, { min: 25, max: 400, step: 5, unit: ' %', set: all((q, v) => (q.speed = v / 100)) }),
        hot('Sound', c.volume * 100, { min: 0, max: 200, step: 5, unit: ' %', set: all((q, v) => (q.volume = v / 100)) }),
        h('<p class="hint">Sound is off by default so the beat stays clean. Turn it up when someone talks.</p>'));
      box.append(time);
    }
    box.append(row(button('Delete', () => app.timeline.remove(false))));
  }
  function textProps(box, t) {
    const sec = section('Title', 'on screen text');
    const area = h(`<textarea class="field" rows="2" aria-label="Title text">${esc(t.text)}</textarea>`);
    area.addEventListener('focus', () => app.begin());
    area.addEventListener('input', () => { t.text = area.value; app.draw(); app.timeline.render(); });
    area.addEventListener('blur', () => app.commit());
    sec.append(area,
      seg('Style', t.style, [['box', 'Box'], ['pill', 'Pill'], ['outline', 'Outline'], ['clean', 'Clean']], (v) => (t.style = v)),
      hot('Size', t.size, { min: 16, max: 260, set: (v) => (t.size = v) }),
      hot('Position X', t.x * 100, { min: 0, max: 100, set: (v) => (t.x = v / 100) }),
      hot('Position Y', t.y * 100, { min: 0, max: 100, set: (v) => (t.y = v / 100) }),
      seg('Capitals', t.upper, [[true, 'On'], [false, 'Off']], (v) => (t.upper = v)),
      seg('Colour', t.color, [['#ffffff', 'White'], ['#ffe14d', 'Yellow'], ['#e8473f', 'Red'], ['#101010', 'Black']], (v) => (t.color = v)));
    box.append(sec, row(button('Delete', () => app.timeline.remove(false))));
  }
  function sequenceProps(box) {
    const p = S.p;
    const s = section('Sequence', `${ASPECTS[p.aspect].W}×${ASPECTS[p.aspect].H} · 30 fps`);
    s.append(seg('Format', p.aspect, [['916', '9:16'], ['45', '4:5'], ['169', '16:9']], (v) => (S.p.aspect = v)));
    const len = seg('Length', p.bars, [2, 4, 8, 16, 32].filter((n) => n <= S.track.bars.length).map((n) => [n, `${n} bars`]), () => {});
    len.querySelectorAll('button').forEach((b) => (b.onclick = () => setSection(p.startBar, parseInt(b.textContent, 10))));
    s.append(len,
      hot('First bar', p.startBar + 1, { min: 1, max: S.track.bars.length, set: (v) => (S.p.startBar = Math.round(v) - 1) }),
      row(button('Jump to the drop', () => { const d = defaultSection(S.track, app.dur()); setSection(d.startBar, p.bars); }), button('Add title', () => { app.edit((q) => { const t = { id: 't' + Date.now().toString(36), at: Math.floor(S.playhead), len: Math.min(8, app.total() - Math.floor(S.playhead)), text: 'your text', style: 'box', x: 0.5, y: 0.22, size: 64, upper: true, color: '#ffffff' }; q.texts.push(t); S.sel.clear(); S.sel.add(t.id); }); })));
    const c = section('Colour', 'whole sequence');
    for (const [k, label] of [['bright', 'Exposure'], ['contrast', 'Contrast'], ['sat', 'Saturation']]) c.append(hot(label, p.grade[k] * 100, { min: 0, max: 200, unit: ' %', set: (v) => (S.p.grade[k] = v / 100) }));
    box.append(s, c, h('<p class="hint">Select a clip or a title to edit it. Drag it in the picture to move it, scroll to zoom.</p>'));
  }

  // ---- captions
  let busy = '', tap = null, pasted = '', model = 'onnx-community/whisper-base_timestamped', language = '', capSource = 'beat';
  const setCaptions = (lines) => app.edit((p) => { p.captions = lines; p.capStyle.on = true; });
  async function runTranscribe() {
    const sel = S.p.clips.find((c) => S.sel.has(c.id)), m = sel && app.mediaById(sel.src);
    let buffer, from, to, map;
    if (capSource === 'clip') {
      if (!m || m.kind !== 'video') throw new Error('Select a video clip on the timeline first.');
      buffer = await app.footageAudio(m); if (!buffer) throw new Error('That clip has no sound.');
      from = sel.in; to = sel.in + sel.len * app.spb() * sel.speed;
      map = (t) => app.startSec() + sel.at * app.spb() + (t - sel.in) / sel.speed;
    } else {
      const vocal = capSource === 'vocal';
      if (vocal && !S.vocal) throw new Error('Add a vocal file first.');
      buffer = vocal ? S.vocal.buffer : S.buffer; const off = vocal ? S.vocal.offset : 0;
      from = Math.max(0, app.startSec() - off); to = from + app.dur(); map = (t) => t + off;
    }
    const words = await transcribe(buffer, { from, to, model, language: language || null, onStatus: (s) => { busy = s; const el = $('#capBusy'); if (el) el.textContent = s; } });
    if (!words.length) throw new Error('No words were heard.');
    const mapped = words.map((w) => ({ w: w.w, s: map(w.s), e: map(w.e) }));
    if (capSource === 'clip') app.edit(() => { if (!sel.volume) sel.volume = 1; });
    setCaptions(groupWords(mapped, S.p.capStyle.words));
  }
  function captions() {
    const box = $('#captions'); if (box.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
    const top = box.scrollTop, p = S.p, cs = p.capStyle; box.innerHTML = '';

    const auto = section('Transcribe', 'runs on this computer');
    const sel = (value, opts, set, label) => { const s = h(`<div class="prop"><label>${label}</label><select aria-label="${label}">${opts.map(([v, n]) => `<option value="${v}"${v === value ? ' selected' : ''}>${n}</option>`).join('')}</select></div>`); s.lastElementChild.onchange = (e) => set(e.target.value); return s; };
    auto.append(sel(capSource, [['beat', 'The beat / song file'], ['vocal', 'A vocal file'], ['clip', 'The selected clip']], (v) => { capSource = v; document.activeElement.blur(); captions(); }, 'Listen to'));
    if (capSource === 'vocal') auto.append(row(filePick(S.vocal ? 'Replace vocal' : 'Add vocal file', 'audio/*', (f) => app.setVocal(f)), h(`<span class="hint">${esc(S.vocal?.name || '')}</span>`)));
    if (capSource === 'vocal' && S.vocal) auto.append(hot('Vocal starts', S.vocal.offset, { step: 0.05, digits: 2, unit: ' s', set: (v) => { S.vocal.offset = v; app.persistFiles(); } }));
    auto.append(sel(language, [['', 'Detect'], ['en', 'English'], ['fr', 'French']], (v) => (language = v), 'Language'),
      sel(model, [['onnx-community/whisper-base_timestamped', 'Fast'], ['onnx-community/whisper-small_timestamped', 'Better, bigger download']], (v) => (model = v), 'Accuracy'));
    const go = button(busy ? 'Working…' : 'Transcribe', async () => { busy = 'Preparing…'; document.activeElement.blur(); captions(); try { await runTranscribe(); app.status('Captions are on the timeline. Fix any words below.'); } catch (e) { app.status('Transcription: ' + e.message); app.lastError = e.message; } busy = ''; captions(); }, 'primary');
    go.disabled = !!busy; auto.append(row(go), h(`<p class="hint" id="capBusy" role="status">${esc(busy)}</p>`));

    const own = section('Your own lyrics', 'one line each');
    const area = h(`<textarea class="field" rows="4" placeholder="Paste lyrics here" aria-label="Lyrics">${esc(pasted)}</textarea>`);
    area.oninput = () => (pasted = area.value);
    own.append(area, row(
      button('Place on bars', () => { if (pasted.trim()) { document.activeElement.blur(); setCaptions(fromText(pasted, app.startSec() + Math.floor(S.playhead / 4) * 4 * app.spb(), app.spb())); } }),
      button(tap ? `Tap line ${tap.i + 1} of ${tap.lines.length}` : 'Tap to time', () => tapLine(), tap ? 'primary' : ''),
      filePick('Import .srt / .lrc', '.srt,.lrc,.vtt,.txt', async (f) => { const t = await f.text(), lines = /\.lrc$/i.test(f.name) ? fromLrc(t) : fromSrt(t); if (!lines.length) throw new Error('No timed lines in that file.'); setCaptions(lines); })));
    if (tap) own.append(h('<p class="hint">Press the button (or Enter) when each line starts.</p>'));

    const style = section('Caption style');
    style.append(seg('Show', cs.on, [[true, 'On'], [false, 'Off']], (v) => (S.p.capStyle.on = v)),
      seg('Style', cs.preset, [['highlight', 'Highlight'], ['karaoke', 'Karaoke'], ['single', 'One word'], ['plain', 'Subtitle']], (v) => (S.p.capStyle.preset = v)),
      hot('Size', cs.size, { min: 20, max: 180, set: (v) => (S.p.capStyle.size = v) }),
      hot('Position Y', cs.y * 100, { min: 10, max: 90, set: (v) => (S.p.capStyle.y = v / 100) }),
      hot('Words a line', cs.words, { min: 1, max: 8, set: (v) => { S.p.capStyle.words = Math.round(v); S.p.captions = groupWords(S.p.captions.flatMap((l) => l.words), Math.round(v)); } }),
      hot('Sync offset', cs.offset, { min: -5, max: 5, step: 0.02, digits: 2, unit: ' s', set: (v) => (S.p.capStyle.offset = v) }),
      seg('Capitals', cs.upper, [[true, 'On'], [false, 'Off']], (v) => (S.p.capStyle.upper = v)));

    const list = section('Lines', String(p.captions.length));
    for (const l of p.captions) {
      const r = h(`<div class="capline" data-line="${l.id}"><button title="Go to this line">${timecode(Math.max(0, l.s + cs.offset - app.startSec())).slice(0, 5)}</button><input class="field" value="${esc(l.words.map((w) => w.w).join(' '))}" aria-label="Caption line"><button aria-label="Delete line">✕</button></div>`);
      const [go2, input, del] = r.children;
      go2.onclick = () => app.seek((l.s + cs.offset - app.startSec()) / app.spb() + 0.01);
      input.onchange = () => { app.edit(() => { const n = input.value.trim().split(/\s+/); l.words = n.length === l.words.length ? l.words.map((w, i) => ({ ...w, w: n[i] })) : spread(input.value, l.s, l.e); if (!l.words.length) S.p.captions = S.p.captions.filter((q) => q !== l); }); };
      del.onclick = () => app.edit((q) => { q.captions = q.captions.filter((x) => x.id !== l.id); });
      list.append(r);
    }
    if (p.captions.length) list.append(row(button('Export .srt', () => saveFile(new Blob([toSrt(p.captions, cs.offset - app.startSec())], { type: 'text/plain' }), slug(p.title) + '.srt')), button('Clear all', () => setCaptions([]))));
    else list.append(h('<p class="hint">No captions yet.</p>'));
    box.append(auto, own, style, list);
    box.scrollTop = top;
  }
  function tapLine() {
    if (!tap) {
      const lines = pasted.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return app.status('Paste your lyrics first, one line each.');
      tap = { lines, i: 0, at: [] }; app.seek(0); if (!app.clock.playing) app.toggle();
    } else { tap.at.push(app.startSec() + app.clock.time()); tap.i++; }
    if (tap.i >= tap.lines.length) {
      const bar = 4 * app.spb(), t = tap; tap = null; if (app.clock.playing) app.toggle();
      setCaptions(t.lines.map((l, i) => { const s = t.at[i], e = i + 1 < t.at.length ? Math.max(s + 0.3, t.at[i + 1] - 0.02) : s + bar; const words = spread(l, s, Math.min(e, s + bar * 2)); return { id: 'k' + i + Date.now().toString(36), s, e: words[words.length - 1].e, words }; }));
    }
    document.activeElement?.blur(); captions();
  }
  addEventListener('keydown', (e) => { if (tap && e.key === 'Enter') { e.preventDefault(); tapLine(); } }, true);

  // ---- program monitor: drag to move, scroll to zoom
  const view = $('#view');
  const at = (e) => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  let md = null;
  view.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e), px = x * view.width, py = y * view.height, hit = [...S.hits].reverse().find((q) => px >= q.box[0] && px <= q.box[0] + q.box[2] && py >= q.box[1] && py <= q.box[1] + q.box[3]);
    S.sel.clear(); if (!hit) return app.changed();
    app.begin();
    const obj = hit.kind === 'clip' ? S.p.clips.find((c) => c.id === hit.id) : hit.kind === 'text' ? S.p.texts.find((t) => t.id === hit.id) : S.p.capStyle;
    if (hit.kind !== 'caption') S.sel.add(hit.id); else showTab('right', 'captions');
    md = { kind: hit.kind, obj, x, y, ox: obj.x, oy: obj.y, box: hit.box };
    view.setPointerCapture(e.pointerId); app.panels.render(); app.timeline.render(); app.draw();
  });
  view.addEventListener('pointermove', (e) => {
    if (!md) return; const [x, y] = at(e), dx = x - md.x, dy = y - md.y;
    if (md.kind === 'clip') { md.obj.x = md.ox + dx * view.width / md.box[2]; md.obj.y = md.oy + dy * view.height / md.box[3]; if (Math.abs(md.obj.x) < 0.02) md.obj.x = 0; if (Math.abs(md.obj.y) < 0.02) md.obj.y = 0; }
    else if (md.kind === 'text') { md.obj.x = Math.abs(md.ox + dx - 0.5) < 0.015 ? 0.5 : md.ox + dx; md.obj.y = md.oy + dy; }
    else md.obj.y = Math.max(0.1, Math.min(0.9, md.oy + dy));
    app.draw();
  });
  const up = () => { if (md) { md = null; app.commit(); } };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  let wheelT = 0;
  view.addEventListener('wheel', (e) => { const c = S.p.clips.find((q) => S.sel.has(q.id)); if (!c) return; e.preventDefault(); app.begin(); c.scale = Math.max(0.2, Math.min(5, c.scale * (e.deltaY < 0 ? 1.04 : 0.96))); app.draw(); clearTimeout(wheelT); wheelT = setTimeout(app.commit, 300); }, { passive: false });
  $('#safeBtn').onclick = (e) => { const on = $('#safe').hidden; $('#safe').hidden = !on; e.currentTarget.setAttribute('aria-pressed', on); };

  // ---- tabs and resizable edges
  function showTab(group, tab) {
    const tabs = $(`.tabs[data-group=${group}]`), panel = tabs.parentElement;
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
    panel.querySelectorAll('.pane').forEach((q) => (q.hidden = q.dataset.pane !== tab));
    if (S.track) render();
  }
  document.querySelectorAll('.tabs[data-group] button').forEach((b) => (b.onclick = () => showTab(b.parentElement.dataset.group, b.dataset.tab)));
  const rootStyle = document.documentElement.style, sizes = (() => { try { return JSON.parse(localStorage.getItem('u2c.cut.sizes')) || {}; } catch { return {}; } })();
  for (const [k, v] of Object.entries(sizes)) rootStyle.setProperty('--' + k, v + 'px');
  document.querySelectorAll('[data-split]').forEach((s) => s.addEventListener('pointerdown', (e) => {
    const which = s.dataset.split; s.setPointerCapture(e.pointerId);
    const move = (ev) => { const v = which === 'left' ? ev.clientX : which === 'right' ? innerWidth - ev.clientX : innerHeight - ev.clientY; sizes[which] = Math.round(Math.max(200, Math.min(which === 'bottom' ? innerHeight - 260 : 520, v))); rootStyle.setProperty('--' + which, sizes[which] + 'px'); };
    const stop = () => { s.removeEventListener('pointermove', move); s.removeEventListener('pointerup', stop); try { localStorage.setItem('u2c.cut.sizes', JSON.stringify(sizes)); } catch {} };
    s.addEventListener('pointermove', move); s.addEventListener('pointerup', stop);
  }));

  function render() { if (!S.track) return; beatcard(); bin(); templates(); props(); captions(); $('#snapStep').value = String(S.p.snap); }
  let lastLine = null;
  function tick() { const t = app.startSec() + S.playhead * app.spb() - S.p.capStyle.offset, l = S.p.captions.find((q) => t >= q.s && t < q.e)?.id || null; if (l !== lastLine) { lastLine = l; document.querySelectorAll('.capline').forEach((r) => r.classList.toggle('on', r.dataset.line === l)); } }
  return { render, tick, showTab };
}
