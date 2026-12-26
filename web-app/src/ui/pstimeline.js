// PS / CapCut timeline (the "Layers" view of the timeline dock). One row per LAYER, same order and names as the Layers panel
// (it reads app.layers.model(); select, eye, lock and drag-to-reorder go through app.layers, so both stay in sync). Each row is a
// coloured duration bar (the layer's in / out: trim by dragging its ends, move by dragging the bar). A twirl-down triangle opens
// the property sub-rows (Position, Size, Style, element props) with a stopwatch (enables keyframes), diamonds, and < ◆ > buttons
// (jump to the previous / next keyframe, add / remove at the playhead).
// CapCut side: a MAIN track (the camera visits as clips with a filmstrip of the film in each), the audio waveform under it,
// magnetic snapping (clips, the playhead, beats, markers) with a toggle, a centred playhead while playing, ctrl-wheel / pinch zoom,
// a toolbar above the tracks (undo, redo, split, delete, duplicate, speed, transition) and a click on a clip opens its settings.
// Photoshop side: the bottom bar (first frame, frame back / forward, play, mute, split, transition, zoom slider, timecode) and the
// WORK AREA bar on the ruler (= the loop range the preview plays; drag its ends).
// Everything is written to the cue sheet through app.cues (win.<id>.x / y / w / h ..., keys on the 960-tick grid), one undo step
// each with a History name. Layer in / out = the layer's visible track (win.<id>.visible): intervals of "on". Split of a layer is a
// cosmetic cut (meta.cuts), so no open / close animation fires at the cut.
import { INTRO_S } from '../cues/generate.js';
import { VOICE_ATS, VOICE_DURS } from '../v8/tags.js';
import { SNAPS, snapBeat, newId, defaultEase, laneOf, PPQ } from '../cues/schema.js';
import { makeSurface } from '../engine/render.js';
import { ASPECTS } from '../v8/layout.js';
import { UFX_TYPES, isUfx } from '../v8/usereffects.js';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const tick = (b) => Math.round(b * PPQ) / PPQ;
const FPS = 30, ROW = 26, SUBH = 24, MAINH = 62, AUDH = 46, INTROH = 28, RULER = 24, MIN_LEN = 1 / 16, SNAP_PX = 7;
let HEAD = 184;   // width of the row headers; narrower on a phone (measure() keeps it in step with .ps-h)
const ic = (p, s = 14) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const I = {
  undo: '<path d="M5 3L2 6l3 3M2 6h7a4 4 0 010 7H6"/>', redo: '<path d="M11 3l3 3-3 3M14 6H7a4 4 0 000 7h3"/>',
  scissors: '<circle cx="4" cy="4" r="1.8"/><circle cx="4" cy="12" r="1.8"/><path d="M5.5 5l8 6.5M5.5 11l8-6.5"/>', trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
  dup: '<rect x="5.5" y="5.5" width="8" height="8" rx="1"/><path d="M10.5 5.5v-3h-8v8h3"/>', speed: '<path d="M2 11a6 6 0 1112 0M8 11l3-4"/>', trans: '<path d="M2 3v10M14 3v10M5 8h6M5 8l2-2M5 8l2 2M11 8L9 6M11 8l-2 2"/>',
  first: '<path d="M3 3v10M13 3L6 8l7 5z" fill="currentColor"/>', prev: '<path d="M12 3L5 8l7 5zM3 3v10" />', next: '<path d="M4 3l7 5-7 5zM13 3v10"/>', play: '<path d="M4 2.5l9 5.5-9 5.5z" fill="currentColor"/>', stop: '<rect x="3.5" y="3.5" width="9" height="9" rx="1" fill="currentColor"/>',
  mute: '<path d="M2 6h3l4-3v10L5 10H2zM11.5 5.5l3 5M14.5 5.5l-3 5"/>', vol: '<path d="M2 6h3l4-3v10L5 10H2zM11.5 5.5a3.5 3.5 0 010 5"/>', magnet: '<path d="M3 2v5a5 5 0 0010 0V2M3 4.5h2.5M10.5 4.5H13"/>', center: '<path d="M8 2v12M3 5l-1.5 3L3 11M13 5l1.5 3L13 11"/>',
  watch: '<circle cx="8" cy="9" r="4.8"/><path d="M8 6.5V9l1.8 1.2M6.5 2h3"/>', eye: '<path d="M1.5 8s2.3-4.2 6.5-4.2S14.5 8 14.5 8 12.2 12.2 8 12.2 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.7" fill="currentColor" stroke="none"/>',
  eyeOff: '<path d="M1.5 8s2.3-4.2 6.5-4.2S14.5 8 14.5 8 12.2 12.2 8 12.2 1.5 8 1.5 8z" opacity=".35"/><path d="M2.5 13.5l11-11"/>', lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>', unlock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1" opacity=".5"/><path d="M5.5 7V5a2.5 2.5 0 014.8-1" opacity=".5"/>',
};
const SUBS = {   // property sub-rows of a window layer
  win: (id) => [{ label: 'Position', paths: [`${id}.x`, `${id}.y`] }, { label: 'Size', paths: [`${id}.w`, `${id}.h`] }, { label: 'Style', paths: [`${id}.accent`] }],
};
const GROUP_CLASS = { Windows: 'g-win', Text: 'g-text', Effects: 'g-fx', Brand: 'g-brand', Scene: 'g-scene' };
const TRANS = [['none', 'None', 'Plain cut'], ['fade', 'Fade', 'Fades the clip in and out (effect clips: intensity ramps)'], ['xfade', 'Cross-fade', 'Overlaps the end of the clip with the next'], ['zoom', 'Zoom', 'A push-in at the clip edge (camera visits: the camera move)']];

export function createPsTimeline(app) {
  const dock = $('#dock'), cvWrap = $('.cuewrap'); if (!dock || !cvWrap) return null;
  const cues = app.cues, P = () => app.store.project, TL = () => P().timeline, tr = () => app.store.session.track;
  const BEAT = () => (tr() ? tr().spb : 0.5);
  const total = () => { const t = tr(); return t ? Math.max(4, Math.round((P().outT - P().inT) / t.barDur) * 4) : 64; };
  const grid = () => SNAPS[TL().snap] ?? 1;
  const intro = () => (tr() ? app.preS() / BEAT() : 0);   // beats of orbit intro before bar 1: the timeline starts there
  const secB = (s) => (s - app.preS()) / BEAT();   // composition seconds (0 = frame 0) -> beat
  let pref = 'layers'; try { pref = localStorage.getItem('u2c.tlview') === 'tracks' ? 'tracks' : 'layers'; } catch (_) {}
  const st = { ppb: 24, scroll: 0, open: new Set(), sel: null, view: pref, center: true, focusRow: null, fitFor: 0 };
  let laneW = 600, drag = null, sig = '', dirty = true, rowsM = [], paintSig = '', thumbKey = '', thumbPending = '', thumbAt = 0, lastThumb = 0, thumbCost = 0, lastTc = '';
  const cache = new Map(), pointers = new Map(); let pinch = null;
  const xOf = (b) => (b - st.scroll) * st.ppb, bOf = (x) => x / st.ppb + st.scroll;
  const vis = () => laneW / st.ppb;
  const atBeat = () => snapBeat(app.cuetl.state.playhead, (SNAPS[P().timeline.snap] ?? 1) || 1 / 16), halfFrame = () => 0.5 / FPS / BEAT() + 1e-4;

  // ---------------------------------------------------------------- DOM
  const root = document.createElement('div'); root.className = 'pstl'; root.id = 'psTl'; root.setAttribute('aria-label', 'Layer timeline');
  // one tools row: these two groups sit in the dock's toolbar (transport, undo and the magnet are already there)
  const topEl = document.createElement('div'), footEl = document.createElement('div');
  topEl.className = 'ps-top'; topEl.setAttribute('role', 'group'); topEl.setAttribute('aria-label', 'Edit the selected clip');
  const tool = (a, name, icon, tip, extra = '') => `<button class="ps-tb" data-a="${a}" aria-label="${name}" data-tip="${name}|${tip}|" ${extra}>${ic(icon)}</button>`;
  topEl.innerHTML = tool('split', 'Split', I.scissors, 'Cut the selected clip at the playhead (S). With nothing selected: the main track.')
    + tool('del', 'Delete', I.trash, "Remove the selected clip (Del). A layer's bar becomes a gap.")
    + tool('dup', 'Duplicate', I.dup, 'A copy right after the selected clip (Cmd/Ctrl+D).')
    + tool('speed', 'Speed', I.speed, 'Shorten or stretch the selected clip: 2x = half as long.', 'aria-haspopup="menu" aria-expanded="false"')
    + tool('trans', 'Transition', I.trans, 'Fade, cross-fade or zoom on the ends of the selected clip.', 'aria-haspopup="menu" aria-expanded="false"')
    + tool('center', 'Centred playhead', I.center, 'While playing, the timeline scrolls under a playhead held in the middle.', 'aria-pressed="true"');
  footEl.className = 'ps-foot'; footEl.innerHTML = `<label class="ps-tc"><input class="inp mono small" data-a="tc" value="00:00:00" aria-label="Timecode (minutes:seconds:frames)" spellcheck="false" autocomplete="off"></label>
      <label class="ps-zoom" title="Zoom (Ctrl + wheel)">${ic('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>')}<input type="range" min="0" max="100" step="1" value="0" aria-label="Time scale zoom" data-a="zoom"></label>`;
  root.innerHTML = '<div class="ps-scroll"><div class="ps-wrap"><div class="ps-rows"></div><div class="ps-ph" aria-hidden="true"></div></div></div>';
  dock.insertBefore(root, cvWrap);
  const rowsEl = $('.ps-rows', root), scrollEl = $('.ps-scroll', root), phEl = $('.ps-ph', root), tcIn = $('[data-a="tc"]', footEl), zoomIn = $('[data-a="zoom"]', footEl);
  const menu = document.createElement('div'); menu.className = 'tl-menu ps-menu'; menu.hidden = true; menu.setAttribute('role', 'menu'); document.body.append(menu);
  // the view switch lives in the old toolbar (always visible)
  const cuebar = $('.cuebar', dock), seg = document.createElement('div'); seg.className = 'seg ps-view'; seg.id = 'tlViewSeg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Timeline view');
  seg.innerHTML = '<button data-v="layers" data-tip="Layers view|One row per layer, like Photoshop\'s Timeline: bars, twirl-down keyframes.|">Layers</button><button data-v="tracks" data-tip="Tracks view|The cue-sheet lanes (camera, look, logo...) with every key.|">Tracks</button>';
  if (cuebar) { cuebar.prepend(seg, topEl); const last = [...cuebar.querySelectorAll(':scope > .inrow')].pop(); if (last) last.prepend(footEl); else cuebar.append(footEl); }
  function setView(v) { st.view = v === 'tracks' ? 'tracks' : 'layers'; try { localStorage.setItem('u2c.tlview', st.view); } catch (_) {} dock.dataset.view = st.view;
    for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === st.view));
    if (st.view === 'tracks' && app.cuetl) app.cuetl.markDirty(); else { dirty = true; measure(); } }
  seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.v); });

  // ---------------------------------------------------------------- model
  const cutsOf = (id) => ((cues.sheet.meta && cues.sheet.meta.cuts) || {})[id] || [];
  const base0 = (path) => cues.sheet.base[path];
  function intervalsOf(path) {
    const ev = cues.ev(), t = cues.sheet.tracks.find((q) => q.path === path), tot = total();
    if (!t || !t.keys.length) { const v = base0(path); return (v === undefined ? ev.value(path, 0, true) : v) !== false ? [[0, tot]] : []; }
    const pts = [...new Set([0, tot, ...t.keys.map((k) => k.b).filter((b) => b > 0 && b < tot)])].sort((a, b) => a - b), out = [];
    for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], z = pts[i + 1]; if (z - a < 1e-9) continue; if (ev.value(path, (a + z) / 2, true) === false) continue;
      if (out.length && Math.abs(out[out.length - 1][1] - a) < 1e-9) out[out.length - 1][1] = z; else out.push([a, z]); }
    return out;
  }
  const cutSplit = (id, ivs) => { const cuts = cutsOf(id), out = []; for (const [a, z] of ivs) { let s = a; for (const c of cuts) if (c > s + 1e-6 && c < z - 1e-6) { out.push([s, c]); s = c; } out.push([s, z]); } return out; };
  function subsOf(r) {
    const R = app.registry(); if (r.kind === 'win') return SUBS.win(r.id).map((s) => ({ ...s, paths: s.paths.map((p) => 'win.' + p.slice(4)) })).map((s) => ({ ...s, paths: s.paths.filter((p) => R.byPath[p]) })).filter((s) => s.paths.length);
    if (r.kind === 'el') { const e = R.elements.find((q) => q.id === r.id); return e ? e.props.filter((p) => p.kind === 'number').slice(0, 4).map((p) => ({ label: String(p.label).replace(/\s*\(.*\)\s*$/, ''), paths: [p.path] })) : []; }
    return [];
  }
  function buildRows() {
    const groups = app.layers ? app.layers.model() : [], out = []; if (!tr()) { rowsM = out; return out; }
    for (const [gname, rows] of groups) for (const r of rows) { const row = { ...r, group: gname, gc: GROUP_CLASS[gname] || '' };
      const key = r.kind === 'clip' ? findKey(r.kid) : null;
      if (r.kind === 'clip') row.bar = key ? [{ a: key.k.b, z: key.k.b + (key.k.dur ?? 1), kid: key.k.id, trans: key.k.trans }] : [];
      else if (r.eye) row.bar = cutSplit(r.id, intervalsOf(r.eye)).map(([a, z]) => ({ a, z }));
      else row.bar = [{ a: 0, z: total(), fixed: true }];
      row.subs = subsOf(r).map((s, i) => ({ ...s, i, keys: keysOf(s.paths) })); row.open = st.open.has(r.id); out.push(row); }
    rowsM = out; return out;
  }
  function findKey(id) { for (const t of cues.sheet.tracks) { const k = t.keys.find((q) => q.id === id); if (k) return { t, k }; } return null; }
  function keysOf(paths) { const m = new Map(); for (const p of paths) { const t = cues.sheet.tracks.find((q) => q.path === p); if (t) for (const k of t.keys) { const kb = tick(k.b).toFixed(4); if (!m.has(kb)) m.set(kb, { b: k.b, ids: [] }); m.get(kb).ids.push(k.id); } } return [...m.values()].sort((a, b) => a.b - b.b); }
  /** The main track: the camera visits as clips. */
  function mainClips() { const t = cues.sheet.tracks.find((q) => q.path === 'camera.shot'), K = t ? t.keys : [], tot = total(); const out = [];
    K.forEach((k, i) => { const nx = K[i + 1], a = k.b, z = nx ? nx.b : tot; if (z - a > 1e-6) out.push({ a, z, kid: k.id, shot: k.v, label: k.v === 'wide' ? 'Wide' : String(k.v), trans: k.trans, cut: k.transition === 'cut' }); });
    if (K.length && K[0].b > 1e-6) out.unshift({ a: 0, z: K[0].b, kid: null, label: intro() ? 'Open' : 'Intro', fixed: true }); if (!K.length) out.push({ a: 0, z: tot, kid: null, label: 'Wide', fixed: true });
    if (intro()) out.unshift({ a: -intro(), z: 0, kid: null, label: 'Orbit intro', fixed: true }); return out; }
  /** The intro rows: what the orbit does, and when the voice speaks (composition seconds). */
  function introRows() { if (!intro()) return [];
    const at = (s) => secB(s), M = INTRO_S, orbit = [['Sphere turns', 0, M.press], ['Drag', M.press, M.release], ['Pick', M.pick, M.land], ['Title', M.land, M.typeEnd], ['Play', M.select, app.preS()]];
    const tags = app.cues.tags(''), V = tags.voice || {}, A = String(V.ats || VOICE_ATS).split(',').map(Number), D = String(V.durs || VOICE_DURS).split(',').map(Number);
    const say = (s) => String(s).replace(/\{n\}/g, V.number || '01').replace(/\{title\}/g, tags.title || '');
    return [{ id: 'orbit', label: 'Orbit', clips: orbit.map(([l, a, z]) => ({ a: at(a), z: at(z), label: l })) },
      { id: 'voice', label: app.media && app.media.voice ? 'Voice' : 'Voice · add take', clips: (V.lines || []).map((l, i) => ({ a: at(A[i] ?? 0), z: at(Math.min(app.preS(), A[i + 1] ?? app.preS())), label: say(l) })) }]; }

  // ---------------------------------------------------------------- snap
  function points(exclude = null) { const pts = [], tot = total(); for (let b = 0; b <= tot; b++) pts.push(b);
    pts.push(app.cuetl.state.playhead); const wa = app.cuetl.state.loop; if (wa) pts.push(wa.a, wa.b);
    for (const c of mainClips()) { pts.push(c.a, c.z); }
    for (const r of rowsM) for (const s of r.bar) if (!s.fixed && !(exclude && exclude === (s.kid || r.id + '@' + s.a))) pts.push(s.a, s.z);
    try { for (const m of app.cuetl.markers()) if (m.kind !== 'beat' && m.kind !== 'hat') pts.push(m.b); } catch (_) {}
    return pts; }
  let snapPts = null;
  function snapB(b, alt) { if (alt) return Math.max(0, tick(b)); if (TL().magnet !== false && snapPts) { let best = null, bd = SNAP_PX / st.ppb; for (const p of snapPts) { const d = Math.abs(p - b); if (d < bd) { bd = d; best = p; } } if (best != null) { st.guide = best; return Math.max(0, tick(best)); } } st.guide = null; return Math.max(0, snapBeat(b, grid())); }

  // ---------------------------------------------------------------- render
  const fmtTc = (b) => { const neg = b < -1e-6 && intro() ? '−' : ''; const s = neg ? -b * BEAT() : Math.max(0, b * BEAT()), f = Math.round(s * FPS), m = Math.floor(f / (FPS * 60)), sec = Math.floor(f / FPS) % 60; return `${neg}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}:${String(f % FPS).padStart(2, '0')}`; };
  const parseTc = (s) => { const p = String(s).trim().split(/[:.]/).map(Number); if (p.some((x) => !Number.isFinite(x))) return null; let sec; if (p.length === 1) sec = p[0]; else if (p.length === 2) sec = p[0] * 60 + p[1]; else sec = p[0] * 60 + p[1] + p[2] / FPS; return sec / BEAT(); };
  const selOn = (row, seg) => { const s = st.sel; if (!s) return false; if (seg.kid) return s.kid === seg.kid; return s.rowId === row.id && Math.abs(s.a - seg.a) < 1e-6; };
  function barHtml(row, s, cls = '') { const x = xOf(s.a), w = Math.max(3, (s.z - s.a) * st.ppb), on = selOn(row, s); if (x > laneW + 40 || x + w < -40) return '';
    const ends = s.fixed ? '' : '<i class="ps-e l"></i><i class="ps-e r"></i>';
    const tr_ = s.trans || (cues.sheet.meta.trans && cues.sheet.meta.trans[row.id]); const tm = tr_ && tr_ !== 'none' ? `<b class="ps-tm" title="${esc(tr_)}">${tr_ === 'zoom' ? '⤢' : '◢'}</b>` : '';
    // a layer's bar says what its header can't: its keyframes, and when the camera visits it
    const mark = cls ? '' : marksOf(row, s);
    return `<div class="ps-bar ${row.gc || ''} ${cls}${on ? ' on' : ''}${s.fixed ? ' fixed' : ''}" data-row="${esc(row.id)}" data-a="${s.a}" data-z="${s.z}"${s.kid ? ` data-kid="${s.kid}"` : ''} style="left:${x.toFixed(1)}px;width:${w.toFixed(1)}px" role="button" tabindex="-1" aria-label="${esc(row.label)} clip, bar ${(s.a / 4 + 1).toFixed(2)} to ${(s.z / 4 + 1).toFixed(2)}">${mark}${ends}${tm}<span${cls ? '' : ' class="sr-only"'}>${esc(cls ? s.label : row.label)}</span></div>`; }
  function marksOf(row, s) { let h = '';
    if (row.kind === 'win') for (const c of mainClips()) if (c.kid && String(c.shot).toLowerCase() === row.id.slice(4)) { const a = Math.max(c.a, s.a), z = Math.min(c.z, s.z); if (z > a) h += `<i class="ps-vis" style="left:${((a - s.a) * st.ppb).toFixed(1)}px;width:${((z - a) * st.ppb).toFixed(1)}px" title="The camera is here"></i>`; }
    for (const k of keysOf(cues.sheet.tracks.filter((t) => t.path.startsWith(row.id + '.') && !t.path.endsWith('.visible')).map((t) => t.path))) if (k.b >= s.a && k.b <= s.z) h += `<i class="ps-mk" style="left:${((k.b - s.a) * st.ppb).toFixed(1)}px"></i>`;
    return h; }
  function render() {
    buildRows(); const tot = total(), mc = mainClips(), wa = app.cuetl.state.loop;
    const lbl = st.ppb * 4 < 26 ? (st.ppb * 4 < 12 ? 8 : 4) : 1, b0 = Math.max(-Math.floor(intro()), Math.floor(st.scroll)), b1 = Math.min(tot, Math.ceil(st.scroll + vis()));
    let rul = ''; for (let b = Math.max(0, b0); b <= b1; b++) { const bar = b % 4 === 0, x = xOf(b); if (!bar && st.ppb < 8) continue; rul += `<i class="ps-t${bar ? ' bar' : ''}" style="left:${x.toFixed(1)}px"></i>`;
      if (bar && (b / 4) % lbl === 0) rul += `<em style="left:${(x + 4).toFixed(1)}px">${b / 4 + 1}</em>`; }
    if (intro()) { const step = st.ppb / BEAT() < 26 ? 3 : 1; for (let s = app.preS(); s > 0.5; s -= step) { const x = xOf(secB(app.preS() - s)); rul += `<i class="ps-t bar" style="left:${x.toFixed(1)}px"></i><em style="left:${(x + 4).toFixed(1)}px">−${Math.round(s)}s</em>`; } }
    const a = wa ? wa.a : 0, z = wa ? wa.b : tot; const waH = `<div class="ps-wa${wa ? '' : ' full'}" style="left:${xOf(a).toFixed(1)}px;width:${Math.max(4, (z - a) * st.ppb).toFixed(1)}px" data-wa="body" title="Work area: drag the ends. It is the range the preview loops."><i class="ps-wah l" data-wa="a"></i><i class="ps-wah r" data-wa="z"></i></div>`;
    let h = `<div class="ps-row ruler" style="height:${RULER}px"><div class="ps-h"><span class="lbl">Work area · bar</span></div><div class="ps-l" data-zone="ruler">${rul}${waH}<div class="ps-rph"></div></div></div>`;
    h += `<div class="ps-row main" style="height:${MAINH}px"><div class="ps-h"><span class="ps-nm">Main · camera</span></div><div class="ps-l"><canvas class="ps-cv" data-cv="main"></canvas>${mc.map((s) => barHtml({ id: 'main', label: s.label, gc: 'g-main' }, { ...s, fixed: s.fixed }, 'main')).join('')}</div></div>`;
    h += `<div class="ps-row aud" style="height:${AUDH}px"><div class="ps-h"><span class="ps-nm">Audio</span></div><div class="ps-l"><canvas class="ps-cv" data-cv="aud"></canvas></div></div>`;
    for (const r of introRows()) h += `<div class="ps-row intro" data-intro="${r.id}" style="height:${INTROH}px"><div class="ps-h"><button class="ps-nm" data-open="${r.id}">${esc(r.label)}</button></div><div class="ps-l">${r.clips.map((c) => `<div class="ps-ic-clip" data-b="${c.a}" style="left:${xOf(c.a).toFixed(1)}px;width:${Math.max(3, (c.z - c.a) * st.ppb - 2).toFixed(1)}px" title="${esc(c.label)}">${esc(c.label)}</div>`).join('')}</div></div>`;
    for (const r of rowsM) { const eye = r.eye || r.clipEye;
      h += `<div class="ps-row lay${r.on ? ' on' : ''}${r.vis === false ? ' off' : ''}${r.lock ? ' locked' : ''}" data-id="${esc(r.id)}" data-kind="${r.kind}" style="height:${ROW}px">
        <div class="ps-h" data-grip="${esc(r.id)}">${r.subs.length ? `<button class="ps-tw" data-tw="${esc(r.id)}" aria-expanded="${r.open}" aria-label="${r.open ? 'Collapse' : 'Expand'} ${esc(r.label)} properties" data-tip="${r.open ? 'Collapse' : 'Twirl down'}|Position, size and style with keyframes.|"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5l4 3.5-4 3.5z" fill="currentColor"/></svg></button>` : '<span class="ps-tw ph"></span>'}
          ${eye ? `<button class="ps-ic" data-eye="${esc(r.id)}" aria-pressed="${r.vis !== false}" aria-label="${r.vis === false ? 'Show' : 'Hide'} ${esc(r.label)}">${ic(r.vis === false ? I.eyeOff : I.eye)}</button>` : '<span class="ps-ic ph"></span>'}
          ${r.kind === 'win' ? `<button class="ps-ic${r.lock ? ' on' : ''}" data-lock="${esc(r.id)}" aria-pressed="${!!r.lock}" aria-label="${r.lock ? 'Unlock' : 'Lock'} ${esc(r.label)}">${ic(r.lock ? I.lock : I.unlock)}</button>` : '<span class="ps-ic ph"></span>'}
          <button class="ps-nm" data-pick="${esc(r.id)}" aria-current="${!!r.on}"><span>${esc(r.label)}</span>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</button>${r.anim ? '<i class="kd" title="has keyframes">◆</i>' : ''}</div>
        <div class="ps-l" data-lane="${esc(r.id)}">${r.bar.map((s) => barHtml(r, s)).join('')}${PLOT[r.id] ? `<canvas class="ps-plot" data-plot="${esc(r.id)}" aria-hidden="true"></canvas>` : ''}${cutsOf(r.id).map((c) => `<i class="ps-cut" style="left:${xOf(c).toFixed(1)}px"></i>`).join('')}</div></div>`;
      if (r.open) r.subs.forEach((s, i) => { const on = s.paths.some((p) => cues.sheet.tracks.some((t) => t.path === p && t.keys.length)), atKey = s.keys.some((k) => Math.abs(k.b - app.cuetl.state.playhead) < 0.5 / FPS / BEAT() + 1e-4);
        h += `<div class="ps-row sub" data-sub="${esc(r.id)}|${i}" style="height:${SUBH}px"><div class="ps-h"><span class="ps-tw ph"></span><button class="ps-sw${on ? ' on' : ''}" data-sw="${esc(r.id)}|${i}" aria-pressed="${on}" aria-label="Keyframes for ${esc(r.label)} ${esc(s.label)}" data-tip="Stopwatch|${on ? 'Click to remove all keyframes (the value stays).' : 'Click to enable keyframes: adds one at the playhead.'}|">${ic(I.watch, 13)}</button>
          <span class="ps-nm sub">${esc(s.label)}</span><span class="ps-kn"><button data-kp="${esc(r.id)}|${i}" aria-label="Previous keyframe">◀</button><button data-kf="${esc(r.id)}|${i}" class="${atKey ? 'on' : ''}" aria-label="${atKey ? 'Remove' : 'Add'} keyframe at the playhead" data-tip="${atKey ? 'Remove' : 'Add'} keyframe|At the playhead.|">◆</button><button data-kn="${esc(r.id)}|${i}" aria-label="Next keyframe">▶</button></span></div>
          <div class="ps-l">${s.keys.map((k) => { const x = xOf(k.b); const sel = k.ids.some((id) => st.sel && st.sel.kid === id); return x < -10 || x > laneW + 10 ? '' : `<i class="ps-kf${sel ? ' on' : ''}" data-kfid="${k.ids.join(',')}" data-b="${k.b}" data-sub="${esc(r.id)}|${i}" style="left:${x.toFixed(1)}px"></i>`; }).join('')}</div></div>`; }); }
    rowsEl.innerHTML = h; for (const c of rowsEl.querySelectorAll('.ps-guide')) c.remove(); paintCanvases(true); placePlayhead(); updateTop();
  }
  function placePlayhead() { const b = app.cuetl.state.playhead, x = xOf(b); phEl.style.transform = `translateX(${(HEAD + x).toFixed(1)}px)`; phEl.style.display = x < -2 || x > laneW + 2 ? 'none' : ''; const rp = $('.ps-rph', rowsEl); if (rp) rp.style.left = x.toFixed(1) + 'px';
    if (st.guide != null && drag) { phEl.dataset.guide = ''; } }
  function updateTop() { const T = (a) => $(`[data-a="${a}"]`, topEl); T('center').setAttribute('aria-pressed', String(st.center));
    const sel = validSel(); 
    for (const b of topEl.querySelectorAll('[data-a="del"],[data-a="dup"],[data-a="speed"]')) b.disabled = !sel; }
  /** Drop a selection whose clip is gone (deleted, undone, reordered away). */
  function validSel() { const s0 = st.sel; if (!s0) return null; if (s0.kid && !findKey(s0.kid)) st.sel = null; else if (s0.rowId && s0.rowId !== 'main' && !rowsM.some((r) => r.id === s0.rowId)) st.sel = null; return st.sel; }
  // ---- a meter layer's bar plots that meter's own reading over the clip, so the row says what the layer does and when
  const PLOT = { 'win.session': 'peaks', 'win.loud': 'M', 'win.stereo': 'width', 'win.spectrum': 'spec', 'win.spectro': 'spec' };
  function plotBar(c, kind) {
    const e = app.clip.current(), D = e && e.ready && e.D, F = D && D.frame, t = tr(), p = P(); if (!t || (kind !== 'peaks' && !(F && F[kind]))) return false;
    const dpr = Math.min(2, devicePixelRatio || 1), h = ROW - 9, row = rowsM.find((r) => r.id === c.dataset.plot), tot = total(); if (!row) return false;
    c.style.width = laneW + 'px'; c.style.height = h + 'px'; c.width = Math.round(laneW * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = getComputedStyle(c).color;
    const db = (i, q) => { const f = F.spec[i], v = f && f.length != null ? f[q] : F.spec[i * 61 + q]; return Number.isFinite(v) ? v : -99; };
    let top = -99; if (kind === 'spec') for (let i = 0; i < D.frames; i++) for (let q = 0; q < 61; q++) top = Math.max(top, db(i, q));   // shaded against the loudest band of the clip
    const fr = (b) => Math.max(0, Math.min(D.frames - 1, Math.floor(b * t.spb * D.fps)));
    for (const s of row.bar) for (let x = Math.max(0, Math.ceil(xOf(s.a)) + 2); x < Math.min(laneW, xOf(s.z) - 2); x++) { const b = bOf(x), b2 = bOf(x + 1); if (b < 0 || b > tot) continue;
      if (kind === 'peaks') { const v = peakAt(t, p.inT + b * t.spb, p.inT + b2 * t.spb); g.globalAlpha = 0.8; g.fillRect(x, h / 2 - v * h / 2, 1, Math.max(1, v * h)); continue; }
      const i = fr(b);
      if (kind === 'spec') { for (let k = 0; k < 12; k++) { let v = -99; for (let q = k * 5; q < k * 5 + 5; q++) v = Math.max(v, db(i, q)); g.globalAlpha = 0.95 * Math.max(0, 1 - (top - v) / 36) ** 1.6; g.fillRect(x, h - (k + 1) * h / 12, 1, h / 12); } continue; }
      const v = Math.max(0, Math.min(1, kind === 'M' ? (F.M[i] + 36) / 32 : F[kind][i])); g.globalAlpha = 0.5; g.fillRect(x, h - v * h, 1, v * h); g.globalAlpha = 0.95; g.fillRect(x, h - v * h, 1, 1.5); }
    return true;
  }
  const peakAt = (t, s0, s1) => { const pk = t.peaks; if (!pk) return 0; const a = Math.max(0, Math.floor(s0 / t.duration * pk.cols)), z = Math.min(pk.cols - 1, Math.max(a, Math.floor(s1 / t.duration * pk.cols))); let v = 0; for (let c = a; c <= z; c++) v = Math.max(v, pk.max[c], -pk.min[c]); return v; };
  // ---- canvases: filmstrip of the film in the main clips, the audio waveform
  function paintCanvases(force) {
    const css = getComputedStyle(document.documentElement), line = css.getPropertyValue('--line-2').trim() || '#444', acc = css.getPropertyValue('--accent').trim() || '#ddd', muted = css.getPropertyValue('--muted').trim() || '#999';
    const dpr = Math.min(2, devicePixelRatio || 1), mk = $('[data-cv="main"]', rowsEl), au = $('[data-cv="aud"]', rowsEl); const key = [cues.version, st.ppb.toFixed(3), st.scroll.toFixed(3), laneW, cache.size, (app.clip.current() || {}).ready ? app.clip.current().key : '', introPkV].join('|'); if (!force && key === paintSig) return; paintSig = key;
    for (const c of rowsEl.querySelectorAll('[data-plot]')) plotBar(c, PLOT[c.dataset.plot]);
    for (const [c, h] of [[mk, MAINH], [au, AUDH]]) if (c) { c.style.width = laneW + 'px'; c.style.height = h + 'px'; if (c.width !== Math.round(laneW * dpr)) { c.width = Math.round(laneW * dpr); c.height = Math.round(h * dpr); } const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, laneW, h); }
    const t = tr(), p = P(); if (!t) return;
    if (mk) { const g = mk.getContext('2d'), { W, H } = ASPECTS[p.aspect] || { W: 1080, H: 1920 }, th = MAINH - 4, tw = th * W / H, q = qOf(tw);
      for (const c of mainClips()) { const x0 = xOf(c.a), x1 = xOf(c.z); if (x1 < 0 || x0 > laneW) continue; g.save(); g.beginPath(); g.rect(Math.max(0, x0), 0, Math.min(laneW, x1) - Math.max(0, x0), MAINH); g.clip();
        for (let b = Math.floor(c.a / q) * q; b < c.z; b += q) { const im = cache.get(b.toFixed(4)), x = xOf(b), w = q * st.ppb; if (!im || x + w < 0 || x > laneW) continue; g.drawImage(im, 0, 0, im.width, im.height, x, 2, w, th); }
        g.restore(); } }
    if (au && t.peaks) { const g = au.getContext('2d'), mid = AUDH / 2, tot = total(), pk = t.peaks; g.fillStyle = acc; g.globalAlpha = 0.75;
      for (let x = 0; x < laneW; x++) { const b = bOf(x); if (b < 0 || b > tot) continue; const sec = p.inT + b * t.spb, c0 = Math.floor(sec / t.duration * pk.cols), c1 = Math.max(c0, Math.floor((p.inT + bOf(x + 1) * t.spb) / t.duration * pk.cols)); let v = 0; for (let c = c0; c <= Math.min(pk.cols - 1, c1); c++) v = Math.max(v, pk.max[c], -pk.min[c]); g.fillRect(x, mid - v * (mid - 3), 1, Math.max(1, 2 * v * (mid - 3))); }
      const ib = introPk; if (ib && intro()) { const n = app.preS(); for (let x = 0; x < laneW; x++) { const b = bOf(x); if (b >= 0 || b < -intro()) continue; const s0 = (b * BEAT() + n) / n, i = Math.max(0, Math.floor(s0 * ib.length)), j = Math.max(i + 1, Math.floor((bOf(x + 1) * BEAT() + n) / n * ib.length)); let v = 0; for (let c = i; c < Math.min(j, ib.length); c++) v = Math.max(v, ib[c]); g.fillRect(x, mid - v * (mid - 3), 1, Math.max(1, 2 * v * (mid - 3))); } }
      g.globalAlpha = 1; g.fillStyle = line; g.fillRect(0, mid, laneW, 1); }
    void muted;
  }
  let introPk = null, introPkV = 0, introSeen = null;   // peaks of the intro's sound, for the audio lane
  function introPeaks() { if (!app.introBuffer || app.clock.playing || !(app.clip.current() || {}).ready) return; const pr = app.introBuffer(); if (pr === introSeen) return; introSeen = pr;
    pr.then((b) => { if (!b || pr !== introSeen) return; const n = Math.round(app.preS() * b.sampleRate), d = b.getChannelData(0), N = 1200, pk = new Float32Array(N); for (let i = 0; i < N; i++) { let v = 0; for (let c = Math.floor(i * n / N); c < Math.floor((i + 1) * n / N); c++) v = Math.max(v, Math.abs(d[c] || 0)); pk[i] = Math.min(1, v); } introPk = pk; introPkV++; paintSig = ''; }); }
  const qOf = (tw) => Math.pow(2, Math.round(Math.log2(Math.max(1 / 16, tw / st.ppb))));
  function thumbTick() {
    if (st.view !== 'layers' || $('#studio').hidden || app.store.session.exporting || !tr()) return; const e = app.clip.current(); if (!e || !e.ready) return; const p = P(), t = tr(), now = performance.now();
    const key = [cues.version, p.aspect, p.inT.toFixed(3), p.outT.toFixed(3), e.key, p.look, p.stage].join('|');
    if (key !== thumbKey) { if (key !== thumbPending) { thumbPending = key; thumbAt = now; } if (now - thumbAt > 450 || !cache.size) { thumbKey = key; cache.clear(); paintSig = ''; } }
    if (app.clock.playing || now - lastThumb < 120 + thumbCost * 2 || document.querySelector('dialog[open]')) return;
    const { W, H } = ASPECTS[p.aspect] || { W: 1080, H: 1920 }, th = MAINH - 4, tw = th * W / H, q = qOf(tw);
    for (const c of mainClips()) for (let b = Math.max(Math.floor(c.a / q) * q, Math.floor(st.scroll / q) * q); b < Math.min(c.z, st.scroll + vis()); b += q) { const k = b.toFixed(4); if (cache.has(k)) continue;
      const s = makeSurface(Math.round(tw * 2), Math.round(th * 2)), t1 = performance.now(); app.renderFrame(p.inT + (b + q / 2) * t.spb, s, p, t, {}); cache.set(k, s.canvas); thumbCost = performance.now() - t1; lastThumb = performance.now(); return; }
  }

  // ---------------------------------------------------------------- view
  function measure() { HEAD = window.innerWidth <= 900 ? 132 : 184; const w = Math.max(200, rowsEl.clientWidth - HEAD); if (Math.abs(w - laneW) > 0.5) { laneW = w; dirty = true; } }
  function fit() { measure(); st.ppb = Math.max(2, (laneW - 16) / (total() + intro())); st.scroll = -intro(); st.fitFor = total() + intro(); st.fitted = true; dirty = true; syncZoom(); }
  const minPpb = () => Math.max(2, (laneW - 16) / (total() + intro()));
  function clampScroll() { const lo = -intro() - (intro() ? 0 : 0.5); st.scroll = Math.max(lo, Math.min(st.scroll, Math.max(lo, total() - vis() + 1))); }
  function zoomAt(ppb, x = laneW / 2) { st.fitted = false; const b0 = bOf(x); st.ppb = Math.max(minPpb() * 0.999, Math.min(480, ppb)); st.scroll = b0 - x / st.ppb; clampScroll(); dirty = true; syncZoom(); }
  function syncZoom() { const lo = Math.log(minPpb()), hi = Math.log(480); zoomIn.value = String(Math.round(100 * (Math.log(st.ppb) - lo) / (hi - lo))); }
  function zoomVal(v) { const lo = Math.log(minPpb()), hi = Math.log(480); const f = laneW / 2, ph = xOf(app.cuetl.state.playhead); zoomAt(Math.exp(lo + (hi - lo) * v / 100), ph > 0 && ph < laneW ? ph : f); }
  function follow() { if (!st.center || !app.clock.playing || drag) return; const want = app.cuetl.state.playhead - vis() / 2; if (Math.abs(want - st.scroll) > 0.02) { st.scroll = want; clampScroll(); dirty = true; } }
  function seekBeat(b) { const bt = BEAT(); const bb = Math.max(-intro(), Math.min(total(), b)); let t = bb * bt; t = Math.min(Math.round(t * FPS) / FPS, total() * bt - 1 / FPS); app.actions.seek(P().inT + t); app.cuetl.setTime(t); dirty = true; }
  const seekTime = (dt) => { const b = app.cuetl.state.playhead * BEAT() + dt; seekBeat(b / BEAT()); };

  // ---------------------------------------------------------------- cue-sheet writers (each = one undo step with a History name)
  const ensureTrack = (s, path, kind) => { let t = s.tracks.find((q) => q.path === path); if (!t) { const R = app.registry().byPath[path] || {}; t = { id: newId('t'), path, kind: kind || R.kind || 'number', lane: laneOf(path), keys: [] }; s.tracks.push(t); } t.auto = false; return t; };
  /** Write the "on" intervals of a visible track (win.<id>.visible / social.on ...): [] = hidden throughout; the full range = no keys. */
  function writeIntervals(s, path, ivs) {
    const tot = total(); const clean = ivs.filter(([a, z]) => z - a > 1e-6).map(([a, z]) => [Math.max(0, tick(a)), Math.min(tot, tick(z))]).sort((x, y) => x[0] - y[0]);
    s.tracks = s.tracks.filter((t) => t.path !== path);
    if (clean.length === 1 && clean[0][0] <= 1e-6 && clean[0][1] >= tot - 1e-6) { delete s.base[path]; return; }
    if (!clean.length) { s.base[path] = false; return; }
    delete s.base[path]; const t = ensureTrack(s, path, 'bool'), ease = defaultEase('bool'), K = [];
    K.push({ id: newId(), b: 0, v: clean[0][0] <= 1e-6, ease });
    clean.forEach(([a, z], i) => { if (a > 1e-6) K.push({ id: newId(), b: a, v: true, ease }); if (z < tot - 1e-6) K.push({ id: newId(), b: z, v: false, ease }); void i; });
    t.keys = K.sort((x, y) => x.b - y.b);
  }
  const rowOf = (id) => rowsM.find((r) => r.id === id);
  const setCuts = (s, id, list) => { s.meta.cuts = { ...(s.meta.cuts || {}) }; const l = [...new Set(list.map((c) => tick(c)))].sort((a, b) => a - b); if (l.length) s.meta.cuts[id] = l; else delete s.meta.cuts[id]; };
  const nameOfSel = () => { const r = st.sel && rowOf(st.sel.rowId); return r ? r.label : 'clip'; };

  function selectBar(rowId, seg, kid = null) {
    st.sel = { rowId, a: seg.a, z: seg.z, kid: kid || seg.kid || null }; st.focusRow = rowId;
    const tab = $('.tabs [data-tab="inspect"]');
    if (rowId === 'main') { if (kid && app.cuetl) app.cuetl.select([kid]); else if (app.cuetl) app.cuetl.clearSel(); if (tab) tab.click(); if (app.inspector) { if (kid) app.inspector.show(); else app.inspector.showElement('camera'); } }
    else { const r = rowOf(rowId); if (r && r.kind === 'clip' && app.cuetl) { app.cuetl.select([r.kid]); } else if (app.layers) app.layers.select(rowId); }
    dirty = true; }

  function splitSel() {
    const b = atBeat(), tot = total(); let ok = false, name = 'split';
    let s0 = validSel(); if (!s0) { const mc = mainClips().find((c) => c.kid && c.a < b - 1e-6 && b < c.z - 1e-6); if (mc) s0 = { rowId: 'main', a: mc.a, z: mc.z, kid: mc.kid }; }
    if (!s0) { toast('Click a clip first (or park the playhead inside a main-track clip)'); return false; }
    if (!(b > s0.a + 1e-6 && b < s0.z - 1e-6)) { toast('Move the playhead inside the selected clip to split it'); return false; }
    if (s0.rowId === 'main') { name = 'split shot'; cues.edit((s) => { const t = ensureTrack(s, 'camera.shot', 'shot'); if (t.keys.some((k) => Math.abs(k.b - b) < 1e-6)) return; const v = cues.ev().shot(b).to; t.keys.push({ id: newId(), b, v, ease: defaultEase('shot'), transition: 'cut', dur: 1 }); t.keys.sort((x, y) => x.b - y.b); ok = true; }, name); }
    else { const r = rowOf(s0.rowId); if (r && r.kind === 'clip' && s0.kid) { name = 'split ' + r.label; cues.edit((s) => { for (const t of s.tracks) { const k = t.keys.find((q) => q.id === s0.kid); if (k) { const nk = { ...k, id: newId(), b, dur: k.b + (k.dur ?? 1) - b }; k.dur = b - k.b; t.keys.push(nk); t.keys.sort((x, y) => x.b - y.b); t.auto = false; ok = true; st.sel = { rowId: s0.rowId, a: b, z: nk.b + nk.dur, kid: nk.id }; } } }, name); }
      else if (r) { name = 'split ' + r.label; cues.edit((s) => { setCuts(s, r.id, [...cutsOf(r.id), b]); ok = true; }, name); st.sel = { rowId: r.id, a: b, z: s0.z, kid: null }; } }
    void tot; dirty = true; return ok; }
  function delSel() { const s0 = validSel(); if (!s0) return false; const r = s0.rowId === 'main' ? null : rowOf(s0.rowId);
    if (s0.rowId === 'main') { if (!s0.kid) { toast('The intro cannot be deleted'); return false; } cues.edit((s) => { const t = s.tracks.find((q) => q.path === 'camera.shot'); if (t) { t.keys = t.keys.filter((k) => k.id !== s0.kid); t.auto = false; } }, 'delete shot'); }
    else if (r && r.kind === 'clip') cues.edit((s) => { for (const t of s.tracks) { const n = t.keys.length; t.keys = t.keys.filter((k) => k.id !== r.kid); if (t.keys.length !== n) t.auto = false; } }, 'delete ' + r.label);
    else if (r && r.eye) { cues.edit((s) => { const ivs = intervalsOf(r.eye), out = []; for (const [a, z] of ivs) { if (z <= s0.a + 1e-6 || a >= s0.z - 1e-6) { out.push([a, z]); continue; } if (a < s0.a - 1e-6) out.push([a, s0.a]); if (z > s0.z + 1e-6) out.push([s0.z, z]); } writeIntervals(s, r.eye, out); setCuts(s, r.id, cutsOf(r.id).filter((c) => c < s0.a - 1e-6 || c > s0.z + 1e-6)); }, 'delete ' + r.label + ' clip'); }
    else { toast('This layer is always on: hide it with its eye'); return false; }
    st.sel = null; if (app.cuetl) app.cuetl.clearSel(); dirty = true; return true; }
  function dupSel() { const s0 = validSel(); if (!s0) return false; const r = rowOf(s0.rowId), len = s0.z - s0.a;
    if (s0.rowId === 'main') { toast('Duplicate works on layer and effect clips'); return false; }
    if (r && r.kind === 'clip') { let nid = null; cues.edit((s) => { for (const t of s.tracks) { const k = t.keys.find((q) => q.id === r.kid); if (k) { const nk = { ...JSON.parse(JSON.stringify(k)), id: newId(), b: tick(k.b + (k.dur ?? 1)) }; nid = nk.id; t.keys.push(nk); t.keys.sort((x, y) => x.b - y.b); t.auto = false; st.sel = { rowId: r.id, a: nk.b, z: nk.b + (nk.dur ?? 1), kid: nk.id }; } } }, 'duplicate ' + r.label); dirty = true; return !!nid; }
    if (r && r.eye) { if (s0.z + len > total() + 1e-6) { toast('No room after this clip'); return false; } const ivs = intervalsOf(r.eye); if (ivs.some(([a, z]) => a < s0.z + len - 1e-6 && z > s0.z + 1e-6 && !(Math.abs(a - s0.a) < 1e-6 && Math.abs(z - s0.z) < 1e-6) && a >= s0.z - 1e-6)) { toast('Something is already there'); return false; }
      cues.edit((s) => { writeIntervals(s, r.eye, [...ivs, [s0.z, s0.z + len]]); setCuts(s, r.id, [...cutsOf(r.id), s0.z]); }, 'duplicate ' + r.label + ' clip'); st.sel = { rowId: r.id, a: s0.z, z: s0.z + len, kid: null }; dirty = true; return true; }
    toast('This layer has no clip to duplicate'); return false; }
  function speedSel(x) { const s0 = validSel(); if (!s0 || !(x > 0)) return false; const r = rowOf(s0.rowId), len = s0.z - s0.a, nl = Math.max(MIN_LEN, tick(len / x));
    if (s0.rowId === 'main') { if (!s0.kid) return false; cues.edit((s) => { const k = s.tracks.find((q) => q.path === 'camera.shot').keys.find((q) => q.id === s0.kid); k.dur = Math.max(0.25, Math.min(16, tick((k.dur ?? 1) / x))); }, `speed ${x}x camera move`); return true; }
    if (r && r.kind === 'clip') { cues.edit((s) => { for (const t of s.tracks) { const k = t.keys.find((q) => q.id === r.kid); if (k) { k.dur = nl; t.auto = false; } } }, `speed ${x}x ${r.label}`); st.sel.z = s0.a + nl; dirty = true; return true; }
    if (r && r.eye) { const nz = Math.min(total(), s0.a + nl), ivs = intervalsOf(r.eye); if (ivs.some(([a, z]) => a >= s0.z - 1e-6 && a < nz - 1e-6)) { toast('The longer clip would run into the next one'); return false; }
      cues.edit((s) => { writeIntervals(s, r.eye, ivs.map(([a, z]) => (a <= s0.a + 1e-6 && z >= s0.z - 1e-6 ? [a, z - (s0.z - nz)] : [a, z]))); setCuts(s, r.id, cutsOf(r.id).filter((c) => c <= nz)); }, `speed ${x}x ${r.label}`); st.sel.z = nz; dirty = true; return true; }
    return false; }
  function transSel(name) { const s0 = validSel(); if (!s0) { toast('Click a clip first'); return false; } const r = rowOf(s0.rowId), lab = TRANS.find((q) => q[0] === name)[1];
    if (s0.rowId === 'main') { if (!s0.kid) return false; cues.edit((s) => { const k = s.tracks.find((q) => q.path === 'camera.shot').keys.find((q) => q.id === s0.kid); k.trans = name; if (name === 'zoom') { k.transition = 'push'; k.dur = Math.max(1, k.dur ?? 1); } else if (name === 'none') k.transition = 'cut'; else k.transition = 'push'; }, 'transition ' + lab); return true; }
    if (r && r.kind === 'clip') { cues.edit((s) => { for (const t of s.tracks) { const k = t.keys.find((q) => q.id === r.kid); if (k) { k.trans = name; if (isUfx(t.path)) { const e = name === 'none' ? 0 : Math.min((k.dur ?? 1) / 2, name === 'xfade' ? 1 : 0.5); k.ein = e; k.eout = e; } t.auto = false; } } }, 'transition ' + lab); return true; }
    if (r) { cues.edit((s) => { s.meta.trans = { ...(s.meta.trans || {}) }; if (name === 'none') delete s.meta.trans[r.id]; else s.meta.trans[r.id] = name; }, 'transition ' + lab); return true; }
    return false; }
  // ---- keyframes
  const subOf = (code) => { const [id, i] = code.split('|'), r = rowOf(id); return r ? { r, s: r.subs[+i] } : null; };
  const curVal = (path, b) => { const p = app.registry().byPath[path] || {}; return cues.ev().value(path, b, p.default ?? 0); };
  function stopwatch(code) { const o = subOf(code); if (!o) return; const { r, s } = o, on = s.paths.some((p) => cues.sheet.tracks.some((t) => t.path === p && t.keys.length)), b = atBeat();
    if (!on) cues.edit((sh) => { for (const p of s.paths) { const v = curVal(p, b), t = ensureTrack(sh, p); t.keys = [{ id: newId(), b, v, ease: defaultEase(t.kind) }]; } }, `keyframes on ${r.label} ${s.label}`);
    else cues.edit((sh) => { for (const p of s.paths) { const v = curVal(p, b); sh.tracks = sh.tracks.filter((t) => t.path !== p); sh.base[p] = v; } }, `keyframes off ${r.label} ${s.label}`);
    dirty = true; }
  function kfToggle(code) { const o = subOf(code); if (!o) return; const { r, s } = o, ph = app.cuetl.state.playhead, b = atBeat(), near = (k) => Math.abs(k.b - ph) < halfFrame() || Math.abs(k.b - b) < 1e-6, has = s.keys.some(near), on = s.keys.length > 0;
    if (!on) return stopwatch(code);
    cues.edit((sh) => { for (const p of s.paths) { const t = ensureTrack(sh, p); if (has) t.keys = t.keys.filter((k) => !near(k)); else { t.keys.push({ id: newId(), b, v: curVal(p, b), ease: defaultEase(t.kind) }); t.keys.sort((x, y) => x.b - y.b); } } }, `${has ? 'remove' : 'add'} keyframe ${r.label} ${s.label}`); dirty = true; }
  function kfJump(code, dir) { const o = subOf(code); if (!o) return false; const ph = app.cuetl.state.playhead, eps = 0.5 / FPS / BEAT(); let best = null; for (const k of o.s.keys) { const d = (k.b - ph) * dir; if (d > eps && (!best || d < (best.b - ph) * dir)) best = k; }
    if (!best) return false; seekBeat(best.b); if (best.ids.length) { st.sel = { rowId: o.r.id, a: best.b, z: best.b, kid: best.ids[0] }; app.cuetl.select(best.ids); } dirty = true; return true; }

  // ---------------------------------------------------------------- toast + menus
  const toast = (m) => { if (app.toast) app.toast(m); };
  function openMenu(btn, items, onPick, title) { menu.innerHTML = `<div class="tl-h">${esc(title)}</div>` + items.map(([id, name, d]) => `<button role="menuitem" data-m="${id}" title="${esc(d || '')}">${esc(name)}</button>`).join(''); menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); menu._btn = btn; menu._pick = onPick;
    const r = btn.getBoundingClientRect(), mh = menu.offsetHeight || 160; menu.style.left = Math.max(8, Math.min(innerWidth - 220, r.left)) + 'px'; menu.style.top = (r.top - mh - 6 > 8 ? r.top - mh - 6 : r.bottom + 6) + 'px'; const f = menu.querySelector('button'); if (f) f.focus(); }
  function closeMenu() { if (menu.hidden) return; menu.hidden = true; if (menu._btn) menu._btn.setAttribute('aria-expanded', 'false'); }
  menu.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; const f = menu._pick; closeMenu(); f(b.dataset.m); });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeMenu(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const all = [...menu.querySelectorAll('button')], i = all.indexOf(document.activeElement); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus(); } });
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !(menu._btn && menu._btn.contains(e.target))) closeMenu(); });

  // ---------------------------------------------------------------- buttons
  const onClick = (e) => {
    const t = e.target, a = t.closest('[data-a]'), tw = t.closest('[data-tw]'), eye = t.closest('[data-eye]'), lk = t.closest('[data-lock]'), pick = t.closest('[data-pick]'), sw = t.closest('[data-sw]'), kf = t.closest('[data-kf]'), kp = t.closest('[data-kp]'), kn = t.closest('[data-kn]');
    if (tw) { const id = tw.dataset.tw; if (st.open.has(id)) st.open.delete(id); else st.open.add(id); dirty = true; return; }
    if (eye) { if (app.layers) app.layers.toggleEye(eye.dataset.eye); dirty = true; return; } if (lk) { if (app.layers) app.layers.toggleLock(lk.dataset.lock); dirty = true; return; }
    if (pick) { st.sel = null; st.focusRow = pick.dataset.pick; if (app.layers) app.layers.select(pick.dataset.pick); dirty = true; return; }
    if (sw) return stopwatch(sw.dataset.sw); if (kf) return kfToggle(kf.dataset.kf); if (kp) return void kfJump(kp.dataset.kp, -1); if (kn) return void kfJump(kn.dataset.kn, 1);
    const op = t.closest('[data-open]'); if (op) { if (op.dataset.open === 'voice' && app.voiceLab) { const tab = document.querySelector('#railTabs [data-pane="media"]'); if (tab) tab.click(); const el = document.querySelector('#voiceLab'); if (el) el.scrollIntoView({ block: 'nearest' }); } else if (app.inspector) { const tab = $('.tabs [data-tab="inspect"]'); if (tab) tab.click(); app.inspector.showElement('intro'); } return; }
    if (!a || a.matches('input')) return; const act = a.dataset.a;
    if (act === 'split') splitSel(); else if (act === 'del') delSel(); else if (act === 'dup') dupSel();
    else if (act === 'speed') openMenu(a, [[0.5, '0.5x  (twice as long)'], [2, '2x  (half as long)'], [4, '4x']], (v) => speedSel(+v), 'Speed');
    else if (act === 'trans') openMenu(a, TRANS, (v) => transSel(v), 'Transition on the selected clip');
    else if (act === 'center') { st.center = !st.center; dirty = true; }
  };
  for (const el of [root, topEl]) el.addEventListener('click', onClick);
  zoomIn.addEventListener('input', () => zoomVal(+zoomIn.value));
  tcIn.addEventListener('change', () => { const b = parseTc(tcIn.value); if (b != null) seekBeat(b); lastTc = ''; });
  tcIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { tcIn.blur(); } e.stopPropagation(); });
  root.addEventListener('keydown', (e) => { if (e.target.matches('input')) return; const k = e.key, mod = e.metaKey || e.ctrlKey;
    if (k === 'Delete' || k === 'Backspace') { if (delSel()) e.preventDefault(); } else if (mod && (k === 'd' || k === 'D')) { e.preventDefault(); dupSel(); } });

  // ---------------------------------------------------------------- pointer: bars, keyframes, ruler, work area, row reorder, pan, pinch
  const pt = (e) => { const r = rowsEl.getBoundingClientRect(); return [e.clientX - r.left - HEAD, e.clientY - r.top]; };
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,input,select,label')) { if (!e.target.closest('.ps-h')) return; if (!e.target.closest('[data-pick]')) return; }
    pointers.set(e.pointerId, [e.clientX, e.clientY]); if (pointers.size === 2) { const [p1, p2] = [...pointers.values()]; pinch = { d: Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1, ppb: st.ppb, drag }; drag = null; try { root.setPointerCapture(e.pointerId); } catch (_) {} return; }
    const [x] = pt(e), bar = e.target.closest('.ps-bar'), kf = e.target.closest('.ps-kf'), wa = e.target.closest('[data-wa]'), grip = e.target.closest('[data-grip]'), ruler = e.target.closest('[data-zone="ruler"]');
    try { root.setPointerCapture(e.pointerId); } catch (_) {} snapPts = points(); st.guide = null;
    const ic0 = e.target.closest('.ps-ic-clip'); if (ic0) { drag = { kind: 'scrub' }; seekBeat(+ic0.dataset.b); return; }
    if (bar && bar.dataset.row === 'main' && +bar.dataset.z <= 1e-6) { drag = { kind: 'scrub' }; seekBeat(bOf(x)); return; }
    if (wa) { const k = wa.dataset.wa; const L = app.cuetl.state.loop || { a: 0, b: total() }; drag = { kind: 'wa', part: k, a0: L.a, z0: L.b, x0: x, moved: false }; return; }
    if (bar) { const row = bar.dataset.row, a = +bar.dataset.a, z = +bar.dataset.z, kid = bar.dataset.kid || null, rect = bar.getBoundingClientRect(), fixed = bar.classList.contains('fixed'), r = rowOf(row);
      if (r && r.lock) { selectBar(row, { a, z, kid }, kid); return; }
      const part = fixed ? 'body' : e.clientX - rect.left < 7 ? 'L' : rect.right - e.clientX < 7 ? 'R' : 'body';
      selectBar(row, { a, z }, kid); drag = { kind: 'bar', row, part, a0: a, z0: z, kid, x0: x, y0: e.clientY, moved: fixed, fixed, orig: null }; return; }
    if (kf) { const ids = kf.dataset.kfid.split(','), b = +kf.dataset.b; const o = subOf(kf.dataset.sub); seekBeat(b); st.sel = { rowId: o ? o.r.id : null, a: b, z: b, kid: ids[0] }; app.cuetl.select(ids); drag = { kind: 'kf', ids, b0: b, x0: x, moved: false, code: kf.dataset.sub }; dirty = true; return; }
    if (ruler) { drag = { kind: 'scrub' }; seekBeat(bOf(x)); return; }
    if (grip) { const row = grip.closest('.ps-row'); drag = { kind: 'reorder', id: grip.dataset.grip, y0: e.clientY, moved: false, rowEl: row }; return; }
    if (e.target.closest('.ps-l')) { drag = { kind: 'pan', x0: e.clientX, s0: st.scroll, moved: false }; }
  });
  root.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pointers.size >= 2) { const [p1, p2] = [...pointers.values()], d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) || 1, r = rowsEl.getBoundingClientRect(); zoomAt(pinch.ppb * d / pinch.d, (p1[0] + p2[0]) / 2 - r.left - HEAD); return; }
    if (!drag) return; const [x] = pt(e), alt = e.altKey, d = drag;
    if (d.kind === 'scrub') { seekBeat(bOf(x)); return; }
    if (d.kind === 'pan') { if (Math.abs(e.clientX - d.x0) > 3) d.moved = true; if (d.moved) { st.fitted = false; st.scroll = d.s0 - (e.clientX - d.x0) / st.ppb; clampScroll(); dirty = true; } return; }
    if (d.kind === 'wa') { const tot = total(), b = Math.max(0, Math.min(tot, snapB(bOf(x), alt))); d.moved = true; let a = d.a0, z = d.z0;
      if (d.part === 'a') a = Math.min(b, d.z0 - MIN_LEN); else if (d.part === 'z') z = Math.max(b, d.a0 + MIN_LEN); else { const db = snapB(d.a0 + (x - d.x0) / st.ppb, alt) - d.a0, len = d.z0 - d.a0; a = Math.max(0, Math.min(tot - len, d.a0 + db)); z = a + len; }
      app.cuetl.state.loop = { a, b: z }; app.cuetl.markDirty(); dirty = true; return; }
    if (d.kind === 'reorder') { if (!d.moved && Math.abs(e.clientY - d.y0) < 5) return; d.moved = true; const rows = [...rowsEl.querySelectorAll('.ps-row.lay')]; let tgt = null, before = true; for (const r of rows) { const b = r.getBoundingClientRect(); if (e.clientY >= b.top && e.clientY < b.bottom) { tgt = r; before = e.clientY < b.top + b.height / 2; } }
      for (const r of rows) r.classList.remove('drop-above', 'drop-below'); if (tgt && tgt.dataset.id !== d.id) tgt.classList.add(before ? 'drop-above' : 'drop-below'); d.tgt = tgt; d.before = before; d.rowEl.classList.add('dragging'); return; }
    if (d.kind === 'kf') { if (!d.moved && Math.abs(x - d.x0) < 3) return; if (!d.moved) { d.moved = true; cues.begin(); } const nb = snapB(d.b0 + (x - d.x0) / st.ppb, alt), ids = new Set(d.ids);
      cues.preview((s) => { for (const t of s.tracks) for (const k of t.keys) if (ids.has(k.id)) { k.b = nb; t.auto = false; } for (const t of s.tracks) t.keys.sort((p, q) => p.b - q.b); }); d.cur = nb; dirty = true; return; }
    if (d.kind === 'bar') { if (!d.moved && Math.hypot(x - d.x0, e.clientY - d.y0) < 3) return; if (!d.moved) { d.moved = true; } if (!d.begun) { d.begun = true; const r0 = d.row === 'main' ? null : rowOf(d.row); d.mc0 = d.row === 'main' ? mainClips() : null; d.ivs0 = r0 && r0.eye ? intervalsOf(r0.eye) : null; d.cuts0 = r0 ? cutsOf(r0.id).slice() : []; cues.begin(); snapPts = points(d.kid || d.row + '@' + d.a0); }
      barDrag(d, x, alt); dirty = true; }
  });
  function barDrag(d, x, alt) { const tot = total(), db = (x - d.x0) / st.ppb, r = d.row === 'main' ? null : rowOf(d.row), part = d.part;
    let a = d.a0, z = d.z0; const len = d.z0 - d.a0;
    if (part === 'L') a = Math.min(d.z0 - MIN_LEN, snapB(d.a0 + db, alt)); else if (part === 'R') z = Math.max(d.a0 + MIN_LEN, Math.min(tot, snapB(d.z0 + db, alt))); else { a = snapB(d.a0 + db, alt); a = Math.max(0, Math.min(tot - len, a)); z = a + len; }
    if (d.row === 'main') { const mc = d.mc0 || mainClips(), i = mc.findIndex((c) => c.kid === d.kid && Math.abs(c.a - d.a0) < 1e-6); cues.preview((s) => { const t = s.tracks.find((q) => q.path === 'camera.shot'); if (!t) return; t.auto = false;
        const k = t.keys.find((q) => q.id === d.kid), nx = mc[i + 1];
        if (part === 'R') { if (nx && nx.kid) { const nk = t.keys.find((q) => q.id === nx.kid); nk.b = tick(Math.max(k.b + MIN_LEN, Math.min(nx.z - MIN_LEN, z))); } }
        else if (k) { const pv = mc[i - 1]; k.b = tick(Math.max(pv ? pv.a + MIN_LEN : 0, Math.min(part === 'L' ? d.z0 - MIN_LEN : (nx ? nx.z - len - MIN_LEN : tot - len), a))); }
        t.keys.sort((p, q) => p.b - q.b); }); return; }
    if (!r) return;
    if (r.kind === 'clip') { cues.preview((s) => { for (const t of s.tracks) { const k = t.keys.find((q) => q.id === d.kid); if (k) { t.auto = false; if (part === 'R') k.dur = tick(z - k.b); else if (part === 'L') { k.b = tick(a); k.dur = tick(d.z0 - a); } else k.b = tick(a); t.keys.sort((p, q) => p.b - q.b); } } }); st.sel = { rowId: r.id, a, z, kid: d.kid }; return; }
    if (!r.eye) return;
    // layer bar: rewrite its interval (the neighbours stay), cuts inside move with it
    cues.preview((s) => { const ivs = d.ivs0 || intervalsOf(r.eye), out = [], cuts = d.cuts0 || cutsOf(r.id); let host = null; for (const iv of ivs) { if (iv[0] <= d.a0 + 1e-6 && iv[1] >= d.z0 - 1e-6) host = iv; else out.push(iv); }
      if (!host) return; const lo = Math.max(0, ...out.filter((q) => q[1] <= host[0] + 1e-6).map((q) => q[1])), hi = Math.min(tot, ...out.filter((q) => q[0] >= host[1] - 1e-6).map((q) => q[0]));
      let na = Math.max(lo, a), nz = Math.min(hi, z); if (part === 'body') { const L = d.z0 - d.a0; na = Math.max(lo, Math.min(hi - L, a)); nz = na + L; }
      // a sub-clip edge shared with a cut moves that cut; an interval edge moves the interval
      const isStart = Math.abs(host[0] - d.a0) < 1e-6, isEnd = Math.abs(host[1] - d.z0) < 1e-6; let nh = [host[0], host[1]], nc = cuts.slice();
      if (part === 'body') { const dd = na - d.a0; if (isStart && isEnd) { nh = [na, nz]; nc = cuts.map((c) => (c > d.a0 && c < d.z0 ? c + dd : c)); } else { nh = host.slice(); } }
      else if (part === 'L') { if (isStart) nh[0] = na; else { const i = nc.findIndex((c) => Math.abs(c - d.a0) < 1e-6); if (i >= 0) nc[i] = Math.max(nc[i - 1] ?? host[0], na) + 0; } }
      else { if (isEnd) nh[1] = nz; else { const i = nc.findIndex((c) => Math.abs(c - d.z0) < 1e-6); if (i >= 0) nc[i] = Math.min(nc[i + 1] ?? host[1], nz); } }
      writeIntervals(s, r.eye, [...out, nh]); setCuts(s, r.id, nc); st.sel = { rowId: r.id, a: part === 'body' ? na : (part === 'L' ? na : d.a0), z: part === 'body' ? nz : (part === 'R' ? nz : d.z0), kid: null }; });
  }
  const endDrag = (e) => {
    pointers.delete(e.pointerId); if (pinch) { if (pointers.size < 2) pinch = null; return; } const d = drag; drag = null; st.guide = null; if (!d) return;
    if (d.kind === 'bar') { if (d.begun) { const r = d.row === 'main' ? { label: 'shot' } : rowOf(d.row), what = d.part === 'body' ? 'move' : 'trim'; cues.commit(`${what} ${r ? r.label : 'clip'}`); if (d.row !== 'main' && !d.kid && st.sel) { /* keep selection on the new bounds */ } } else if (d.kid && d.row !== 'main') { /* plain click on a clip: settings already open */ } }
    else if (d.kind === 'kf') { if (d.moved) cues.commit('move keyframe'); }
    else if (d.kind === 'wa') { app.actions.loopChanged && app.actions.loopChanged(); const L = app.cuetl.state.loop; if (L && L.a <= 1e-6 && L.b >= total() - 1e-6) { app.cuetl.state.loop = null; app.cuetl.markDirty(); } }
    else if (d.kind === 'reorder') { for (const r of rowsEl.querySelectorAll('.ps-row')) r.classList.remove('drop-above', 'drop-below', 'dragging'); if (d.moved && d.tgt && app.layers) { const tid = d.tgt.dataset.id; let before = tid; if (!d.before) { const nx = d.tgt.nextElementSibling; let n = nx; while (n && !n.classList.contains('lay')) n = n.nextElementSibling; before = n ? n.dataset.id : null; } if (tid !== d.id) app.layers.reorder(d.id, before); } else if (!d.moved) { st.sel = null; st.focusRow = d.id; if (app.layers) app.layers.select(d.id); } }
    else if (d.kind === 'pan' && !d.moved) { if (st.sel) { st.sel = null; if (app.cuetl) app.cuetl.clearSel(); } }
    dirty = true;
  };
  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch = null; if (drag && drag.begun) cues.cancel(); drag = null; dirty = true; });
  root.addEventListener('dblclick', (e) => { if (e.target.closest('[data-wa]')) { app.cuetl.state.loop = null; app.cuetl.markDirty(); app.actions.loopChanged && app.actions.loopChanged(); dirty = true; } });
  root.addEventListener('wheel', (e) => { const [x] = pt(e); const horiz = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomAt(st.ppb * Math.exp(-e.deltaY * 0.01), Math.max(0, Math.min(laneW, x))); return; }   // pinch on a trackpad arrives as ctrl + wheel
    if (horiz) { e.preventDefault(); st.scroll += (e.shiftKey ? e.deltaY : e.deltaX || e.deltaY) / st.ppb; clampScroll(); dirty = true; } }, { passive: false });
  new ResizeObserver(() => { const first = st.fitFor === 0; measure(); if (first || st.fitted) fit(); else { clampScroll(); dirty = true; } }).observe(root);
  cues.subscribe(() => { dirty = true; });
  app.store.subscribe((s, keys) => { if (keys.includes('project.timeline') || keys.includes('project')) dirty = true; });

  // ---------------------------------------------------------------- loop
  let introAt = 0, lastPh = null, lastPlaying = null, lastSel = '', lastLay = '';
  function frame() {
    requestAnimationFrame(frame); if (st.view !== 'layers' || $('#studio').hidden) return;
    if (st.fitFor && Math.abs(total() + intro() - st.fitFor) > 0.5 && tr()) { st.fitFor = total() + intro(); if (st.fitted) fit(); }
    const ph = app.cuetl.state.playhead; if (ph !== lastPh) { lastPh = ph; follow(); }
    const sel = app.cuetl.state.sel.size && app.cuetl.selected ? app.cuetl.selected().map(([, k]) => k.id).join() : ''; if (sel !== lastSel) { lastSel = sel; if (sel && (!st.sel || !sel.split(',').includes(st.sel.kid || ''))) { const k = app.cuetl.selected()[0]; if (k) { const r = k[0].path === 'camera.shot' ? { id: 'main' } : rowsM.find((q) => q.kid === k[1].id); if (r) st.sel = { rowId: r.id, a: k[1].b, z: k[1].b + (k[0].kind === 'clip' ? k[1].dur ?? 1 : 0), kid: k[1].id }; } } dirty = true; }
    if (app.layers) { const lm = app.layers.model().map(([, rows]) => rows.map((r) => r.id + r.on).join()).join(); if (lm !== lastLay) { lastLay = lm; dirty = true; } }
    measure(); const s = [(app.media && app.media.voice) ? app.media.voice.name : '', app.preS(), cues.version, st.ppb.toFixed(3), st.scroll.toFixed(3), laneW, [...st.open].join(), st.sel ? [st.sel.rowId, st.sel.a, st.sel.z, st.sel.kid].join() : '', app.cuetl.state.loop ? app.cuetl.state.loop.a + '/' + app.cuetl.state.loop.b : '', TL().magnet, TL().snap, total(), (st.open.size && !app.clock.playing ? app.cuetl.state.playhead.toFixed(4) : '')].join('|');
    if (dirty || s !== sig) { if (!drag || drag.kind !== 'reorder') { sig = s; dirty = false; render(); } } else { placePlayhead(); }
    if (performance.now() - (introAt || 0) > 700) { introAt = performance.now(); introPeaks(); } thumbTick(); paintCanvases(false);
    const tc = fmtTc(ph); if (tc !== lastTc && document.activeElement !== tcIn) { lastTc = tc; tcIn.value = tc; }
  }
  dock.dataset.view = st.view; for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === st.view));
  requestAnimationFrame(frame);
  return { get active() { return st.view === 'layers'; }, setView, get view() { return st.view; }, split: splitSel, del: delSel, duplicate: dupSel, speed: speedSel, transition: transSel,
    get sel() { return st.sel; }, rows: () => rowsM, mainClips, intervalsOf, fit, zoomAt, get ppb() { return st.ppb; }, get scroll() { return st.scroll; }, xOf, bOf, seek: seekBeat, open: (id, on = true) => { if (on) st.open.add(id); else st.open.delete(id); dirty = true; },
    stopwatch, kfToggle, kfJump, subs: (id) => (rowOf(id) ? rowOf(id).subs : []), refresh() { dirty = true; render(); }, get laneW() { return laneW; }, get HEAD() { return HEAD; }, tc: fmtTc };
}
