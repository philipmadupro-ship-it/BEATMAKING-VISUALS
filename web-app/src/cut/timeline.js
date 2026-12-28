// The timeline: ruler in bars, video / text / caption lanes, audio lanes, tools (Selection, Razor, Slip, Hand).
import { CUE_PATHS, CUE_KIND, look as lookOf, cueKeys, setCues } from './lookopts.js';
import { LAYOUT, WINDOW_LABELS } from '../v8/layout.js';
import { UFX, UFX_TYPES, isUfx } from '../v8/usereffects.js';
import { icon } from './icons.js';
import { VIDEO_LANES, activeAt, snapBeat, splitClip, trimClip, removeClips, overwrite, uid, clipDefaults, MIN_LEN } from './model.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const timecode = (sec, fps = 30) => { const f = Math.max(0, Math.round(sec * fps)), p = (n) => String(n).padStart(2, '0'); return `${p(Math.floor(f / fps / 60))}:${p(Math.floor(f / fps) % 60)}:${p(f % fps)}`; };
const PAD = 40;

/** A right-click menu. items: [label, fn, shortcut?] or null for a divider. */
export function openMenu(x, y, items) {
  document.querySelector('.menu')?.remove();
  const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
  const close = () => { m.remove(); removeEventListener('pointerdown', out, true); removeEventListener('keydown', key, true); };
  const out = (e) => { if (!m.contains(e.target)) close(); };
  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); const b = [...m.querySelectorAll('button')], i = b.indexOf(document.activeElement); b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); }
  };
  for (const it of items) {
    if (!it) { m.append(document.createElement('hr')); continue; }
    const b = document.createElement('button'); b.setAttribute('role', 'menuitem'); b.innerHTML = `<span>${esc(it[0])}</span><kbd>${esc(it[2] || '')}</kbd>`;
    b.onclick = () => { close(); it[1](); }; m.append(b);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect(); m.style.left = Math.min(x, innerWidth - r.width - 4) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 4) + 'px';
  addEventListener('pointerdown', out, true); addEventListener('keydown', key, true);
}

export function createTimeline(app) {
  const S = app.S, scroll = $('#tlScroll'), inner = $('#tlInner'), lanes = $('#lanes'), labels = $('#tlLabels'), ruler = $('#ruler'), head = $('#playhead'), meter = $('#meter');
  const z = () => S.zoom;
  const capBeat = (songSec) => (songSec + (S.p.capStyle.offset || 0) - app.startSec()) / app.spb();

  /** Titles that overlap get their own row, so none of them is buried. Rows follow array order, so they stay put while dragging. */
  function titleRows() {
    const rows = [], of = new Map();
    for (const t of S.p.texts) {
      let r = rows.findIndex((row) => row.every((q) => t.at >= q.at + q.len - 1e-6 || q.at >= t.at + t.len - 1e-6));
      if (r < 0) r = rows.push([]) - 1;
      rows[r].push(t); of.set(t.id, 'T' + (r + 1));
    }
    return { n: Math.max(1, rows.length), of };
  }
  // ---- the look's cue rows (camera, text, effects): the studio's cue sheet on the timeline
  const cueLook = () => { const all = S.p.clips.filter((c) => lookOf(c.src)); if (!all.length) return null; return lookOf((all.find((c) => S.sel.has(c.id)) || all.find((c) => S.playhead >= c.at && S.playhead < c.at + c.len) || all[0]).src); };
  const cueSheet = () => { const l = cueLook(); return l ? app.looks.sheet(l) : null; };
  const CUE_LANES = { qCAM: 'CAM', qTXT: 'TXT', qFX: 'FX' };
  const cueName = (path, k, sheet) => {
    if (path === 'camera.shot') return k.v === 'wide' ? 'Wide' : WINDOW_LABELS[k.v] || String(k.v);
    if (path === 'term.line') return typeof k.v === 'number' ? (sheet.tags.social?.terminal?.[k.v] ?? app.looks.defaults.social.terminal[k.v] ?? 'line') : String(k.v);
    if (path === 'text.cue') return String(k.v);
    if (isUfx(path)) return UFX_TYPES[path.slice(4)]?.name || path;
    return { 'fx.invert': 'Negative', 'fx.glitch': 'Glitch', 'fx.flash': 'Flash', 'logo.hero': 'Logo hero' }[path];
  };
  const filled = (t) => String(t).replace(/\{titleWord\}/g, S.p.title.split(/\s+/)[0].toUpperCase()).replace(/\{[Tt]itle\}/g, S.p.title).replace(/\{bpm\}/g, Math.round(S.track.bpm)).replace(/\{key\}/g, app.key());
  function cueItems(sheet) {
    const out = [], total = app.total();
    for (const [lane, key] of Object.entries(CUE_LANES)) for (const path of CUE_PATHS[key]) {
      const keys = cueKeys(sheet, path);
      keys.forEach((k, i) => {
        if (k.b >= total) return;
        const len = path === 'camera.shot' ? (keys[i + 1] ? keys[i + 1].b : total) - k.b : CUE_KIND[path] === 'event' ? 0.25 : Math.min(k.dur ?? 1, keys[i + 1] ? Math.max(0.25, keys[i + 1].b - k.b) : total);
        const at = Math.max(0, k.b);
        out.push({ id: `q|${path}|${i}`, lane, at, len: Math.max(0.25, Math.min(total, k.b + len) - at), kind: 'cue', ref: { path, index: i, k, name: filled(cueName(path, k, sheet)) } });
      });
    }
    // effects that overlap share the row's height, so none of them hides another
    const ends = [];
    for (const i of out.filter((q) => q.lane === 'qFX').sort((a, b) => a.at - b.at)) { let r = ends.findIndex((e) => e <= i.at + 1e-6); if (r < 0) r = ends.length; ends[r] = i.at + i.len; i.row = r; }
    for (const i of out) if (i.lane === 'qFX') i.rows = ends.length;
    return out;
  }
  function editCues(path, fn) {
    const sheet = cueSheet(); if (!sheet) return;
    app.edit((p) => { const keys = cueKeys(sheet, path); fn(keys); setCues(p, sheet, path, keys); });
  }
  function removeCues() {
    const by = new Map();
    for (const id of S.sel) if (id.startsWith('q|')) { const [, path, i] = id.split('|'); (by.get(path) || by.set(path, new Set()).get(path)).add(+i); }
    if (!by.size) return false;
    const sheet = cueSheet();
    app.edit((p) => { for (const [path, ix] of by) setCues(p, sheet, path, cueKeys(sheet, path).filter((_, i) => !ix.has(i))); for (const id of [...S.sel]) if (id.startsWith('q|')) S.sel.delete(id); });
    return true;
  }
  /** Add a cue at beat b: a menu of what this row can hold. */
  function addCue(lane, b, x, y) {
    const at = Math.max(0, Math.min(Math.floor(b * 4) / 4, app.total() - 0.25)), look = cueLook(), aspect = S.p.aspect === '169' ? '169' : '916';
    const add = (path, key, focus = false) => () => {
      const sheet = cueSheet(); if (!sheet) return;
      const keys = cueKeys(sheet, path), same = keys.findIndex((q) => Math.abs(q.b - at) < 1e-6), mine = { b: at, ...key };
      if (same >= 0 && path === 'camera.shot') keys.splice(same, 1);
      keys.push(mine); keys.sort((a, b) => a.b - b.b);
      app.edit((p) => { setCues(p, sheet, path, keys); S.sel.clear(); S.sel.add(`q|${path}|${keys.indexOf(mine)}`); });
      app.panels.showTab('right', 'props');
      if (S.playhead < at || S.playhead >= at + 1) app.seek(at);
      if (focus) { const a = document.querySelector('#cueInsp textarea'); if (a) { a.focus(); a.select(); } }
      app.status('Cue added. Edit it in Properties, drag it to move it, Delete removes it.');
    };
    let items;
    if (lane === 'qCAM') items = ['wide', ...Object.keys(LAYOUT[look][aspect])].map((w) => [w === 'wide' ? 'Back to wide' : 'Go to ' + (WINDOW_LABELS[w] || w), add('camera.shot', { v: w, transition: 'push', dur: 2, ease: 'spring' })]);
    else if (lane === 'qTXT') items = [...[0, 1, 2, 3].map((n) => [`Terminal line ${n + 1}`, add('term.line', { v: n, dur: 4 })]), ['Your own text', add('text.cue', { v: 'RUN IT BACK', dur: 4, x: 0.5, y: 0.5, size: 64, font: 'sans', color: 'ink', align: 'center', box: true }, true)]];
    else items = [...UFX.map(([id, name, , v, dur]) => [name, add('ufx.' + id, { v, dur, ein: 0, eout: dur >= 2 ? 0.5 : 0, ...(id === 'tint' ? { col: '#ff3b6b' } : {}) })]), null,
      ['Negative, hard (1 bar)', add('fx.invert', { v: true, dur: 4 })], ['Glitch (1 beat)', add('fx.glitch', { v: 0.5, dur: 1 })], ['Flash (1 frame)', add('fx.flash', { v: 1 })], ['Logo hero (1 bar)', add('logo.hero', { v: true, dur: 4 })]];
    openMenu(x, y, items);
  }
  /** Everything that sits on a lane, as {id, lane, at, len, kind, ref}. */
  function items() {
    const rows = titleRows();
    const out = S.p.clips.map((c) => ({ id: c.id, lane: c.lane, at: c.at, len: c.len, kind: 'clip', ref: c }));
    for (const t of S.p.texts) out.push({ id: t.id, lane: rows.of.get(t.id), at: t.at, len: t.len, kind: 'text', ref: t });
    const sheet = cueSheet();
    if (sheet) out.push(...cueItems(sheet));
    for (const l of S.p.captions) { const at = capBeat(l.s), end = capBeat(l.e); if (end > 0 && at < app.total()) out.push({ id: l.id, lane: 'CC', at, len: end - at, kind: 'caption', ref: l }); }
    return out;
  }
  const sounding = () => S.p.clips.filter((c) => c.volume > 0 && app.mediaById(c.src)?.kind === 'video');
  const laneList = () => {
    // like Premiere: there is always a free video track above the top clip to drag onto
    const top = Math.min(4, Math.max(3, 1 + Math.max(0, ...S.p.clips.map((c) => +c.lane.slice(1) || 1))));
    return [...(cueLook() ? Object.keys(CUE_LANES) : []), ...(S.p.captions.length ? ['CC'] : []), ...Array.from({ length: titleRows().n }, (_, i) => 'T' + (i + 1)), ...VIDEO_LANES.filter((l) => +l.slice(1) <= top), 'A1', ...(S.vocal ? ['A2'] : []), ...(sounding().length ? ['A3'] : [])];
  };
  const LANE_NAME = { CC: 'Captions', T1: 'Titles', A1: 'Beat', A2: 'Vocal', A3: 'Footage', qCAM: 'Camera', qTXT: 'Text', qFX: 'Effects' };
  const AUDIO_KEY = { A1: 'beat', A2: 'vocal', A3: 'footage' };
  function labelHtml(l, h) {
    const name = LANE_NAME[l] || (l[0] === 'T' ? '' : l);
    if (l[0] === 'q') {
      const edited = CUE_PATHS[CUE_LANES[l]].some((p) => S.p.lk?.tracks?.[p]);
      return `<div class="lab cue" data-lane="${l}" style="height:${h}px">${name}<span>${edited ? `<button data-cuereset="${l}" title="Back to the generated cues" aria-label="Reset ${name} cues">${icon('reset')}</button>` : ''}<button data-cueadd="${l}" title="Add a cue at the playhead" aria-label="Add ${name} cue">+</button></span></div>`;
    }
    const btn = l[0] === 'A' ? `<button data-mute="${AUDIO_KEY[l]}" aria-pressed="${!!(S.p.mute || {})[AUDIO_KEY[l]]}" title="${(S.p.mute || {})[AUDIO_KEY[l]] ? 'Unmute' : 'Mute'} this track" aria-label="Mute ${name}">M</button>`
      : l[0] === 'T' && l !== 'T1' ? '' : `<button data-hide="${l}" aria-pressed="${!(S.p.hidden || {})[l]}" title="Show or hide this track" aria-label="Show ${name}">${icon((S.p.hidden || {})[l] ? 'eyeOff' : 'eye')}</button>`;
    return `<div class="lab" data-lane="${l}" style="height:${h}px">${name}${btn}<i class="rs" title="Drag to resize the track, double-click to reset"></i></div>`;
  }

  // ---- lane heights: free room goes to V1 and the audio first, then the other video tracks; dragged heights are kept
  const main = $('.tl-main');
  const laneH = (() => { try { return JSON.parse(localStorage.getItem('u2c.cut.lanes')) || {}; } catch { return {}; } })();
  const saveLanes = () => { try { localStorage.setItem('u2c.cut.lanes', JSON.stringify(laneH)); } catch {} };
  function heights(list) {
    const h = list.map((l) => laneH[l] || (l[0] === 'V' ? 34 : l[0] === 'A' ? 36 : 19));
    let free = main.clientHeight - 34 - 1 - h.reduce((a, b) => a + b, 0);
    // short window: tracks get thinner before anything has to scroll
    for (let cut = true; free < 0 && cut;) { cut = false; list.forEach((l, i) => { if (free < 0 && !laneH[l] && h[i] > (l[0] === 'V' ? 24 : l[0] === 'A' ? 26 : 17)) { h[i]--; free++; cut = true; } }); }
    for (const [want, cap] of [[(l) => l === 'V1' || l[0] === 'A', 96], [(l) => l[0] === 'V', 64], [(l) => l[0] === 'T' || l === 'CC', 30]]) {
      let open = list.map((l, i) => i).filter((i) => want(list[i]) && !laneH[list[i]] && h[i] < cap);
      while (free >= 1 && open.length) { const share = Math.max(1, Math.floor(free / open.length)); for (const i of open) { const add = Math.min(share, cap - h[i], free); h[i] += add; free -= add; } open = open.filter((i) => h[i] < cap); }
    }
    return h;
  }
  function wave(canvas, buffer, fromSec, secs, color, h) {
    const w = Math.min(16000, Math.max(1, Math.round(app.total() * z()))); canvas.width = w; canvas.height = h; canvas.style.width = app.total() * z() + 'px';
    const g = canvas.getContext('2d'), d = buffer.getChannelData(0), sr = buffer.sampleRate; g.fillStyle = color;
    for (let x = 0; x < w; x++) {
      const a = Math.floor((fromSec + secs * x / w) * sr), b = Math.floor((fromSec + secs * (x + 1) / w) * sr); let m = 0;
      for (let i = Math.max(0, a); i < Math.min(d.length, b); i += 4) m = Math.max(m, Math.abs(d[i]));
      g.fillRect(x, h - m * (h - 8), 1, m * (h - 8));
    }
  }
  function drawRuler() {
    const w = scroll.clientWidth, x0 = scroll.scrollLeft, total = app.total(), dpr = devicePixelRatio || 1;
    ruler.width = w * dpr; ruler.height = 34 * dpr; ruler.style.width = w + 'px';
    const g = ruler.getContext('2d'); g.scale(dpr, dpr); g.font = '10px sans-serif';
    const drop = app.total() && S.track.song.phrases;
    for (const q of drop || []) { const at = (q.bar - 1 + S.track.song.startIdx - S.p.startBar) * 4, len = q.bars * 4; if (at + len <= 0 || at >= total) continue; const x = Math.max(0, at) * z() - x0; g.fillStyle = q.label === 'drop' ? '#ffffff30' : '#3a3a3a'; g.fillRect(x, 0, (Math.min(total, at + len) - Math.max(0, at)) * z() - 1, 11); g.fillStyle = '#fff'; g.fillText(q.label, x + 4, 9); }
    for (let b = 0; b <= total; b++) {
      const x = b * z() - x0; if (x < -30 || x > w + 30) continue;
      const bar = b % 4 === 0; if (!bar && z() < 12) continue;
      g.fillStyle = bar ? '#9a9a9a' : '#4a4a4a'; g.fillRect(x, bar ? 22 : 28, 1, bar ? 12 : 6);
      if (bar && (z() > 9 || b % 16 === 0)) { g.fillStyle = '#9a9a9a'; g.fillText(String(b / 4 + 1), x + 3, 22); }
    }
    for (const m of markers()) { const x = m.b * z() - x0; g.fillStyle = '#c8a84b'; g.beginPath(); g.moveTo(x - 5, 12); g.lineTo(x + 5, 12); g.lineTo(x, 20); g.fill(); g.fillRect(x, 12, 1, 22); }
  }
  // ---- markers: kept in song seconds (they belong to the beat), shown on the ruler
  const markBeat = (m) => (m.s - app.startSec()) / app.spb();
  const markers = () => (S.p.markers || []).map((m) => ({ ...m, b: markBeat(m) })).filter((m) => m.b > -1e-6 && m.b < app.total()).sort((a, b) => a.b - b.b);
  function addMarker() {
    const s = app.startSec() + S.playhead * app.spb();
    if ((S.p.markers || []).some((m) => Math.abs(m.s - s) < 0.05)) return app.status('There is already a marker here.');
    app.edit((p) => { p.markers = [...(p.markers || []), { id: uid('m'), s, label: `Marker ${(p.markers || []).length + 1}` }]; });
    app.status('Marker added. Shift+[ and Shift+] jump between markers.');
  }
  function jumpMarker(dir) {
    const list = markers(), m = dir > 0 ? list.find((q) => q.b > S.playhead + 1e-3) : list.reverse().find((q) => q.b < S.playhead - 1e-3);
    if (!m) return app.status(dir > 0 ? 'No marker after this point.' : 'No marker before this point.');
    app.seek(m.b); app.status(m.label);
  }
  ruler.addEventListener('contextmenu', (e) => {
    const m = markers().find((q) => Math.abs(q.b - beatAt(e)) * z() < 8); if (!m) return;
    e.preventDefault(); openMenu(e.clientX, e.clientY, [[`Delete ${m.label}`, () => app.edit((p) => { p.markers = p.markers.filter((q) => q.id !== m.id); })]]);
  });
  app.addMarker = addMarker;

  function render() {
    if (!S.track) return;
    const list = drag?.lanes || laneList(), total = app.total(), all = items();
    inner.style.width = Math.max(scroll.clientWidth, total * z() + PAD) + 'px';
    const hs = heights(list);
    labels.innerHTML = list.map((l, i) => labelHtml(l, hs[i])).join('');
    lanes.innerHTML = list.map((l, n) => `<div class="lane" data-lane="${l}" style="height:${hs[n]}px;background:repeating-linear-gradient(90deg,#ffffff0d 0 1px,transparent 1px ${z() * 4}px)">${l === 'A3' ? sounding().map((c) => `<div class="item audio" data-id="${c.id}" style="left:${c.at * z()}px;width:${Math.max(3, c.len * z() - 1)}px"><span>${esc(app.mediaById(c.src).name)} · ${Math.round(c.volume * 100)}%</span></div>`).join('') : l[0] === 'A' ? '<canvas></canvas>' : all.filter((i) => i.lane === l).map(itemHtml).join('')}</div>`).join('');
    const a1 = lanes.querySelector('[data-lane=A1] canvas'); wave(a1, S.buffer, app.startSec(), app.dur(), '#ffffff73', hs[list.indexOf('A1')]);
    const g = a1.getContext('2d'), sx = a1.width / app.dur(); g.fillStyle = '#ffffffaa'; for (const t of S.track.kicks.t) if (t >= app.startSec() && t < app.startSec() + app.dur()) g.fillRect((t - app.startSec()) * sx, 0, 1, 5);
    if (S.vocal) wave(lanes.querySelector('[data-lane=A2] canvas'), S.vocal.buffer, app.startSec() - S.vocal.offset, app.dur(), '#c8a47a', hs[list.indexOf('A2')]);
    for (const l of lanes.children) l.classList.toggle('off', l.dataset.lane[0] === 'A' ? !!(S.p.mute || {})[AUDIO_KEY[l.dataset.lane]] : !!(S.p.hidden || {})[l.dataset.lane[0] === 'T' ? 'T1' : l.dataset.lane]);
    lanes.classList.toggle('lanes-cut', S.tool === 'c');
    if (meter.height !== main.clientHeight) meter.height = main.clientHeight;
    drawRuler(); playhead();
  }
  function itemHtml(i) {
    if (i.kind === 'cue') return `<div class="item cue${i.ref.path === 'camera.shot' && i.ref.k.v === 'wide' ? ' wide' : ''}${S.sel.has(i.id) ? ' sel' : ''}" data-id="${i.id}" style="left:${i.at * z()}px;width:${Math.max(3, i.len * z() - 1)}px${i.rows > 1 ? `;top:calc(${(i.row / i.rows) * 100}% + 1px);bottom:calc(${((i.rows - i.row - 1) / i.rows) * 100}%)` : ''}" title="${esc(i.ref.name)}: click to edit, drag to move, Delete removes"><span>${esc(i.ref.name)}</span>${CUE_KIND[i.ref.path] === 'clip' ? '<i class="h r"></i>' : ''}</div>`;
    const c = i.ref, m = i.kind === 'clip' && app.mediaById(c.src), look = i.kind === 'clip' && String(c.src).startsWith('look:');
    const name = i.kind === 'text' ? (c.kind === 'bar' ? 'Progress bar' : c.kind === 'dots' ? 'Beat dots' : c.text) : i.kind === 'caption' ? c.words.map((w) => w.w).join(' ') : look ? 'U2C ' + c.src.slice(5).toUpperCase() : m ? m.name : 'missing';
    const extra = m ? `;background-image:url(${m.thumb})` : '';
    return `<div class="item ${i.kind}${look ? ' look' : ''}${S.sel.has(i.id) ? ' sel' : ''}" data-id="${i.id}" style="left:${i.at * z()}px;width:${Math.max(3, i.len * z() - 1)}px${extra}" title="${esc(name)}"><span>${esc(name)}</span><i class="l"></i><i class="r"></i></div>`;
  }
  function playhead() {
    if (!S.track) return;
    const x = S.playhead * z(); head.style.left = x + 'px';
    if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - (app.clock.playing ? 30 : 2)) scroll.scrollLeft = x - 40;
    const sec = S.playhead * app.spb(); $('#tc').textContent = $('#tlTc').textContent = timecode(sec); $('#dur').textContent = timecode(app.dur());
    $('#tlBars').textContent = `${Math.floor(S.playhead / 4) + 1}.${Math.floor(S.playhead % 4) + 1}`;
    level(sec);
  }
  function level(sec) { // real peak / RMS of the samples under the playhead
    const g = meter.getContext('2d'), h = meter.height, d = S.buffer.getChannelData(0), a = Math.floor((app.startSec() + sec) * S.buffer.sampleRate);
    let pk = 0, sq = 0, n = 0; if (app.clock.playing) for (let i = a; i < Math.min(d.length, a + 2048); i++) { pk = Math.max(pk, Math.abs(d[i])); sq += d[i] * d[i]; n++; }
    const y = (v) => Math.min(1, Math.max(0, (20 * Math.log10(v + 1e-6) + 48) / 48)) * h;
    g.clearRect(0, 0, 28, h); g.fillStyle = '#111'; g.fillRect(6, 0, 16, h);
    const rms = y(Math.sqrt(sq / (n || 1))), grad = g.createLinearGradient(0, h, 0, 0); grad.addColorStop(0, '#2faa6a'); grad.addColorStop(0.75, '#d9c23d'); grad.addColorStop(1, '#e0523d');
    g.fillStyle = grad; g.fillRect(6, h - rms, 16, rms); g.fillStyle = '#fff'; if (pk > 0) g.fillRect(6, h - y(pk), 16, 1.5);
  }

  const beatAt = (e) => (e.clientX - inner.getBoundingClientRect().left) / z();
  const edges = (skip) => [0, app.total(), S.playhead, ...items().filter((i) => !skip.has(i.id) && i.kind === 'clip').flatMap((i) => [i.at, i.at + i.len])];
  const snap = (b, skip = new Set()) => (S.snapOn ? snapBeat(b, S.p.snap, edges(skip), 7 / z()) : b);

  function splitCaption(p, l, b) {
    const t = app.startSec() + b * app.spb() - (p.capStyle.offset || 0), k = l.words.findIndex((w) => (w.s + w.e) / 2 >= t);
    if (k <= 0) return;
    const rest = l.words.splice(k), right = { id: uid('k'), s: rest[0].s, e: l.e, words: rest };
    l.e = l.words[l.words.length - 1].e; p.captions.splice(p.captions.indexOf(l) + 1, 0, right);
  }
  /** Ctrl+K: the selected items under the playhead, or everything under it when none of the selection is there. */
  function splitAt(b, only = null) {
    const under = items().filter((i) => i.kind !== 'cue' && b > i.at + MIN_LEN / 2 && b < i.at + i.len - MIN_LEN / 2);
    let hit = only ? under.filter((i) => i.id === only) : under.filter((i) => S.sel.has(i.id));
    if (!only && !hit.length) hit = under.filter((i) => i.kind !== 'caption');
    if (!hit.length) return;
    app.edit((p) => {
      for (const i of hit) if (i.kind === 'caption') splitCaption(p, i.ref, b); else splitClip(i.kind === 'clip' ? p.clips : p.texts, i.id, b, app.spb());
    });
  }
  function remove(ripple) {
    if (!S.sel.size || removeCues()) return;
    app.edit((p) => { p.clips = removeClips(p.clips, S.sel, ripple); p.texts = removeClips(p.texts.map((t) => ({ ...t, lane: 'T1' })), S.sel, ripple); p.captions = p.captions.filter((l) => !S.sel.has(l.id)); S.sel.clear(); });
  }

  // ---- clipboard: clips and titles keep their spacing and track
  let clipboard = [];
  const picked = () => items().filter((i) => S.sel.has(i.id) && i.kind !== 'caption' && i.kind !== 'cue');
  function copy() { const sel = picked(), t0 = Math.min(...sel.map((i) => i.at)); if (sel.length) clipboard = sel.map((i) => ({ kind: i.kind, at: i.at - t0, data: JSON.parse(JSON.stringify(i.ref)) })); return sel.length; }
  /** A copied title is the user's own: it stays when the template changes, and no longer follows the Text block. */
  function asCopy(kind, data, over) { const c = { ...JSON.parse(JSON.stringify(data)), ...over }; if (kind === 'text') { c.own = true; delete c.ck; delete c.orig; delete c.role; } return c; }
  function place(list, from) {
    const fits = list.filter((i) => from + i.at < app.total() - MIN_LEN);
    if (!fits.length) return app.status('No room there. The section ends first.');
    app.edit((p) => {
      S.sel.clear();
      for (const i of fits) {
        const at = from + i.at, c = asCopy(i.kind, i.data, { id: uid(i.kind === 'clip' ? 'c' : 't'), at, len: Math.min(i.data.len, app.total() - at) });
        if (i.kind === 'clip') p.clips = overwrite(p.clips, c, app.spb()); else p.texts.push(c);
        S.sel.add(c.id);
      }
    });
  }
  const paste = () => clipboard.length && place(clipboard, snapBeat(S.playhead, 1 / 4));
  function duplicate() { // after the selection, as one block
    const sel = picked(); if (!sel.length) return;
    const t0 = Math.min(...sel.map((i) => i.at)), t1 = Math.max(...sel.map((i) => i.at + i.len));
    place(sel.map((i) => ({ kind: i.kind, at: i.at - t0, data: i.ref })), t1);
  }
  function addMedia(mediaId, lane, at) {
    const m = app.mediaById(mediaId); if (!m) return;
    at = Math.max(0, Math.min(at, app.total() - 1));
    const len = Math.min(8, app.total() - at, m.kind === 'video' ? Math.max(1, Math.floor(m.dur / app.spb())) : 4); if (len < MIN_LEN) return;
    app.edit((p) => { const c = { ...clipDefaults(), lane, src: mediaId, at, len, in: m.kind === 'video' ? m.hot[0] || 0 : 0 }; if (m.kind === 'video') c.in = Math.max(0, Math.min(c.in, m.dur - len * app.spb())); p.clips = overwrite(p.clips, c, app.spb()); S.sel.clear(); S.sel.add(c.id); });
  }

  // ---- in / out: the section of the beat, set from the playhead, on bar lines
  function mark(which) {
    const bar = which === 'in' ? Math.floor(S.playhead / 4 + 1e-6) : Math.ceil(S.playhead / 4 - 1e-6);
    if (which === 'in') app.setSection(S.p.startBar + bar, S.p.bars - bar, true); else app.setSection(S.p.startBar, Math.max(1, bar), true);
    app.status(`Section: bars ${S.p.startBar + 1} to ${S.p.startBar + S.p.bars}.`);
  }
  function addTitle(at = Math.floor(S.playhead)) {
    app.edit((q) => { const t = { id: uid('t'), at: Math.max(0, Math.min(at, app.total() - 1)), len: 0, text: 'your text', own: true, style: 'box', x: 0.5, y: 0.22, size: 64, upper: true, color: '#ffffff' }; t.len = Math.min(8, app.total() - t.at); q.texts.push(t); S.sel.clear(); S.sel.add(t.id); });
  }
  const mute = (k) => app.edit((p) => { p.mute = { ...p.mute, [k]: !(p.mute || {})[k] }; });
  app.addTitle = addTitle;

  // ---- pointer editing
  let drag = null, lastDown = null;
  const laneAt = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest('#lanes .lane')?.dataset.lane;
  lanes.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest('.item'), laneEl = e.target.closest('.lane');
    if (S.tool === 'h') { drag = { mode: 'pan', x: e.clientX, left: scroll.scrollLeft }; }
    else if (!el) { if (!e.shiftKey) S.sel.clear(); app.seek(snap(beatAt(e))); drag = { mode: 'scrub' }; app.changed(); }
    else {
      const id = el.dataset.id, it = items().find((i) => i.id === id);
      if (it.kind === 'cue') {
        S.sel.clear(); S.sel.add(id);
        const r = el.getBoundingClientRect(), resize = CUE_KIND[it.ref.path] === 'clip' && r.right - e.clientX < Math.min(7, r.width / 3);
        drag = { mode: 'cue', resize, id, path: it.ref.path, index: it.ref.index, x: e.clientX, start: beatAt(e), moved: false };
        app.panels.showTab('right', 'props'); render(); app.draw(); lanes.setPointerCapture(e.pointerId); return;
      }
      if (S.tool === 'c') { splitAt(snap(beatAt(e), new Set([id])), id); return; }
      if (e.shiftKey) { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); app.changed(); return; }
      const reselect = S.sel.has(id) && S.sel.size > 1;
      if (!S.sel.has(id)) { S.sel.clear(); S.sel.add(id); }
      const r = el.getBoundingClientRect(), grip = Math.min(7, r.width / 3), edge = laneEl.dataset.lane === 'A3' ? null : e.clientX - r.left < grip ? 'l' : r.right - e.clientX < grip ? 'r' : null;
      drag = { mode: S.tool === 'y' && it.kind === 'clip' ? 'slip' : edge ? 'trim' : 'move', edge, id, x: e.clientX, y: e.clientY, start: beatAt(e), alt: e.altKey, reselect, moved: false };
      const twice = lastDown && lastDown.id === id && e.timeStamp - lastDown.t < 450; lastDown = { id, t: e.timeStamp };
      if (twice) drag.open = true;
      app.panels.render(); render(); app.draw();
    }
    lanes.setPointerCapture(e.pointerId);
  });
  // nothing changes until the pointer really moves: a plain click must not edit, reorder or add an undo step
  function beginDrag() {
    app.begin(); drag.moved = true; drag.lanes = laneList(); // tracks must not appear or vanish under the pointer mid-drag
    if (drag.alt && drag.mode === 'move') { // alt-drag moves copies and leaves the originals
      const copies = picked().map((i) => ({ i, c: asCopy(i.kind, i.ref, { id: uid(i.kind === 'clip' ? 'c' : 't') }) }));
      for (const { i, c } of copies) (i.kind === 'clip' ? S.p.clips : S.p.texts).push(c);
      const main = copies.find((q) => q.i.id === drag.id);
      if (copies.length) { S.sel.clear(); copies.forEach((q) => S.sel.add(q.c.id)); if (main) drag.id = main.c.id; }
    }
    drag.orig = items().filter((i) => S.sel.has(i.id)).map((i) => ({ i, at: i.at, len: i.len, in: i.ref.in, lane: i.lane, s: i.ref.s, e: i.ref.e, words: i.ref.words && JSON.parse(JSON.stringify(i.ref.words)) }));
  }
  const shiftCaption = (l, o, ds, de = ds) => { // move / stretch a caption line in song seconds
    l.s = o.s + ds; l.e = o.e + de; const k = (l.e - l.s) / (o.e - o.s || 1);
    l.words = o.words.map((w) => ({ ...w, s: l.s + (w.s - o.s) * k, e: l.s + (w.e - o.s) * k }));
  };
  lanes.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (drag.mode === 'pan') { scroll.scrollLeft = drag.left - (e.clientX - drag.x); return; }
    if (drag.mode === 'scrub') { app.seek(beatAt(e)); return; }
    if (drag.mode === 'cue') {
      if (!drag.moved) {
        if (Math.abs(e.clientX - drag.x) < 3) return;
        const sheet = cueSheet(); app.begin(); drag.moved = true; drag.sheet = sheet; drag.keys = cueKeys(sheet, drag.path); drag.key = drag.keys[drag.index]; drag.b = drag.key.b; drag.dur = drag.key.dur ?? 1; drag.lanes = laneList();
      }
      const d = beatAt(e) - drag.start, k = drag.key;
      if (drag.resize) k.dur = Math.max(0.25, snap(drag.b + drag.dur + d) - drag.b); else k.b = Math.max(0, Math.min(app.total() - 0.25, snap(drag.b + d)));
      setCues(S.p, drag.sheet, drag.path, drag.keys.slice());
      S.sel.clear(); S.sel.add(`q|${drag.path}|${S.p.lk.tracks[drag.path].keys.indexOf(k)}`);
      render(); app.draw(); return;
    }
    if (!drag.moved) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return; beginDrag(); }
    const main = drag.orig.find((o) => o.i.id === drag.id); if (!main) return;
    const d = beatAt(e) - drag.start, spb = app.spb(), total = app.total(), skip = new Set(S.sel), ref = main.i.ref;
    const media = main.i.kind === 'clip' ? app.mediaById(ref.src) : null, video = media?.kind === 'video';
    if (drag.mode === 'slip') { if (video) { ref.in = Math.max(0, Math.min(Math.max(0, media.dur - ref.len * spb * ref.speed), main.in - d * spb * ref.speed)); app.status(`Slip: starts at ${ref.in.toFixed(2)} s of ${media.name}`); } }
    else if (drag.mode === 'trim') {
      const edgeAt = drag.edge === 'l' ? main.at : main.at + main.len, b = snap(edgeAt + d, skip);
      if (main.i.kind === 'caption') { const ds = (b - edgeAt) * spb; if (drag.edge === 'l') shiftCaption(ref, main, Math.min(ds, main.e - main.s - 0.1), 0); else shiftCaption(ref, main, 0, Math.max(ds, -(main.e - main.s - 0.1))); }
      else {
        Object.assign(ref, { at: main.at, len: main.len }); if (main.in != null) ref.in = main.in;
        trimClip(ref, drag.edge, b, spb, total, video);
        if (video && drag.edge === 'r') ref.len = Math.min(ref.len, Math.max(main.len, (media.dur - (ref.in || 0)) / (spb * (ref.speed || 1)))); // no more frames than the file has
      }
    } else {
      const snapped = snap(main.at + d, skip), byEnd = snap(main.at + main.len + d, skip) - main.len;
      let delta = (Math.abs(snapped - (main.at + d)) <= Math.abs(byEnd - (main.at + d)) ? snapped : byEnd) - main.at;
      const solid = drag.orig.filter((o) => o.i.kind !== 'caption');
      if (solid.length) delta = Math.max(-Math.min(...solid.map((o) => o.at)), Math.min(delta, total - Math.max(...solid.map((o) => o.at + o.len)))); // the selection stays inside the section
      for (const o of drag.orig) {
        if (o.i.kind === 'caption') shiftCaption(o.i.ref, o, delta * spb);
        else o.i.ref.at = o.at + delta;
      }
      const over = laneAt(e);
      if (main.i.kind === 'clip' && over && over[0] === 'V') { // video clips change track together
        const vids = drag.orig.filter((o) => o.i.kind === 'clip'), lv = (o) => +o.lane.slice(1);
        const dl = Math.max(1 - Math.min(...vids.map(lv)), Math.min(4 - Math.max(...vids.map(lv)), +over.slice(1) - lv(main)));
        for (const o of vids) o.i.ref.lane = 'V' + (lv(o) + dl);
      }
    }
    render(); app.draw();
  });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.mode === 'cue') { if (d.moved) app.commit(); else app.seek(d.start); return; }
    if (d.moved) {
      const moving = d.orig.filter((o) => o.i.kind === 'clip').map((o) => o.i.ref), ids = new Set(moving.map((c) => c.id));
      for (const c of moving) S.p.clips = overwrite(S.p.clips.filter((q) => q === c || !ids.has(q.id) || q.lane !== c.lane), c, app.spb()).concat(S.p.clips.filter((q) => q !== c && ids.has(q.id) && q.lane === c.lane));
      app.commit();
    } else {
      if (d.reselect) { S.sel.clear(); S.sel.add(d.id); app.changed(); }
      if (d.open) open(d.id);
    }
  };
  /** Double-click: type into a title or a caption line. (Own timing: the items are redrawn between the two clicks.) */
  function open(id) {
    if (S.p.texts.some((t) => t.id === id)) { app.panels.unfold('Title'); app.panels.showTab('right', 'props'); const a = $('#props textarea'); if (a) { a.focus(); a.select(); } }
    else if (S.p.captions.some((l) => l.id === id)) { app.panels.showTab('right', 'captions'); const i = $(`#captions [data-line="${id}"] input`); if (i) { i.scrollIntoView({ block: 'nearest' }); i.focus(); } }
  }
  lanes.addEventListener('pointerup', end); lanes.addEventListener('pointercancel', end);
  // ---- right-click
  lanes.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const el = e.target.closest('.item'), lane = e.target.closest('.lane')?.dataset.lane, at = snap(beatAt(e));
    if (el?.classList.contains('cue')) {
      const id = el.dataset.id, [, path, i] = id.split('|'); S.sel.clear(); S.sel.add(id); render();
      openMenu(e.clientX, e.clientY, [['Move to playhead', () => editCues(path, (k) => { k[+i].b = Math.floor(S.playhead * 4) / 4; }), ''], ['Delete cue', () => remove(false), 'Del']]);
    } else if (lane?.[0] === 'q') { app.seek(at); addCue(lane, at, e.clientX, e.clientY); }
    else if (el) {
      const id = el.dataset.id; if (!S.sel.has(id)) { S.sel.clear(); S.sel.add(id); app.changed(); }
      const c = S.p.clips.find((q) => q.id === id), video = c && app.mediaById(c.src)?.kind === 'video', set = (fn) => app.edit((p) => p.clips.filter((q) => S.sel.has(q.id)).forEach(fn));
      openMenu(e.clientX, e.clientY, [
        ['Split at playhead', () => splitAt(S.playhead), 'Ctrl+K'], ['Duplicate', duplicate, 'Ctrl+D'], ['Copy', copy, 'Ctrl+C'], ['Paste at playhead', paste, 'Ctrl+V'], null,
        ['Delete', () => remove(false), 'Del'], ['Ripple delete', () => remove(true), 'Shift+Del'],
        ...(c && !String(c.src).startsWith('look:') ? [null, [c.fit === 'cover' ? 'Fit inside frame' : 'Fill frame', () => set((q) => { q.fit = c.fit === 'cover' ? 'contain' : 'cover'; })], [c.punch ? 'Beat punch off' : 'Beat punch on', () => set((q) => { q.punch = !c.punch; })], ['Reset motion', () => set((q) => Object.assign(q, { scale: 1, x: 0, y: 0, fit: 'cover' }))]] : []),
        ...(video ? [[c.volume > 0 ? 'Mute clip sound' : 'Use clip sound', () => set((q) => { q.volume = c.volume > 0 ? 0 : 1; })]] : []),
      ]);
    } else {
      app.seek(at);
      openMenu(e.clientX, e.clientY, [['Paste at playhead', paste, 'Ctrl+V'], ['Add title here', () => addTitle(Math.floor(at))], null, ['Section starts here', () => mark('in'), 'I'], ['Section ends here', () => mark('out'), 'O'],
        ...(AUDIO_KEY[lane] ? [null, [(S.p.mute || {})[AUDIO_KEY[lane]] ? 'Unmute track' : 'Mute track', () => mute(AUDIO_KEY[lane])]] : []),
        ...(lane === 'A2' ? [['Remove vocal', () => app.removeVocal()]] : [])]);
    }
  });
  // the project bin drags onto a lane
  lanes.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/u2c-media')) e.preventDefault(); });
  lanes.addEventListener('drop', (e) => { const id = e.dataTransfer.getData('text/u2c-media'); if (!id) return; e.preventDefault(); e.stopPropagation(); const l = e.target.closest('.lane')?.dataset.lane; addMedia(id, l && l[0] === 'V' ? l : 'V1', Math.max(0, snap(beatAt(e)))); });
  labels.addEventListener('click', (e) => { const { cueadd, cuereset } = e.target.dataset;
    if (cueadd) { const r = e.target.getBoundingClientRect(); addCue(cueadd, S.playhead, r.right, r.bottom); }
    if (cuereset) app.edit((p) => { for (const path of CUE_PATHS[CUE_LANES[cuereset]]) delete p.lk.tracks?.[path]; });
    const { hide, mute: m } = e.target.dataset; if (hide) app.edit((p) => { p.hidden = { ...p.hidden, [hide]: !(p.hidden || {})[hide] }; }); if (m) mute(m); });
  let sizing = null;
  labels.addEventListener('pointerdown', (e) => { if (!e.target.classList.contains('rs')) return; const lab = e.target.parentElement; sizing = { l: lab.dataset.lane, y: e.clientY, h: lab.offsetHeight }; labels.setPointerCapture(e.pointerId); e.preventDefault(); });
  labels.addEventListener('pointermove', (e) => { if (!sizing) return; laneH[sizing.l] = Math.round(Math.max(18, Math.min(220, sizing.h + e.clientY - sizing.y))); render(); });
  let lastRs = null;
  const sized = (e) => {
    if (!sizing) return;
    const s = sizing; sizing = null;
    if (Math.abs(e.clientY - s.y) < 2) { if (lastRs && lastRs.l === s.l && e.timeStamp - lastRs.t < 450) { delete laneH[s.l]; render(); } lastRs = { l: s.l, t: e.timeStamp }; }
    saveLanes();
  };
  labels.addEventListener('pointerup', sized); labels.addEventListener('pointercancel', sized);
  // ---- bar 1
  ruler.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const b = snap(beatAt(e)), sec = app.startSec() + b * app.spb();
    openMenu(e.clientX, e.clientY, [['Set bar 1 here', () => app.setT0(sec)], null, ['Section starts here', () => { app.seek(b); mark('in'); }], ['Section ends here', () => { app.seek(b); mark('out'); }]]);
  });
  let scrub = false;
  ruler.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; scrub = true; ruler.setPointerCapture(e.pointerId); app.seek(snap(beatAt(e))); });
  ruler.addEventListener('pointermove', (e) => { if (scrub) app.seek(snap(beatAt(e))); });
  ruler.addEventListener('pointerup', () => { scrub = false; });
  ruler.addEventListener('pointercancel', () => { scrub = false; });
  scroll.addEventListener('scroll', drawRuler);
  // wheel scrolls along time; with Ctrl/Cmd/Alt it zooms around the pointer
  scroll.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); setZoom(z() * (e.deltaY < 0 ? 1.15 : 0.87), e.clientX - scroll.getBoundingClientRect().left); return; }
    if (!e.shiftKey && main.scrollHeight <= main.clientHeight + 2 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); scroll.scrollLeft += e.deltaY; }
  }, { passive: false });

  /** Zoom keeping the beat under `px` (or the playhead, or the middle) where it is. */
  function setZoom(v, px = null) {
    const inView = S.playhead * z() - scroll.scrollLeft;
    if (px == null) px = inView >= 0 && inView <= scroll.clientWidth ? inView : scroll.clientWidth / 2;
    const b = (scroll.scrollLeft + px) / z();
    S.zoom = Math.max(4, Math.min(200, v)); $('#zoom').value = S.zoom; render(); scroll.scrollLeft = Math.max(0, b * S.zoom - px); drawRuler();
  }
  const fit = () => { setZoom((scroll.clientWidth - PAD) / app.total()); scroll.scrollLeft = 0; };
  const setTool = (t) => { S.tool = t; document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === t)); lanes.classList.toggle('lanes-cut', t === 'c'); lanes.dataset.tool = t; };
  const setSnap = (on) => { S.snapOn = on; $('#snapBtn').setAttribute('aria-pressed', on); };
  const cutPoints = () => [...new Set([0, ...S.p.clips.flatMap((c) => [c.at, c.at + c.len])])].sort((a, b) => a - b);
  function help() {
    const dlg = $('#dlg'), keys = [['Space, J K L', 'Play, back a bar, stop, play'], ['← →  (Shift)', 'One frame (five)'], ['↑ ↓', 'Previous / next cut'], ['Home End', 'Start / end'], ['I  O', 'Section starts / ends at the playhead'], ['M, Shift+[ ]', 'Add a marker, jump between markers'],
      ['V C Y H', 'Selection, Razor, Slip, Hand'], ['S', 'Snap on / off'], ['Ctrl+K', 'Split at the playhead'], ['Del, Shift+Del', 'Delete, ripple delete'], ['Ctrl+C X V D', 'Copy, cut, paste, duplicate'], ['Alt+drag', 'Drag a copy'], ['Alt+← →', 'Nudge selection one snap step'], ['Ctrl+Z, Shift+Ctrl+Z', 'Undo, redo'], ['+  −  \\', 'Zoom in, out, fit'], ['Ctrl+wheel', 'Zoom the timeline at the pointer'], ['Right-click', 'Clip and track actions'],
      ['Ctrl+Shift+K or /', 'Every command and property'], ['Ctrl+S', 'Save the project'], ['F', 'Fullscreen preview'], ['Arrows, Shift', 'Nudge the window picked on the preview'],
      ['Keys: I O', 'Loop in and out'], ['Keys: ;', 'Add or remove a key'], ['Keys: [ ]', 'Previous / next key'], ['Keys: E G Z', 'Curve graph, lane height, zoom to selection'], ['Keys: Q B N T', 'Quantise, easing, magnet, edit target'], ['Keys: R, Shift+R', 'Insert or delete a bar'], ['MPC: 1-4 QWER ASDF ZXCV', 'Play the pads while the MPC is open']];
    dlg.innerHTML = `<h2>Keyboard shortcuts</h2><dl class="keys">${keys.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl><div class="row" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" id="helpClose">Close</button></div>`;
    dlg.querySelector('#helpClose').onclick = () => dlg.close(); dlg.showModal();
  }
  function nudge(dir) {
    const sel = picked(); if (!sel.length) return;
    const step = S.p.snap || 0.25, d = Math.max(-Math.min(...sel.map((i) => i.at)), Math.min(dir * step, app.total() - Math.max(...sel.map((i) => i.at + i.len))));
    if (!d) return;
    app.edit(() => { for (const i of sel) i.ref.at += d; for (const i of sel) if (i.kind === 'clip') S.p.clips = overwrite(S.p.clips, i.ref, app.spb()); });
  }

  document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $('#zoom').addEventListener('input', (e) => setZoom(+e.target.value));
  $('#fitBtn').onclick = fit;
  $('#snapBtn').onclick = () => setSnap(!S.snapOn);
  $('#snapStep').addEventListener('change', (e) => { app.edit((p) => { p.snap = +e.target.value; }); e.target.blur(); });
  $('#splitBtn').onclick = () => splitAt(S.playhead);
  $('#delBtn').onclick = () => remove(false);
  $('#helpBtn').onclick = help;
  $('#markBtn').onclick = addMarker; $('#markPrev').onclick = () => jumpMarker(-1); $('#markNext').onclick = () => jumpMarker(1);
  const frame = () => 1 / 30 / app.spb();
  $('#play').onclick = () => app.toggle();
  $('#toStart').onclick = () => app.seek(0); $('#toEnd').onclick = () => app.seek(app.total());
  $('#back').onclick = () => app.seek(S.playhead - frame()); $('#fwd').onclick = () => app.seek(S.playhead + frame());
  addEventListener('keydown', (e) => {
    if (!S.track || e.defaultPrevented || e.target.matches('input:not([type=range]), textarea, select') || $('#dlg').open) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    let used = true;
    if (mod && k === 'z') e.shiftKey ? app.redo() : app.undo();
    else if (mod && k === 'y') app.redo();
    else if (mod && k === 'k') splitAt(S.playhead);
    else if (mod && k === 'd') duplicate();
    else if (mod && k === 'c') used = !!copy();
    else if (mod && k === 'x') { used = !!copy(); if (used) remove(false); }
    else if (mod && k === 'v') { used = !!clipboard.length; paste(); }
    else if (mod && k === 'a') { items().forEach((i) => S.sel.add(i.id)); app.changed(); }
    else if (mod) used = false;
    else if (e.altKey && (k === 'arrowleft' || k === 'arrowright')) nudge(k === 'arrowleft' ? -1 : 1);
    else if (k === ' ') app.toggle();
    else if (k === 'k') { if (app.clock.playing) app.toggle(); }
    else if (k === 'l') { if (!app.clock.playing) app.toggle(); }
    else if (k === 'j') app.seek(S.playhead - 4);
    else if (k === 'm') addMarker();
    else if (e.shiftKey && (k === '{' || k === '}' || e.code === 'BracketLeft' || e.code === 'BracketRight')) jumpMarker(k === '{' || e.code === 'BracketLeft' ? -1 : 1);
    else if (k === 'i') mark('in');
    else if (k === 'o') mark('out');
    else if (k === 'arrowleft') app.seek(S.playhead - frame() * (e.shiftKey ? 5 : 1));
    else if (k === 'arrowright') app.seek(S.playhead + frame() * (e.shiftKey ? 5 : 1));
    else if (k === 'arrowup') app.seek([...cutPoints()].reverse().find((b) => b < S.playhead - 1e-3) ?? 0);
    else if (k === 'arrowdown') app.seek(cutPoints().find((b) => b > S.playhead + 1e-3) ?? app.total());
    else if (k === 'home') app.seek(0);
    else if (k === 'end') app.seek(app.total());
    else if (k.length === 1 && 'vcyh'.includes(k)) setTool(k);
    else if (k === 's') setSnap(!S.snapOn);
    else if (k === 'delete' || k === 'backspace') remove(e.shiftKey);
    else if (k === '+' || k === '=') setZoom(z() * 1.25);
    else if (k === '-') setZoom(z() * 0.8);
    else if (k === '\\') fit();
    else if (k === '?') help();
    else if (k === 'escape') { S.sel.clear(); app.changed(); }
    else used = false;
    if (used) e.preventDefault();
  });
  const watch = new ResizeObserver(() => S.track && render()); watch.observe(scroll); watch.observe(main);
  return { render, playhead, fit, setZoom, splitAt, remove, addMedia, markers, removeCues, cueSheet };
}
