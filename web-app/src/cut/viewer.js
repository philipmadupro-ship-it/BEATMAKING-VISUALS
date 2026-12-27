// The program monitor's extra controls: loop, volume, guides, preview size, fullscreen, A/B compare, filmstrip, audio
// scrubbing, and moving or resizing the look's own windows and text pop-ups directly on the picture.
import * as LK from './lookopts.js';
import { ASPECTS } from './model.js';
import { drawFrame } from './render.js';
import { WIN_NAMES } from '../ui/shotlist.js';

const $ = (s) => document.querySelector(s);
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const RES = [[1, 'Full'], [0.5, 'Half'], [0.25, 'Quarter']];
const GUIDES = [['off', 'No guides'], ['safe', 'Safe zones'], ['center', 'Centre lines'], ['thirds', 'Thirds'], ['action', 'Action safe 93%'], ['title', 'Title safe 90%']];
const nameOf = (id) => WIN_NAMES[id] || (id === 'now' ? 'Now playing' : id);
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Move or resize a rect [x, y, w, h] by a drag of (dx, dy) on handle `hd` ('' = the body). */
export function dragRect(r, hd, dx, dy, keep = false) {
  if (!hd) return [Math.round(r[0] + dx), Math.round(r[1] + dy), r[2], r[3]];
  const sx = hd.includes('e') ? 1 : hd.includes('w') ? -1 : 0, sy = hd.includes('s') ? 1 : hd.includes('n') ? -1 : 0;
  let w = Math.max(60, r[2] + sx * dx), hh = Math.max(60, r[3] + sy * dy);
  if (keep) { const k = sx && sy ? Math.max(w / r[2], hh / r[3]) : sx ? w / r[2] : hh / r[3]; w = r[2] * k; hh = r[3] * k; }
  return [Math.round(sx < 0 ? r[0] + r[2] - w : r[0]), Math.round(sy < 0 ? r[1] + r[3] - hh : r[1]), Math.round(w), Math.round(hh)];
}

export function createViewer(app) {
  const S = app.S, sx = app.sx, view = $('#view'), frame = $('#frame');
  const prefs = { loop: true, volume: 1, guide: 'off', res: 0.5, strip: false };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('u2c.cut.view'))); } catch {}
  const save = () => localStorage.setItem('u2c.cut.view', JSON.stringify(prefs));
  app.res = prefs.res; app.loopOn = prefs.loop;

  // ---- controls in the transport
  const bar = h(`<div class="viewbar" role="toolbar" aria-label="View">
    <button class="btn small" id="loopBtn" title="Loop the section while playing">Loop</button>
    <label class="vol" title="Preview volume">Vol <input type="range" id="vol" aria-label="Volume" min="0" max="1" step="0.05"></label>
    <select id="guideSel" aria-label="Guides">${GUIDES.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select>
    <select id="resSel" aria-label="Preview resolution">${RES.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select>
    <button class="btn small" id="abHold" title="Keep what you see now as version B">Hold B</button>
    <button class="btn small" id="abBtn" title="Compare with version B: drag the line" disabled>A / B</button>
    <button class="btn small" id="stripBtn" title="Thumbnails of the whole section">Filmstrip</button>
    <button class="btn small" id="fullBtn" title="Fullscreen preview (F)">Fullscreen</button>
  </div>`);
  $('#monitor .transport').after(bar);
  const strip = h('<div class="strip" id="strip" hidden aria-label="Filmstrip"></div>'); bar.after(strip);
  const guides = h('<div class="guides" aria-hidden="true"></div>'); frame.append(guides);

  const apply = () => {
    $('#loopBtn').setAttribute('aria-pressed', prefs.loop); $('#vol').value = prefs.volume; $('#guideSel').value = prefs.guide; $('#resSel').value = prefs.res;
    $('#stripBtn').setAttribute('aria-pressed', prefs.strip); strip.hidden = !prefs.strip;
    $('#safe').hidden = prefs.guide !== 'safe'; $('#safeBtn').setAttribute('aria-pressed', prefs.guide === 'safe');
    const line = (s) => `<i style="${s}"></i>`, box = (p) => `<b style="inset:${(100 - p) / 2}%"></b>`;
    guides.innerHTML = prefs.guide === 'center' ? line('left:50%;top:0;bottom:0;width:1px') + line('top:50%;left:0;right:0;height:1px')
      : prefs.guide === 'thirds' ? [33.333, 66.667].map((v) => line(`left:${v}%;top:0;bottom:0;width:1px`) + line(`top:${v}%;left:0;right:0;height:1px`)).join('')
        : prefs.guide === 'action' ? box(93) : prefs.guide === 'title' ? box(90) : '';
  };
  const set = (k, v) => { prefs[k] = v; save(); apply(); };
  $('#loopBtn').onclick = () => { set('loop', !prefs.loop); app.loopOn = prefs.loop; if (app.clock.playing) { app.toggle(); app.toggle(); } };
  $('#vol').oninput = (e) => { prefs.volume = +e.target.value; save(); app.clock.setVolume(prefs.volume * 0.9); };
  $('#guideSel').onchange = (e) => { set('guide', e.target.value); e.target.blur(); };
  $('#safeBtn').onclick = () => set('guide', prefs.guide === 'safe' ? 'off' : 'safe');
  $('#resSel').onchange = (e) => { set('res', +e.target.value); app.res = prefs.res; e.target.blur(); app.draw(); };
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : $('#monitor').requestFullscreen().catch(() => app.status('This browser would not go fullscreen.')));
  $('#fullBtn').onclick = fullscreen;
  app.clock.setVolume(prefs.volume * 0.9);

  // ---- A / B
  let b = null, comparing = false, wipe = 0.5;
  const bCanvas = document.createElement('canvas');
  const hold = () => { b = JSON.parse(JSON.stringify(S.p)); $('#abBtn').disabled = false; app.status('Version B is held. Change something, then press A / B.'); app.draw(); };
  const compare = (v = !comparing) => { if (!b) return; comparing = v; $('#abBtn').setAttribute('aria-pressed', v); app.draw(); };
  $('#abHold').onclick = hold; $('#abBtn').onclick = () => compare();
  app.overlay = (g, env) => {
    if (!comparing || !b) return;
    if (bCanvas.width !== view.width || bCanvas.height !== view.height) { bCanvas.width = view.width; bCanvas.height = view.height; }
    const now = S.p; S.p = b;
    try { drawFrame(bCanvas.getContext('2d'), b, Math.min(S.playhead, app.total() - 1e-3), env, view.width, view.height); } finally { S.p = now; }
    const x = Math.round(wipe * view.width);
    g.drawImage(bCanvas, x, 0, view.width - x, view.height, x, 0, view.width - x, view.height);
    g.fillStyle = '#fff'; g.fillRect(x - 1, 0, 2, view.height);
    g.font = `600 ${Math.round(view.width * 0.035)}px sans-serif`; g.textBaseline = 'top'; g.textAlign = 'right'; g.fillText('A', x - 10, 10); g.textAlign = 'left'; g.fillText('B', x + 10, 10);
  };

  // ---- filmstrip: eight stills of the section, a click goes there
  let stripKey = '', stripT = 0, stripBusy = false;
  async function drawStrip() {
    if (!prefs.strip || stripBusy || app.clock.playing || app.exporting || !S.track) return;
    const k = JSON.stringify([S.p, app.startSec(), app.dur()]);
    if (k === stripKey) return;
    stripBusy = true;
    const a = ASPECTS[S.p.aspect], hh = 76, w = Math.round(hh * a.W / a.H), n = 10, own = new Map(), cells = [];
    for (let i = 0; i < n; i++) {
      const beat = Math.min(app.total() - 1e-3, (i + 0.1) * app.total() / n), cv = await app.still(S.p, beat, w, hh, own), cell = h(`<button title="Go to ${(beat * app.spb()).toFixed(1)} s"></button>`);
      cell.append(cv); cell.onclick = () => app.seek(beat); cells.push(cell);
    }
    for (const v of own.values()) { v.removeAttribute('src'); v.load(); }
    strip.replaceChildren(...cells); stripKey = k; stripBusy = false;
  }
  const stripSoon = () => { clearTimeout(stripT); stripT = setTimeout(() => drawStrip().catch((e) => { stripBusy = false; console.warn(e); }), 500); };
  $('#stripBtn').onclick = () => { set('strip', !prefs.strip); stripSoon(); };

  // ---- hearing the spot you drag over in the ruler
  let scrubbing = false, lastGrain = 0;
  $('#ruler').addEventListener('pointerdown', () => { scrubbing = true; }, true);
  addEventListener('pointerup', () => { scrubbing = false; }, true);
  app.grain = () => {
    if (!scrubbing || app.clock.playing || !S.buffer || S.p.mute?.beat) return;
    const now = performance.now(); if (now - lastGrain < 60) return; lastGrain = now;
    const ac = app.clock.ctx, src = ac.createBufferSource(), g = ac.createGain(), t = ac.currentTime;
    ac.resume(); src.buffer = S.buffer; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(prefs.volume * 0.8, t + 0.01); g.gain.linearRampToValueAtTime(0, t + 0.09);
    src.connect(g); g.connect(ac.destination); src.start(t, app.startSec() + S.playhead * app.spb(), 0.1);
    app.lastGrain = app.startSec() + S.playhead * app.spb();
  };

  // ---- the look's windows and text pop-ups, moved on the picture
  let pick = null, drag = null;   // pick: { id } for a window, { kid } for a text pop-up
  const box = h(`<div class="pick" hidden>${HANDLES.map((d) => `<i class="th th-${d}" data-h="${d}"></i>`).join('')}</div>`);
  const tools = h('<div class="pickbar" role="toolbar" aria-label="Selected window" hidden><b></b><button data-a="edit">Properties</button><button data-a="hide">Hide</button><button data-a="reset">Reset place</button><button data-a="done">Done</button></div>');
  frame.append(box, tools);
  const lookClip = () => S.p.clips.find((c) => LK.look(c.src) && S.playhead >= c.at - 1e-6 && S.playhead < c.at + c.len);
  const usable = () => !app.clock.playing && S.p.aspect !== '45' && lookClip() && sx.sync();
  const size = () => { const a = ASPECTS[S.p.aspect]; return { W: a.W, H: a.H }; };
  const cam = () => { const { W, H } = size(); return app.looks.info().cam || { x: W / 2, y: H / 2, z: 1 }; };
  const rects = () => app.looks.film().rects(sx.cues.ev(), S.playhead, LK.look(lookClip().src));
  const value = (path, d) => sx.cues.ev().value(path, S.playhead, d);
  function point(e) { const r = view.getBoundingClientRect(), { W, H } = size(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H, c = cam(); return { x: (x - W / 2) / c.z + c.x, y: (y - H / 2) / c.z + c.y, fx: x, fy: y }; }
  const place = (r) => { const { W, H } = size(), c = cam(); Object.assign(box.style, { left: ((r[0] - c.x) * c.z + W / 2) / W * 100 + '%', top: ((r[1] - c.y) * c.z + H / 2) / H * 100 + '%', width: r[2] * c.z / W * 100 + '%', height: r[3] * c.z / H * 100 + '%' }); };
  function textBoxes() {
    const { W, H } = size();
    return sx.cues.ev().clipsAt('text.cue', S.playhead).map((k) => { const sz = +k.size || 72, w = Math.max(sz, Math.min(W * 0.96, String(k.v || '').length * sz * 0.62)) + 32, hh = sz * 1.35 + 24, x = (k.x ?? 0.5) * W, y = (k.y ?? 0.5) * H; return { kid: k.id, r: [k.align === 'left' ? x - 16 : k.align === 'right' ? x - w + 16 : x - w / 2, y - hh / 2, w, hh] }; });
  }
  const inside = (x, y, r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
  function pickAt(pt) {
    const t = textBoxes().find((q) => inside(pt.fx, pt.fy, q.r));
    if (t) return { kid: t.kid };
    let best = null;
    for (const [id, r] of Object.entries(rects())) if (value(`win.${id}.visible`, true) !== false && !sx.cues.sheet.meta.locks?.['win.' + id] && inside(pt.x, pt.y, r) && (!best || r[2] * r[3] < best.area)) best = { id, area: r[2] * r[3] };
    return best && { id: best.id };
  }
  const rectOf = (p) => (p.kid ? textBoxes().find((q) => q.kid === p.kid)?.r : rects()[p.id]);
  function show() {
    const r = pick && usable() ? rectOf(pick) : null;
    box.hidden = tools.hidden = !r;
    if (!r) return;
    if (pick.kid) { const { W, H } = size(); Object.assign(box.style, { left: r[0] / W * 100 + '%', top: r[1] / H * 100 + '%', width: r[2] / W * 100 + '%', height: r[3] / H * 100 + '%' }); }
    else place(r);
    box.classList.toggle('text', !!pick.kid);
    tools.firstElementChild.textContent = pick.kid ? 'Text pop-up' : nameOf(pick.id);
    tools.querySelector('[data-a=hide]').hidden = tools.querySelector('[data-a=reset]').hidden = !!pick.kid;
  }
  const write = (id, r) => ['x', 'y', 'w', 'h'].forEach((k, i) => { if (value(`win.${id}.${k}`, null) !== r[i]) sx.actions.setProp(`win.${id}.${k}`, r[i], true); });
  function begin(e, hd) {
    e.preventDefault(); e.stopPropagation();
    const pt = point(e), r = rectOf(pick); if (!r) return;
    const key = pick.kid && sx.cues.ev().clipsAt('text.cue', S.playhead).find((k) => k.id === pick.kid);
    drag = { hd, pt, r, sx: e.clientX, sy: e.clientY, moved: false, x: key?.x ?? 0.5, y: key?.y ?? 0.5, pid: e.pointerId };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end);
  }
  function move(e) {
    if (!drag) return;
    const d = drag, pt = point(e);
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 3) return;
    d.moved = true;
    if (pick.kid) {
      const { W, H } = size(), nx = Math.round((d.x + (pt.fx - d.pt.fx) / W) * 1000) / 1000, ny = Math.round((d.y + (pt.fy - d.pt.fy) / H) * 1000) / 1000;
      sx.cues.begin(); sx.cues.preview((s) => { for (const t of s.tracks) if (t.path === 'text.cue') for (const q of t.keys) if (q.id === pick.kid) { q.x = nx; q.y = ny; t.auto = false; } });
    } else write(pick.id, dragRect(d.r, d.hd, pt.x - d.pt.x, pt.y - d.pt.y, e.shiftKey));
    show();
  }
  function end() {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end);
    if (drag?.moved) sx.cues.commit(pick.kid ? 'move text' : `${drag.hd ? 'resize' : 'move'} ${nameOf(pick.id)}`);
    drag = null; show();
  }
  box.addEventListener('pointerdown', (e) => begin(e, e.target.dataset.h || ''));
  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const r = view.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (comparing && Math.abs(x - wipe) < 0.04) {
      e.preventDefault(); e.stopImmediatePropagation();
      const slide = (ev) => { wipe = Math.max(0.02, Math.min(0.98, (ev.clientX - r.left) / r.width)); app.draw(); };
      const stop = () => { window.removeEventListener('pointermove', slide); window.removeEventListener('pointerup', stop); };
      window.addEventListener('pointermove', slide); window.addEventListener('pointerup', stop); return;
    }
    // titles, captions and footage keep Cut's own handling; only the look underneath is taken over
    const top = [...S.hits].reverse().find((q) => inside(x * view.width, y * view.height, q.box));
    const clip = top && S.p.clips.find((c) => c.id === top.id);
    if ((top && !clip) || (clip && !LK.look(clip.src)) || !usable()) { pick = null; show(); return; }
    const found = pickAt(point(e));
    pick = found;
    if (!found) { show(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    S.sel.clear(); S.sel.add(lookClip().id); app.changed();
    begin(e, ''); show();
  }, true);
  tools.addEventListener('pointerdown', (e) => e.stopPropagation());
  tools.addEventListener('click', (e) => {
    const a = e.target.dataset.a; if (!a || !pick) return;
    if (a === 'done') pick = null;
    else if (a === 'edit') { app.openKeys(); setTimeout(() => sx.inspector?.showElement(pick?.kid ? 'text' : 'win.' + pick.id), 300); }
    else if (a === 'hide') { sx.actions.setProp(`win.${pick.id}.visible`, false); pick = null; }
    else if (a === 'reset') { const id = pick.id; sx.edit((s) => { for (const k of ['x', 'y', 'w', 'h']) { delete s.base[`win.${id}.${k}`]; s.tracks = s.tracks.filter((t) => t.path !== `win.${id}.${k}`); } }, 'reset window'); }
    show(); app.draw();
  });
  // arrows nudge the picked window (Shift: ten pixels); Escape lets go. F is fullscreen.
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || $('#dlg').open || e.target.matches?.('input, textarea, select')) return;
    if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); fullscreen(); return; }
    if (!pick || box.hidden) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Escape') { pick = null; show(); }
    else if (d && pick.id) { const r = rects()[pick.id], k = e.shiftKey ? 10 : 1; write(pick.id, [r[0] + d[0] * k, r[1] + d[1] * k, r[2], r[3]]); sx.cues.commit('nudge window'); show(); }
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  apply();
  return { prefs, hold, compare, fullscreen, show, refresh() { show(); stripSoon(); }, get pick() { return pick; }, setGuide: (g) => set('guide', g), setLoop: (v) => { if (v !== prefs.loop) $('#loopBtn').click(); }, toggleStrip: () => $('#stripBtn').click() };
}
