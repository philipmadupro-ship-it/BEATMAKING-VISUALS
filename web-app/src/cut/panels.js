// Left: project bin and templates. Right: Properties (follows the selection) and Captions.
// Also the program monitor's direct manipulation, the resizable panel edges and the tabs.
import { ASPECTS, uid } from './model.js';
import { TEMPLATES, ROLE_NAMES, defaultSection, dropStarts } from './templates.js';
import { groupWords, fromText, fromSrt, fromLrc, toSrt, spread } from './lyricsmodel.js';
import { transcribe } from './lyrics.js';
import { saveFile } from '../export/save.js';
import { slug } from '../util/draw.js';
import { timecode, openMenu } from './timeline.js';
import { createLookPanel } from './lookpanel.js';
import { createCueInspector } from './cueinsp.js';
import { createOutPanel } from './outpanel.js';
import { icon } from './icons.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const folded = new Set((() => { try { return JSON.parse(localStorage.getItem('u2c.cut.folded')) || []; } catch { return []; } })());
const saveFolded = () => { try { localStorage.setItem('u2c.cut.folded', JSON.stringify([...folded])); } catch {} };
/** A foldable block with a triangle; `reset` adds a Reset button to its header. */
function section(title, note = '', reset = null, closed = false) {
  // `closed` sections start folded: the stored set then holds the ones the user opened
  const key = closed ? '+' + title : title, isFolded = () => (closed ? !folded.has(key) : folded.has(key));
  const el = h(`<div class="sec${isFolded() ? ' folded' : ''}" data-sec="${title}"><h3><button class="fold" aria-expanded="${!isFolded()}">${title}</button><small>${note}</small></h3></div>`);
  const b = el.querySelector('.fold');
  b.onclick = () => { folded.has(key) ? folded.delete(key) : folded.add(key); saveFolded(); el.classList.toggle('folded', isFolded()); b.setAttribute('aria-expanded', !isFolded()); };
  if (reset) { const r = h(`<button class="reset" title="Reset ${title}" aria-label="Reset ${title}">Reset</button>`); r.onclick = reset; el.firstElementChild.append(r); }
  return el;
}
// the jump row above the properties: each tab shows its groups only
const TABS = [['look', 'Look'], ['camera', 'Camera'], ['text', 'Text'], ['colour', 'Colour'], ['layers', 'Layers'], ['audio', 'Audio'], ['export', 'Export'], ['project', 'Project'], ['all', 'All']];
const TAB_OF = { Look: 'look', Intro: 'look', Covers: 'look', Sequence: 'look', Markers: 'look', Camera: 'camera', Text: 'text', Words: 'text', Titles: 'text', Colours: 'colour', Colour: 'colour', Layers: 'layers', Audio: 'audio', Export: 'export', Presets: 'look', Voice: 'audio', 'Video layer': 'layers', Metadata: 'project', 'Post text': 'project', Batch: 'project', Files: 'project', History: 'project' };
const COLOURS = [['#ffffff', 'White'], ['#ffe14d', 'Yellow'], ['#e8473f', 'Red'], ['#101010', 'Black']];

export function createPanels(app) {
  const S = app.S;
  /** Properties changed while the playhead is elsewhere would be invisible: go to the selected item first. */
  function into() {
    const sel = [...S.p.clips, ...S.p.texts].filter((c) => S.sel.has(c.id));
    if (sel.length && !sel.some((c) => S.playhead >= c.at - 1e-6 && S.playhead < c.at + c.len - 1e-6)) app.seek(sel[0].at + Math.min(sel[0].len / 2, 0.6));
  }

  // ---- controls
  /** Adobe-style "hot text": drag sideways to change, click to type. */
  function hot(label, value, { min = -1e9, max = 1e9, step = 1, digits = 0, unit = '', live = true, set }) {
    const row = h(`<div class="prop"><label>${label}</label><button class="hot" aria-label="${label}">${value.toFixed(digits)}${unit}</button></div>`), b = row.lastElementChild;
    const clamp = (v) => Math.max(min, Math.min(max, v));
    let d = null;
    b.addEventListener('pointerdown', (e) => { d = { x: e.clientX, v: value, moved: false }; b.setPointerCapture(e.pointerId); });
    b.addEventListener('pointermove', (e) => { if (!d) return; const dx = e.clientX - d.x; if (!d.moved && Math.abs(dx) < 3) return; if (!d.moved) { into(); app.begin(); } d.moved = true; value = clamp(d.v + Math.round(dx / 3) * step * (e.shiftKey ? 10 : 1)); b.textContent = value.toFixed(digits) + unit; if (live) { set(value); app.draw(); } });
    const release = () => { if (!d) return false; const moved = d.moved; d = null; if (moved) { if (!live) set(value); app.commit(); } return !moved; };
    b.addEventListener('pointerup', () => { if (release()) type(); });
    b.addEventListener('pointercancel', release);
    b.addEventListener('keydown', (e) => { const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (e.key === 'Enter') { e.preventDefault(); type(); } else if (k) { e.preventDefault(); e.stopPropagation(); into(); app.begin(); set(clamp(value + k * step)); app.commit(); } });
    function type() { const i = h(`<input class="field" value="${value.toFixed(digits)}">`); b.replaceWith(i); i.focus(); i.select(); const done = () => { const v = parseFloat(i.value); if (isFinite(v) && v !== value) { into(); app.begin(); set(clamp(v)); app.commit(); } else app.changed(); }; i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = value; i.blur(); } }); i.addEventListener('blur', done); }
    return row;
  }
  /** Buttons up to four choices, a drop-down beyond. */
  function seg(label, value, options, set) {
    if (options.length > 4) {
      const row = h(`<div class="prop"><label>${label}</label><select aria-label="${label}">${options.map(([v, name]) => `<option value="${v}"${v === value ? ' selected' : ''}>${name}</option>`).join('')}</select></div>`);
      row.lastElementChild.onchange = (e) => { const v = options[e.target.selectedIndex][0]; e.target.blur(); into(); app.begin(); set(v); app.commit(); };
      return row;
    }
    const row = h(`<div class="prop"><label>${label}</label><div class="seg" role="group" aria-label="${label}"></div></div>`);
    for (const [v, name] of options) { const b = h(`<button aria-pressed="${v === value}">${name}</button>`); b.onclick = () => { into(); app.begin(); set(v); app.commit(); }; row.lastElementChild.appendChild(b); }
    return row;
  }
  const button = (label, fn, cls = '') => { const b = h(`<button class="btn small ${cls}">${label}</button>`); b.onclick = fn; return b; };
  const row = (...kids) => { const r = h('<div class="row"></div>'); r.append(...kids); return r; };
  const filePick = (label, accept, fn) => { const l = h(`<label class="btn small">${label}<input type="file" accept="${accept}" hidden></label>`); l.firstElementChild.onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) Promise.resolve(fn(f)).catch((err) => app.status(err.message)); }; return l; };

  // tap tempo, as in the studio: four taps or more, three seconds of silence starts again
  let taps = [];
  function tapButton() {
    const b = button('Tap', () => {
      const n = performance.now(); taps = taps.filter((x) => n - x < 3000); taps.push(n);
      if (taps.length >= 4) app.setBpm(Math.round(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)) * 2) / 2);
      else app.status(`Keep tapping the beat: ${taps.length} of 4`);
    });
    b.title = 'Tap the tempo (four taps or more)'; return b;
  }

  // ---- project bin
  function beatcard() {
    const box = $('#beatcard'), tr = S.track, drops = dropStarts(tr.song).length; box.innerHTML = '';
    box.append(h(`<b title="${esc(S.beat?.name || '')}">${esc(S.beat ? S.beat.name : 'Demo beat (synthesised)')}</b>`), h(`<div class="meta">${esc(app.key())} · ${timecode(tr.duration).slice(0, 5)} · ${drops} drop${drops === 1 ? '' : 's'} · bars ${S.p.startBar + 1}–${S.p.startBar + S.p.bars}</div>`));
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 26; const g = cv.getContext('2d'), P = tr.peaks;
    const paint = (a, b) => { g.clearRect(0, 0, 320, 26); for (let x = 0; x < 320; x++) { const c = Math.floor(x / 320 * P.cols), v = Math.max(P.max[c], -P.min[c]); g.fillStyle = x / 320 >= a && x / 320 < b ? '#ffffffd9' : '#ffffff33'; g.fillRect(x, 13 - v * 12, 1, v * 24); } };
    paint(app.startSec() / tr.duration, (app.startSec() + app.dur()) / tr.duration);
    cv.title = 'Click to move the section, drag to choose its length'; cv.style.cursor = 'pointer';
    const barAt = (e) => { const t = Math.max(0, Math.min(1, e.offsetX / cv.clientWidth)) * tr.duration, next = tr.bars.findIndex((q) => q > t); return next < 0 ? tr.bars.length - 1 : Math.max(0, next - 1); };
    let pick = null;
    cv.onpointerdown = (e) => { pick = { a: barAt(e), b: barAt(e), x: e.offsetX }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => { if (!pick || Math.abs(e.offsetX - pick.x) < 4) return; pick.drag = true; pick.b = barAt(e); paint(tr.bars[Math.min(pick.a, pick.b)] / tr.duration, (tr.bars[Math.max(pick.a, pick.b)] + tr.barDur) / tr.duration); };
    cv.onpointerup = () => { if (!pick) return; const p = pick; pick = null; if (p.drag) setSection(Math.min(p.a, p.b), Math.abs(p.b - p.a) + 1, false, true); else setSection(p.a, S.p.bars, false, true); };
    const bpm = hot('BPM', tr.bpm, { min: 40, max: 250, step: 0.5, digits: 1, live: false, set: (v) => app.setBpm(v) });
    const key = h(`<label class="keyf">Key <input class="field" aria-label="Key" spellcheck="false" value="${esc(app.key())}"></label>`);
    key.lastElementChild.onchange = (e) => { e.target.blur(); app.setKey(e.target.value); };
    key.lastElementChild.onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
    const nudge = (label, title, sec) => { const b = button(label, () => app.nudgeT0(sec)); b.title = title; b.setAttribute('aria-label', title); return b; };
    box.append(cv, row(bpm, button('÷2', () => app.setBpm(tr.bpm / 2)), button('×2', () => app.setBpm(tr.bpm * 2)), tapButton(), key),
      row(h('<span class="mut">Bar 1</span>'), nudge('◂ beat', 'Bar 1 one beat earlier', -tr.spb), nudge('beat ▸', 'Bar 1 one beat later', tr.spb), nudge('−10 ms', 'Bar 1 10 ms earlier', -0.01), nudge('+10 ms', 'Bar 1 10 ms later', 0.01)),
      row(filePick('Replace beat', 'audio/*', (f) => app.setBeat(f))));
  }
  /** `keep` leaves every cut at the same place in the song (in / out points); otherwise the edit travels with the section. */
  app.lengths = () => [...new Set([2, 4, 8, 16, 32, S.p.bars])].filter((n) => n <= S.track.bars.length).sort((a, b) => a - b);
  function setSection(startBar, bars, keep = false, hand = startBar !== S.p.startBar || keep) {
    const n = S.track.bars.length; bars = Math.max(1, Math.min(bars, n)); startBar = Math.max(0, Math.min(startBar, n - bars));
    const shift = keep ? (startBar - S.p.startBar) * 4 : 0;
    const whole = S.p.clips.filter((c) => String(c.src).startsWith('look:') && c.at < 1e-6 && c.len >= app.total() - 1e-6).map((c) => c.id);
    app.begin(); S.p.startBar = startBar; S.p.bars = bars; if (hand != null) S.p.hand = hand;
    if (!S.edited) { S.p = app.templated(S.p.template); startBar = S.p.startBar; }
    else {
      if (shift) for (const list of [S.p.clips, S.p.texts]) for (const c of list) {
        const at = c.at - shift;
        if (at < 0) { c.len += at; if (app.mediaById(c.src)?.kind === 'video') c.in -= at * app.spb() * c.speed; c.at = 0; } else c.at = at;
      }
      for (const c of S.p.clips) if (whole.includes(c.id)) c.len = bars * 4;
      S.p.clips = S.p.clips.filter((c) => c.len > 0.1); S.p.texts = S.p.texts.filter((c) => c.len > 0.1); app.clampToSection(S.p);
    }
    app.thumbsDirty = true; app.seek(Math.min(S.playhead - shift, bars * 4 - 1)); app.commit(); app.timeline.fit();
  }
  app.setSection = setSection;
  const ui = { section, seg, hot, row, button, filePick }, out = createOutPanel(app, ui);
  const lookPanel = createLookPanel(app, { ...ui, out }), cueInsp = createCueInspector(app);
  let ptab = 'all';
  /** The sticky tab row, and only the groups of the chosen tab. */
  function tabs(box) {
    const bar = h(`<nav class="ptabs" aria-label="Property groups">${TABS.map(([id, n]) => `<button data-ptab="${id}" aria-pressed="${id === ptab}">${n}</button>`).join('')}</nav>`);
    const show = () => box.querySelectorAll(':scope > .sec, :scope > .hint, :scope > .row').forEach((el) => { el.hidden = ptab !== 'all' && TAB_OF[el.dataset.sec] !== ptab; });
    bar.querySelectorAll('button').forEach((b) => (b.onclick = () => {
      ptab = b.dataset.ptab;
      // a group you jump to opens; "All" leaves each one as you left it
      for (const t of Object.keys(TAB_OF)) if (ptab !== 'all' && TAB_OF[t] === ptab) { folded.delete(t); if (t === 'Words') folded.add('+' + t); }
      saveFolded(); document.activeElement?.blur(); render(); box.scrollTop = 0;
    }));
    box.prepend(bar); show();
  }
  let binKey = null;
  function bin() {
    const k = S.media.map((m) => m.id).join(); if (k === binKey) return; binKey = k;
    const box = $('#bin'); box.innerHTML = '';
    if (!S.media.length) { const e = h('<div class="empty">Drop footage or photos here.<br>They are cut to the beat as soon as they land.<div style="margin-top:8px"><label class="btn small" for="pick">Choose files</label></div></div>'); box.append(e); return; }
    for (const m of S.media) {
      const el = h(`<div class="asset" draggable="true" tabindex="0" title="${esc(m.name)}: drag to the timeline, or double-click to add at the playhead"><img src="${m.thumb}" alt="" draggable="false"><button class="x" aria-label="Remove ${esc(m.name)}">${icon('close')}</button><span><b>${esc(m.name)}</b><i>${m.kind === 'video' ? timecode(m.dur).slice(0, 5) : 'photo'}</i></span></div>`);
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/u2c-media', m.id); e.dataTransfer.effectAllowed = 'copy'; });
      const add = () => app.timeline.addMedia(m.id, 'V1', Math.floor(S.playhead));
      el.addEventListener('dblclick', add); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Delete') { e.preventDefault(); app.removeMedia(m.id); } });
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [['Add at playhead', add, 'Enter'], ['Add on V2', () => app.timeline.addMedia(m.id, 'V2', Math.floor(S.playhead))], null, ['Remove from project', () => app.removeMedia(m.id), 'Del']]); });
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
    const k = [S.media.map((m) => m.id), S.p.startBar, S.p.bars, S.p.hand, S.p.seed, S.p.title, app.key(), S.track.bpm, S.track.t0, S.p.aspect, JSON.stringify([S.p.copy, S.p.lk, S.p.texts.filter((t) => t.own)])].join('|');
    if ($('[data-pane=templates]').hidden || (k === thumbKey && !app.thumbsDirty)) return;
    thumbKey = k; clearTimeout(thumbT);
    thumbT = setTimeout(() => app.drawThumbs([...cards].map(([id, b]) => [id, b.firstElementChild])), 250);
  }
  $('#shuffle').onclick = () => app.applyTemplate(S.p.template, S.p.seed + 1);
  $('#exportAll').onclick = () => {
    const dlg = $('#dlg');
    dlg.innerHTML = `<h2>Export several templates</h2><p class="hint">Same footage, same section, one video each.</p><label><input type="checkbox" value="">The timeline as it is now</label>${TEMPLATES.filter((t) => t.look || S.media.length).map((t) => `<label><input type="checkbox" value="${t.id}"${!t.look ? ' checked' : ''}>${t.name}</label>`).join('')}<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" value="x">Cancel</button><button class="btn primary" id="go">Export</button></div>`;
    dlg.querySelector('[value=x]').onclick = () => dlg.close();
    dlg.querySelector('#go').onclick = () => { const ids = [...dlg.querySelectorAll('input:checked')].map((i) => i.value || null); dlg.close(); if (ids.length) app.exportTemplates(ids); };
    dlg.showModal();
  };

  // ---- properties
  function props() {
    const box = $('#props'); if (box.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
    const top = box.scrollTop;
    app.extras?.park();
    // the Keys view edits keys, so Properties is the studio's inspector
    if (app.keys?.on) { if (!box.contains(app.keys.insp)) { box.innerHTML = ''; box.append(app.keys.insp); } app.sx.inspector.show(); box.scrollTop = top; return; }
    box.innerHTML = '';
    if (cueInsp.active()) { cueInsp.render(box); box.scrollTop = top; return; }
    const lookId = lookPanel.active(), one = lookId && S.p.clips.filter((c) => S.sel.has(c.id));
    if (lookId) {
      if (one.length) box.append(row(button('Delete clip', () => app.timeline.remove(false))));
      lookPanel.render(box, lookId);
      if (!one.length) sequenceProps(box);
      app.extras?.render(box, section, lookId);
      tabs(box);
      box.scrollTop = top; return;
    }
    const clips = S.p.clips.filter((c) => S.sel.has(c.id)), text = S.p.texts.find((t) => S.sel.has(t.id));
    if (clips.length) clipProps(box, clips);
    else if (text) textProps(box, text);
    else { sequenceProps(box); out.audio(box); out.exportSection(box); app.extras?.render(box, section, null); tabs(box); }
    box.scrollTop = top;
  }
  function clipProps(box, clips) {
    const c = clips[0], m = app.mediaById(c.src), all = (fn) => (v) => S.p.clips.filter((q) => S.sel.has(q.id)).forEach((q) => fn(q, v));
    const name = m ? m.name : 'U2C ' + String(c.src).slice(5).toUpperCase();
    const motion = section('Motion', clips.length > 1 ? `${clips.length} clips` : esc(name), m ? () => { into(); app.edit(() => all((q) => Object.assign(q, { scale: 1, x: 0, y: 0, fit: 'cover', region: 'full', punch: false, mono: false, dim: 0, push: true }))()); } : null);
    if (m) motion.append(
      hot('Scale', c.scale * 100, { min: 20, max: 500, unit: ' %', set: all((q, v) => (q.scale = v / 100)) }),
      hot('Position X', c.x * 100, { min: -100, max: 100, set: all((q, v) => (q.x = v / 100)) }),
      hot('Position Y', c.y * 100, { min: -100, max: 100, set: all((q, v) => (q.y = v / 100)) }),
      seg('Fit', c.fit, [['cover', 'Fill'], ['contain', 'Fit']], all((q, v) => (q.fit = v))),
      seg('Layout', c.region, [['full', 'Full'], ['top', 'Top'], ['bottom', 'Bottom'], ['upper', 'Upper'], ['card', 'Card'], ['backdrop', 'Blur']], all((q, v) => (q.region = v))),
      seg('Beat punch', c.punch, [[false, 'Off'], [true, 'On']], all((q, v) => (q.punch = v))),
      ...(m.kind === 'image' ? [seg('Photo push', c.push !== false, [[true, 'On'], [false, 'Off']], all((q, v) => (q.push = v)))] : []),
      seg('Black & white', c.mono, [[false, 'Off'], [true, 'On']], all((q, v) => (q.mono = v))),
      hot('Darken', (c.dim || 0) * 100, { min: 0, max: 100, unit: ' %', set: all((q, v) => (q.dim = v / 100)) }));
    box.append(motion);
    if (m && m.kind === 'video') {
      const time = section('Footage', `${timecode(m.dur).slice(0, 5)} long`, () => { into(); app.edit(() => all((q) => Object.assign(q, { speed: 1, volume: 0 }))()); });
      time.append(hot('Starts at', c.in, { min: 0, max: Math.max(c.in, m.dur - c.len * app.spb() * c.speed), step: 0.1, digits: 2, unit: ' s', set: (v) => (c.in = v) }),
        hot('Speed', c.speed * 100, { min: 25, max: 400, step: 5, unit: ' %', set: all((q, v) => (q.speed = v / 100)) }),
        hot('Sound', c.volume * 100, { min: 0, max: 200, step: 5, unit: ' %', set: all((q, v) => (q.volume = v / 100)) }),
        h('<p class="hint">Sound is off by default so the beat stays clean. Turn it up when someone talks.</p>'));
      box.append(time);
    }
    box.append(row(button('Delete', () => app.timeline.remove(false))));
  }
  function textProps(box, t) {
    if (t.kind) { // the progress bar and the beat dots: they follow the grid, only their place and size are yours
      const sec = section(t.kind === 'bar' ? 'Progress bar' : 'Beat dots', 'follows the beat', t.def ? () => { into(); app.edit(() => Object.assign(t, { size: t.def.size, y: t.def.y })); } : null);
      sec.append(hot('Size', t.size, { min: 8, max: 120, set: (v) => (t.size = v) }), hot('Position Y', t.y * 100, { min: 0, max: 100, set: (v) => (t.y = v / 100) }));
      box.append(sec, row(button('Delete', () => app.timeline.remove(false))));
      return;
    }
    const sec = section('Title', 'on screen text', () => { into(); app.edit(() => Object.assign(t, { style: 'box', size: 64, x: 0.5, y: 0.22, upper: true, color: '#ffffff', ...t.def, align: t.def?.align || 'center' })); });
    const area = h(`<textarea class="field" rows="2" aria-label="Title text">${esc(t.text)}</textarea>`);
    area.addEventListener('focus', () => { into(); app.begin(); });
    area.addEventListener('input', () => { app.setText(S.p, t, area.value); app.draw(); app.timeline.render(); });
    area.addEventListener('blur', () => { app.settleText(S.p, t); app.commit(); });
    sec.append(area,
      seg('Style', t.style, [['box', 'Box'], ['pill', 'Pill'], ['outline', 'Outline'], ['clean', 'Clean'], ['native', 'Native'], ['editorial', 'Editorial'], ['hand', 'Hand']], (v) => (t.style = v)),
      seg('Align', t.align || 'center', [['left', 'Left'], ['center', 'Centre']], (v) => (t.align = v)),
      hot('Size', t.size, { min: 16, max: 260, set: (v) => (t.size = v) }),
      hot('Position X', t.x * 100, { min: 0, max: 100, set: (v) => (t.x = v / 100) }),
      hot('Position Y', t.y * 100, { min: 0, max: 100, set: (v) => (t.y = v / 100) }),
      seg('Capitals', t.upper, [[true, 'On'], [false, 'Off']], (v) => (t.upper = v)),
      seg('Colour', t.color, COLOURS, (v) => (t.color = v)));
    if (/\{(bar|bars|left|beat)\}/.test(t.text)) sec.append(h('<p class="hint">{bar}, {bars}, {left} and {beat} count along with the beat.</p>'));
    box.append(sec, row(button('Delete', () => app.timeline.remove(false))));
  }
  function sequenceProps(box) {
    const p = S.p;
    const s = section('Sequence', `${ASPECTS[p.aspect].W}×${ASPECTS[p.aspect].H} · 30 fps`, () => { app.begin(); S.p.aspect = '916'; jump(); });
    s.append(seg('Format', p.aspect, [['916', '9:16'], ['45', '4:5'], ['169', '16:9']], (v) => (S.p.aspect = v)));
    const lengths = [2, 4, 8, 16, 32].filter((n) => n <= S.track.bars.length).map((n) => [n, `${n} bars`]);
    const len = seg('Length', p.bars, lengths, () => {});
    const pick = len.querySelector('select');
    if (pick) pick.onchange = () => { const n = lengths[pick.selectedIndex][0]; pick.blur(); setSection(S.p.startBar, n, false, null); };
    else len.querySelectorAll('button').forEach((b) => (b.onclick = () => setSection(S.p.startBar, parseInt(b.textContent, 10), false, null)));
    s.append(len,
      hot('First bar', p.startBar + 1, { min: 1, max: S.track.bars.length - p.bars + 1, live: false, set: (v) => setSection(Math.round(v) - 1, S.p.bars, false, true) }),
      row(button('Jump to the drop', jump), button('Add title', () => app.addTitle())));
    const words = section('Titles', 'kept across templates', () => app.edit((q) => { q.copy = {}; for (const t of q.texts) if (t.ck) t.text = t.orig; }));
    // one field for every title this template has, named for what it is
    const found = new Map();
    for (const t of [...p.texts].sort((a, b) => a.at - b.at)) if (t.ck && !found.has(t.ck)) found.set(t.ck, t);
    const order = Object.keys(ROLE_NAMES), many = (role) => [...found.values()].filter((t) => t.role === role).length > 1;
    for (const [k, t] of [...found].sort((a, b) => order.indexOf(a[1].role) - order.indexOf(b[1].role))) {
      const label = ROLE_NAMES[t.role] + (many(t.role) ? ` ${k.slice(t.role.length) || 1}` : ''), r = h(`<div class="prop"><label>${label}</label><input class="field" aria-label="${label}" value="${esc(t.text)}"></div>`);
      r.lastElementChild.onchange = (e) => { e.target.blur(); app.setCopy(k, e.target.value); };
      r.lastElementChild.onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
      words.append(r);
    }
    if (!found.size) words.append(h('<p class="hint">This template has no titles of its own.</p>'));
    const c = section('Colour', 'whole sequence', () => app.edit((q) => { q.grade = { bright: 1, contrast: 1, sat: 1 }; }));
    for (const [k, label] of [['bright', 'Exposure'], ['contrast', 'Contrast'], ['sat', 'Saturation']]) c.append(hot(label, p.grade[k] * 100, { min: 0, max: 200, unit: ' %', set: (v) => (S.p.grade[k] = v / 100) }));
    box.append(s, words, c); out.markers(box); box.append(h('<p class="hint">Select a clip or a title to edit it. Drag it in the picture to move it, drag a corner to resize, double-click a title to type.</p>'));
  }
  /** Back to the automatic place: the template's lead before the drop. */
  function jump() {
    const d = app.placed({ ...S.p, hand: false });
    setSection(d.startBar, d.bars, false, false);
  }

  // ---- captions
  let busy = '', tap = null, pasted = '', model = 'onnx-community/whisper-base_timestamped', language = 'en', capSource = 'beat';
  const setCaptions = (lines) => app.edit((p) => { p.captions = lines; p.capStyle.on = true; });
  // pasted lyrics: a bar a line, half a bar when that is what it takes to fit the section
  let overflow = null;
  const lineIds = () => S.p.captions.map((l) => l.id).join();
  function placeLyrics(first) {
    const n = pasted.split(/\n+/).filter((l) => l.trim()).length, room = S.p.bars - first, beats = n <= room ? 4 : 2;
    setCaptions(fromText(pasted, app.startSec() + first * 4 * app.spb(), app.spb(), beats, S.p.capStyle.words));
    const past = Math.max(0, n - room * 4 / beats);
    overflow = past ? { ids: lineIds(), n, past, first } : null;
    captions();
    app.status(past ? `${past} of ${n} lines run past the end of the section.` : `${n} line${n === 1 ? '' : 's'} placed from bar ${first + 1}, ${beats === 4 ? 'one bar' : 'half a bar'} each.`);
  }
  /** The next section length that holds them all, else the longest there is. */
  const longer = () => {
    const can = [2, 4, 8, 16, 32].filter((k) => k > S.p.bars && k <= S.track.bars.length);
    return can.find((k) => (k - overflow.first) * 2 >= overflow.n) || can.pop();
  };
  function lengthen(bars) {
    const bare = (p) => JSON.stringify([p.clips, p.texts], (k, v) => (['id', 'def', 'ck', 'orig', 'ref'].includes(k) ? undefined : v));
    const untouched = bare(S.p) === bare(app.templated(S.p.template)), end = app.total(), { first } = overflow;
    setSection(S.p.startBar, bars, false, null);
    // cuts nobody changed are rebuilt for the longer section; edited ones have their last clips run on to the new end
    app.edit((p) => {
      if (untouched) return Object.assign(p, app.templated(p.template));
      for (const c of [...p.clips, ...p.texts]) if (c.at + c.len >= end - 1e-6) c.len = app.total() - c.at;
    });
    placeLyrics(first);
  }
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
  // A timed lyric file is read in song time; one that starts at 00:00 for this clip only (what Export .srt writes) is moved to the section.
  async function importLyrics(f) {
    const t = await f.text(), lines = /\.lrc$/i.test(f.name) ? fromLrc(t) : fromSrt(t);
    if (!lines.length) throw new Error(`No timed lines in ${f.name}.`);
    const from = app.startSec(), to = from + app.dur();
    const relative = !lines.some((l) => l.e > from && l.s < to) && lines.every((l) => l.e <= app.dur() + 1);
    if (relative) for (const l of lines) { l.s += from; l.e += from; for (const w of l.words) { w.s += from; w.e += from; } }
    setCaptions(lines); showTab('right', 'captions');
    app.status(`${lines.length} caption lines from ${f.name}${relative ? ', placed from the start of the section' : ''}.`);
  }
  function captions() {
    const box = $('#captions'); if (box.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')) return;
    const top = box.scrollTop, p = S.p, cs = p.capStyle; box.innerHTML = '';

    const auto = section('Transcribe', 'runs on this computer');
    const sel = (value, opts, set, label) => { const s = h(`<div class="prop"><label>${label}</label><select aria-label="${label}">${opts.map(([v, n]) => `<option value="${v}"${v === value ? ' selected' : ''}>${n}</option>`).join('')}</select></div>`); s.lastElementChild.onchange = (e) => set(e.target.value); return s; };
    auto.append(sel(capSource, [['beat', 'The beat / song file'], ['vocal', 'A vocal file'], ['clip', 'The selected clip']], (v) => { capSource = v; document.activeElement.blur(); captions(); }, 'Listen to'));
    if (capSource === 'vocal') auto.append(row(filePick(S.vocal ? 'Replace vocal' : 'Add vocal file', 'audio/*', (f) => app.setVocal(f)), h(`<span class="hint">${esc(S.vocal?.name || '')}</span>`)));
    if (capSource === 'vocal' && S.vocal) auto.append(row(button('Remove vocal', () => app.removeVocal())), hot('Vocal starts', S.vocal.offset, { step: 0.05, digits: 2, unit: ' s', set: (v) => { S.vocal.offset = v; app.persistFiles(); } }));
    auto.append(sel(language, [['en', 'English'], ['fr', 'French'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['de', 'German'], ['it', 'Italian'], ['nl', 'Dutch'], ['ar', 'Arabic']], (v) => (language = v), 'Language'),
      sel(model, [['onnx-community/whisper-base_timestamped', 'Fast'], ['onnx-community/whisper-small_timestamped', 'Better, bigger download']], (v) => (model = v), 'Accuracy'));
    const go = button(busy ? 'Working…' : 'Transcribe', async () => { busy = 'Preparing…'; document.activeElement.blur(); captions(); try { await runTranscribe(); app.status('Captions are on the timeline. Fix any words below.'); } catch (e) { app.status('Transcription: ' + e.message); app.lastError = e.message; } busy = ''; captions(); }, 'primary');
    go.disabled = !!busy; auto.append(row(go), h(`<p class="hint" id="capBusy" role="status">${esc(busy)}</p>`));

    const own = section('Your own lyrics', 'one line each');
    const area = h(`<textarea class="field" rows="4" placeholder="Paste lyrics here" aria-label="Lyrics">${esc(pasted)}</textarea>`);
    area.oninput = () => (pasted = area.value);
    own.append(area, row(
      button('Place on bars', () => { if (pasted.trim()) { document.activeElement?.blur(); placeLyrics(0); } }),
      button('From playhead', () => { if (pasted.trim()) { document.activeElement?.blur(); placeLyrics(Math.floor(S.playhead / 4)); } }),
      button(tap ? `Tap line ${tap.i + 1} of ${tap.lines.length}` : 'Tap to time', () => tapLine(), tap ? 'primary' : ''),
      filePick('Import .srt / .lrc', '.srt,.lrc,.vtt', importLyrics)));
    if (overflow && overflow.ids === lineIds()) {
      const k = longer();
      own.append(h(`<p class="hint warn" role="status">${overflow.past} of ${overflow.n} lines run past the end of the section.${k ? '' : ' The section cannot get longer.'}</p>`));
      if (k) own.append(row(button(`Lengthen to ${k} bars`, () => lengthen(k), 'primary')));
    }
    if (tap) own.append(h('<p class="hint">Press the button (or Enter) when each line starts. Esc cancels.</p>'), h(`<p class="hint">Next: ${esc(tap.lines[tap.i])}</p>`));

    const style = section('Caption style', '', () => app.edit((q) => { q.capStyle = { preset: 'highlight', y: 0.68, size: 64, upper: true, offset: 0, words: 4, on: true }; q.captions = groupWords(q.captions.flatMap((l) => l.words), 4); }));
    style.append(seg('Show', cs.on, [[true, 'On'], [false, 'Off']], (v) => (S.p.capStyle.on = v)),
      seg('Style', cs.preset, [['highlight', 'Highlight'], ['karaoke', 'Karaoke'], ['single', 'One word'], ['plain', 'Subtitle']], (v) => (S.p.capStyle.preset = v)),
      hot('Size', cs.size, { min: 20, max: 180, set: (v) => (S.p.capStyle.size = v) }),
      hot('Position Y', cs.y * 100, { min: 10, max: 90, set: (v) => (S.p.capStyle.y = v / 100) }),
      hot('Words a line', cs.words, { min: 1, max: 8, set: (v) => { S.p.capStyle.words = Math.round(v); S.p.captions = groupWords(S.p.captions.flatMap((l) => l.words), Math.round(v)); } }),
      hot('Sync offset', cs.offset, { min: -5, max: 5, step: 0.02, digits: 2, unit: ' s', set: (v) => (S.p.capStyle.offset = v) }),
      seg('Capitals', cs.upper, [[true, 'On'], [false, 'Off']], (v) => (S.p.capStyle.upper = v)),
      seg('Accent', cs.accent || '', [['', 'Style default'], ['#ffe14d', 'Yellow'], ['#e8473f', 'Red'], ['#3fbf6a', 'Green'], ['#ffffff', 'White']], (v) => { S.p.capStyle.accent = v || undefined; S.p.capStyle.userAccent = !!v; }));

    const list = section('Lines', String(p.captions.length));
    for (const l of p.captions) {
      const r = h(`<div class="capline" data-line="${l.id}"><button title="Go to this line">${timecode(Math.max(0, l.s + cs.offset - app.startSec())).slice(0, 5)}</button><input class="field" value="${esc(l.words.map((w) => w.w).join(' '))}" aria-label="Caption line"><button aria-label="Delete line">${icon('close')}</button></div>`);
      const [go2, input, del] = r.children;
      go2.onclick = () => app.seek((l.s + cs.offset - app.startSec()) / app.spb() + 0.01);
      input.onkeydown = (e) => { if (e.key === 'Enter' && !tap) input.blur(); };
      input.onchange = () => { app.edit(() => { const n = input.value.trim().split(/\s+/).filter(Boolean); l.words = n.length === l.words.length ? l.words.map((w, i) => ({ ...w, w: n[i] })) : spread(input.value, l.s, l.e); if (!l.words.length) S.p.captions = S.p.captions.filter((q) => q !== l); }); };
      del.onclick = () => app.edit((q) => { q.captions = q.captions.filter((x) => x.id !== l.id); });
      list.append(r);
    }
    if (p.captions.length) list.append(row(button('Export .srt', () => saveFile(new Blob([toSrt(p.captions, cs.offset - app.startSec(), app.dur())], { type: 'text/plain' }), slug(p.title) + '.srt')), button('Clear all', () => setCaptions([]))));
    else list.append(h('<p class="hint">No captions yet.</p>'));
    list.append(row(button('Add line at playhead', () => {
      const s = app.startSec() + S.playhead * app.spb() - cs.offset, words = spread('new line', s, s + 2 * app.spb()), id = uid('k');
      setCaptions([...S.p.captions, { id, s, e: words[words.length - 1].e, words }].sort((a, b) => a.s - b.s));
      const i = box.querySelector(`[data-line="${id}"] input`); if (i) { i.focus(); i.select(); }
    })));
    box.append(auto, own, style, list);
    box.scrollTop = top;
  }
  function tapLine() {
    if (!tap) {
      const lines = pasted.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return app.status('Paste your lyrics first, one line each.');
      tap = { lines, i: 0, at: [] }; app.seek(0); if (!app.clock.playing) app.toggle();
      app.status('Listen, then press Enter as each line starts.');
    } else { if (!app.clock.playing) return; tap.at.push(app.startSec() + app.clock.time()); tap.i++; }
    if (tap.i >= tap.lines.length) {
      const bar = 4 * app.spb(), t = tap; tap = null; if (app.clock.playing) app.toggle();
      setCaptions(t.lines.map((l, i) => { const s = t.at[i], e = i + 1 < t.at.length ? Math.max(s + 0.3, t.at[i + 1] - 0.02) : s + bar; const words = spread(l, s, Math.min(e, s + bar * 2)); return { id: uid('k'), s, e: words[words.length - 1].e, words }; }));
    }
    document.activeElement?.blur(); captions();
  }
  addEventListener('keydown', (e) => {
    if (!tap) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); tapLine(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); tap = null; if (app.clock.playing) app.toggle(); captions(); app.status('Tap to time cancelled.'); }
  }, true);

  // ---- program monitor: drag to move, scroll to zoom
  const view = $('#view');
  const at = (e) => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  let md = null;
  const hitAt = (px, py) => [...S.hits].reverse().find((q) => px >= q.box[0] && px <= q.box[0] + q.box[2] && py >= q.box[1] && py <= q.box[1] + q.box[3]);
  const objOf = (hit) => (hit.kind === 'clip' ? S.p.clips.find((c) => c.id === hit.id) : hit.kind === 'text' ? S.p.texts.find((t) => t.id === hit.id) : S.p.capStyle);
  const isLook = (id) => String(S.p.clips.find((c) => c.id === id)?.src).startsWith('look:');
  /** The corner handle of the selected item under the pointer, if any. */
  function handleAt(px, py) {
    const hit = S.sel.size === 1 && !app.clock.playing && S.hits.find((q) => S.sel.has(q.id));
    if (!hit) return null;
    const r = 12 * view.width / view.getBoundingClientRect().width, c = app.handles(hit).findIndex(([x, y]) => Math.abs(x - px) <= r && Math.abs(y - py) <= r);
    return c < 0 ? null : { hit, corner: c };
  }
  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const [x, y] = at(e), px = x * view.width, py = y * view.height, grip = handleAt(px, py);
    if (grip) {
      const { hit } = grip, obj = objOf(hit), [bx, by, bw, bh] = hit.box;
      const cx = bx + bw / 2 + (hit.kind === 'clip' ? obj.x * bw : 0), cy = by + bh / 2 + (hit.kind === 'clip' ? obj.y * bh : 0);
      app.begin();
      md = { kind: 'size', obj, text: hit.kind === 'text', cx, cy, d: Math.max(20, Math.hypot(px - cx, py - cy)), from: hit.kind === 'clip' ? obj.scale : obj.size };
      view.setPointerCapture(e.pointerId); return;
    }
    const hit = hitAt(px, py);
    S.sel.clear(); if (!hit) return app.changed();
    app.begin();
    const obj = objOf(hit);
    if (hit.kind !== 'caption') { S.sel.add(hit.id); showTab('right', 'props'); } else showTab('right', 'captions');
    if (hit.kind === 'clip' && String(obj.src).startsWith('look:')) { app.commit(); return; } // a look is drawn full frame
    md = { kind: hit.kind, obj, x, y, ox: obj.x, oy: obj.y, box: hit.box };
    view.setPointerCapture(e.pointerId); app.panels.render(); app.timeline.render(); app.draw();
  });
  view.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (!md) { const g = handleAt(x * view.width, y * view.height), q = hitAt(x * view.width, y * view.height); view.style.cursor = g ? (g.corner === 1 || g.corner === 2 ? 'nesw-resize' : 'nwse-resize') : q && !isLook(q.id) ? 'move' : 'default'; return; }
    if (md.kind === 'size') {
      const k = Math.hypot(x * view.width - md.cx, y * view.height - md.cy) / md.d;
      if (md.text) md.obj.size = Math.round(Math.max(md.obj.kind ? 8 : 16, Math.min(md.obj.kind ? 120 : 260, md.from * k)));
      else md.obj.scale = Math.max(0.2, Math.min(5, md.from * k));
      return app.draw();
    }
    const dx = x - md.x, dy = y - md.y;
    if (md.kind === 'clip') { md.obj.x = md.ox + dx * view.width / md.box[2]; md.obj.y = md.oy + dy * view.height / md.box[3]; if (Math.abs(md.obj.x) < 0.02) md.obj.x = 0; if (Math.abs(md.obj.y) < 0.02) md.obj.y = 0; }
    else if (md.kind === 'text') { md.obj.x = md.obj.align !== 'left' && Math.abs(md.ox + dx - 0.5) < 0.015 ? 0.5 : md.ox + dx; md.obj.y = md.oy + dy; }
    else md.obj.y = Math.max(0.1, Math.min(0.9, md.oy + dy));
    app.draw();
  });
  const up = () => { if (md) { md = null; app.commit(); } };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  /** Double-click a title in the picture: type over it. Enter keeps, Escape puts it back. */
  view.addEventListener('dblclick', (e) => {
    const [x, y] = at(e), hit = hitAt(x * view.width, y * view.height), t = hit?.kind === 'text' && objOf(hit);
    if (!t || t.kind) return;
    if (app.clock.playing) app.toggle();
    const k = view.getBoundingClientRect().width / view.width, [bx, by, bw, bh] = hit.box, W = view.width * k;
    const w = Math.max(bw * k + 16, W * 0.6), left = Math.max(0, Math.min(W - w, (bx + bw / 2) * k - w / 2));
    const a = h(`<textarea class="inline" aria-label="Edit title on the picture" rows="1">${esc(t.text)}</textarea>`);
    Object.assign(a.style, { left: left + 'px', top: by * k - 4 + 'px', width: w + 'px', height: Math.max(34, bh * k + 8) + 'px', fontSize: Math.max(12, Math.min(34, t.size * k * Math.min(view.width, view.height) / 1080)) + 'px', textAlign: t.align === 'left' ? 'left' : 'center' });
    const before = JSON.stringify(S.p);
    app.begin(); $('#frame').append(a); a.focus(); a.select();
    app.editing = t.id; app.draw();
    let done = false;
    const close = (cancel) => {
      if (done) return; done = true; a.remove(); app.editing = null;
      if (cancel) { S.p = JSON.parse(before); app.commit(); } else { const q = S.p.texts.find((v) => v.id === t.id); if (q) app.settleText(S.p, q); app.commit(); }
      app.draw();
    };
    a.oninput = () => { const q = S.p.texts.find((v) => v.id === t.id); if (q) { app.setText(S.p, q, a.value); app.draw(); app.timeline.render(); } };
    a.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); close(false); } else if (ev.key === 'Escape') { ev.preventDefault(); close(true); } };
    a.onblur = () => close(false);
  });
  let wheelT = 0;
  view.addEventListener('wheel', (e) => {
    const c = S.p.clips.find((q) => S.sel.has(q.id)), t = !c && S.p.texts.find((q) => S.sel.has(q.id));
    if (!t && (!c || String(c.src).startsWith('look:'))) return;
    e.preventDefault(); into(); app.begin();
    const k = e.deltaY < 0 ? 1.04 : 0.96;
    if (c) c.scale = Math.max(0.2, Math.min(5, c.scale * k)); else t.size = Math.max(t.kind ? 8 : 16, Math.min(t.kind ? 120 : 260, Math.round(t.size * k)));
    app.draw(); clearTimeout(wheelT); wheelT = setTimeout(app.commit, 300);
  }, { passive: false });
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
    const move = (ev) => { const v = which === 'left' ? ev.clientX : which === 'right' ? innerWidth - ev.clientX : innerHeight - ev.clientY; sizes[which] = Math.round(Math.max(200, Math.min(which === 'bottom' ? innerHeight - 260 : Math.min(520, innerWidth * 0.34), v))); rootStyle.setProperty('--' + which, sizes[which] + 'px'); };
    const stop = () => { s.removeEventListener('pointermove', move); s.removeEventListener('pointerup', stop); try { localStorage.setItem('u2c.cut.sizes', JSON.stringify(sizes)); } catch {} };
    s.addEventListener('pointermove', move); s.addEventListener('pointerup', stop);
  }));

  function render() { if (!S.track) return; beatcard(); bin(); templates(); props(); captions(); $('#snapStep').value = String(S.p.snap); }
  let lastLine = null;
  function tick() { const t = app.startSec() + S.playhead * app.spb() - S.p.capStyle.offset, l = S.p.captions.find((q) => t >= q.s && t < q.e)?.id || null; if (l !== lastLine) { lastLine = l; document.querySelectorAll('.capline').forEach((r) => r.classList.toggle('on', r.dataset.line === l)); } }
  const unfold = (title) => { if (ptab !== 'all' && TAB_OF[title] !== ptab) ptab = 'all'; folded.delete(title); folded.add('+' + title); saveFolded(); document.activeElement?.blur(); render(); document.querySelector(`#props [data-sec="${title}"]`)?.scrollIntoView({ block: 'start' }); };
  return { render, tick, showTab, importLyrics, unfold, setLength: (n) => setSection(S.p.startBar, n, false, null), renderProps: props, lookId: () => lookPanel.active() || (S.p.clips.map((c) => /^look:(.*)/.exec(c.src)?.[1]).find(Boolean) ?? null) };
}
