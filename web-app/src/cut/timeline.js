// The timeline: ruler in bars, video / text / caption lanes, audio lanes, tools (Selection, Razor, Slip, Hand).
import { VIDEO_LANES, activeAt, snapBeat, splitClip, trimClip, removeClips, overwrite, uid, clipDefaults, MIN_LEN } from './model.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const timecode = (sec, fps = 30) => { const f = Math.max(0, Math.round(sec * fps)), p = (n) => String(n).padStart(2, '0'); return `${p(Math.floor(f / fps / 60))}:${p(Math.floor(f / fps) % 60)}:${p(f % fps)}`; };
const PAD = 40;

export function createTimeline(app) {
  const S = app.S, scroll = $('#tlScroll'), inner = $('#tlInner'), lanes = $('#lanes'), labels = $('#tlLabels'), ruler = $('#ruler'), head = $('#playhead'), meter = $('#meter');
  const z = () => S.zoom;
  const capBeat = (songSec) => (songSec + (S.p.capStyle.offset || 0) - app.startSec()) / app.spb();

  /** Everything that sits on a lane, as {id, lane, at, len, kind, ref}. */
  function items() {
    const out = S.p.clips.map((c) => ({ id: c.id, lane: c.lane, at: c.at, len: c.len, kind: 'clip', ref: c }));
    for (const t of S.p.texts) out.push({ id: t.id, lane: 'T1', at: t.at, len: t.len, kind: 'text', ref: t });
    for (const l of S.p.captions) { const at = capBeat(l.s), end = capBeat(l.e); if (end > 0 && at < app.total()) out.push({ id: l.id, lane: 'CC', at, len: end - at, kind: 'caption', ref: l }); }
    return out;
  }
  const laneList = () => {
    const top = Math.max(2, ...S.p.clips.map((c) => +c.lane.slice(1) || 1));
    return ['CC', 'T1', ...VIDEO_LANES.filter((l) => +l.slice(1) <= top), 'A1', ...(S.vocal ? ['A2'] : [])];
  };

  function wave(canvas, buffer, fromSec, secs, color) {
    const w = Math.min(16000, Math.max(1, Math.round(app.total() * z()))), h = 56; canvas.width = w; canvas.height = h; canvas.style.width = app.total() * z() + 'px';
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
    for (const q of drop || []) { const at = (q.bar - 1 + S.track.song.startIdx - S.p.startBar) * 4, len = q.bars * 4; if (at + len <= 0 || at >= total) continue; const x = Math.max(0, at) * z() - x0; g.fillStyle = q.label === 'drop' ? '#1473e6' : '#3a3a3a'; g.fillRect(x, 0, (Math.min(total, at + len) - Math.max(0, at)) * z() - 1, 11); g.fillStyle = '#fff'; g.fillText(q.label, x + 4, 9); }
    for (let b = 0; b <= total; b++) {
      const x = b * z() - x0; if (x < -30 || x > w + 30) continue;
      const bar = b % 4 === 0; if (!bar && z() < 12) continue;
      g.fillStyle = bar ? '#9a9a9a' : '#4a4a4a'; g.fillRect(x, bar ? 22 : 28, 1, bar ? 12 : 6);
      if (bar && (z() > 9 || b % 16 === 0)) { g.fillStyle = '#9a9a9a'; g.fillText(String(S.p.startBar + b / 4 + 1), x + 3, 22); }
    }
  }
  function render() {
    if (!S.track) return;
    const list = laneList(), total = app.total(), all = items();
    inner.style.width = Math.max(scroll.clientWidth, total * z() + PAD) + 'px';
    labels.innerHTML = list.map((l) => `<div class="lab" data-lane="${l}">${l === 'CC' ? 'Captions' : l === 'T1' ? 'Titles' : l === 'A1' ? 'Beat' : l === 'A2' ? 'Vocal' : l}${l[0] === 'A' ? '' : `<button data-hide="${l}" aria-pressed="${!(S.p.hidden || {})[l]}" title="Show or hide this track">👁</button>`}</div>`).join('');
    lanes.innerHTML = list.map((l) => `<div class="lane" data-lane="${l}" style="background:repeating-linear-gradient(90deg,#ffffff0d 0 1px,transparent 1px ${z() * 4}px)">${l[0] === 'A' ? '<canvas></canvas>' : all.filter((i) => i.lane === l).map(itemHtml).join('')}</div>`).join('');
    const a1 = lanes.querySelector('[data-lane=A1] canvas'); wave(a1, S.buffer, app.startSec(), app.dur(), '#3fbf9d');
    const g = a1.getContext('2d'), sx = a1.width / app.dur(); g.fillStyle = '#ffffffaa'; for (const t of S.track.kicks.t) if (t >= app.startSec() && t < app.startSec() + app.dur()) g.fillRect((t - app.startSec()) * sx, 0, 1, 5);
    if (S.vocal) wave(lanes.querySelector('[data-lane=A2] canvas'), S.vocal.buffer, app.startSec() - S.vocal.offset, app.dur(), '#c9a24c');
    lanes.classList.toggle('lanes-cut', S.tool === 'c');
    drawRuler(); playhead();
  }
  function itemHtml(i) {
    const c = i.ref, m = i.kind === 'clip' && app.mediaById(c.src), look = i.kind === 'clip' && String(c.src).startsWith('look:');
    const name = i.kind === 'text' ? c.text : i.kind === 'caption' ? c.words.map((w) => w.w).join(' ') : look ? 'U2C ' + c.src.slice(5).toUpperCase() : m ? m.name : 'missing';
    const extra = m ? `;background-image:url(${m.thumb})` : '';
    return `<div class="item ${i.kind}${look ? ' look' : ''}${S.sel.has(i.id) ? ' sel' : ''}" data-id="${i.id}" style="left:${i.at * z()}px;width:${Math.max(3, i.len * z() - 1)}px${extra}" title="${esc(name)}"><span>${esc(name)}</span><i class="l"></i><i class="r"></i></div>`;
  }
  function playhead() {
    if (!S.track) return;
    const x = S.playhead * z(); head.style.left = x + 'px';
    if (app.clock.playing && (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 30)) scroll.scrollLeft = x - 40;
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

  function splitAt(b, only = null) {
    app.edit((p) => {
      for (const c of [...p.clips]) if (only ? c.id === only : (S.sel.size ? S.sel.has(c.id) : true)) splitClip(p.clips, c.id, b, app.spb());
      for (const t of [...p.texts]) if (only ? t.id === only : (S.sel.size ? S.sel.has(t.id) : true)) splitClip(p.texts, t.id, b, app.spb());
    });
  }
  function remove(ripple) {
    if (!S.sel.size) return;
    app.edit((p) => { p.clips = removeClips(p.clips, S.sel, ripple); p.texts = removeClips(p.texts.map((t) => ({ ...t, lane: 'T1' })), S.sel, ripple); p.captions = p.captions.filter((l) => !S.sel.has(l.id)); S.sel.clear(); });
  }
  function duplicate() {
    app.edit((p) => {
      const copies = p.clips.filter((c) => S.sel.has(c.id)).map((c) => ({ ...c, id: uid(), at: c.at + c.len }));
      for (const c of copies) if (c.at < app.total()) { c.len = Math.min(c.len, app.total() - c.at); p.clips = overwrite(p.clips, c, app.spb()); }
      if (copies.length) { S.sel.clear(); copies.forEach((c) => S.sel.add(c.id)); }
    });
  }
  function addMedia(mediaId, lane, at) {
    const m = app.mediaById(mediaId); if (!m) return;
    const len = Math.min(8, app.total() - at, m.kind === 'video' ? Math.max(1, Math.floor(m.dur / app.spb())) : 4); if (len < MIN_LEN) return;
    app.edit((p) => { const c = { ...clipDefaults(), lane, src: mediaId, at, len, in: m.kind === 'video' ? m.hot[0] || 0 : 0 }; if (m.kind === 'video') c.in = Math.min(c.in, Math.max(0, m.dur - len * app.spb())); p.clips = overwrite(p.clips, c, app.spb()); S.sel.clear(); S.sel.add(c.id); });
  }

  // ---- pointer editing
  let drag = null;
  lanes.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest('.item'), laneEl = e.target.closest('.lane');
    if (S.tool === 'h') { drag = { mode: 'pan', x: e.clientX, left: scroll.scrollLeft }; }
    else if (!el) { if (!e.shiftKey) S.sel.clear(); app.seek(snap(beatAt(e))); drag = { mode: 'scrub' }; app.changed(); }
    else {
      const id = el.dataset.id, it = items().find((i) => i.id === id);
      if (S.tool === 'c') { splitAt(snap(beatAt(e), new Set([id])), id); return; }
      if (e.shiftKey) { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); app.changed(); return; }
      if (!S.sel.has(id)) { S.sel.clear(); S.sel.add(id); }
      const r = el.getBoundingClientRect(), edge = e.clientX - r.left < 7 ? 'l' : r.right - e.clientX < 7 ? 'r' : null;
      app.begin();
      if (e.altKey && it.kind === 'clip') { const c = { ...it.ref, id: uid() }; S.p.clips.push(c); S.sel.clear(); S.sel.add(c.id); it.id = c.id; it.ref = c; }
      drag = { mode: S.tool === 'y' && it.kind === 'clip' ? 'slip' : edge ? 'trim' : 'move', edge, it, start: beatAt(e), lane: laneEl.dataset.lane,
        orig: items().filter((i) => S.sel.has(i.id)).map((i) => ({ i, at: i.at, len: i.len, in: i.ref.in, s: i.ref.s, e: i.ref.e, words: i.ref.words && JSON.parse(JSON.stringify(i.ref.words)) })) };
      app.panels.render(); render(); app.draw();
    }
    lanes.setPointerCapture(e.pointerId);
  });
  const shiftCaption = (l, o, ds, de = ds) => { // move / stretch a caption line in song seconds
    l.s = o.s + ds; l.e = o.e + de; const k = (l.e - l.s) / (o.e - o.s || 1);
    l.words = o.words.map((w) => ({ ...w, s: l.s + (w.s - o.s) * k, e: l.s + (w.e - o.s) * k }));
  };
  lanes.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (drag.mode === 'pan') { scroll.scrollLeft = drag.left - (e.clientX - drag.x); return; }
    if (drag.mode === 'scrub') { app.seek(beatAt(e)); return; }
    const d = beatAt(e) - drag.start, spb = app.spb(), skip = new Set(S.sel), main = drag.orig.find((o) => o.i.id === drag.it.id), ref = drag.it.ref;
    if (drag.mode === 'slip') { const m = app.mediaById(ref.src); if (m && m.kind === 'video') ref.in = Math.max(0, Math.min(Math.max(0, m.dur - ref.len * spb * ref.speed), main.in - d * spb * ref.speed)); }
    else if (drag.mode === 'trim') {
      const b = snap((drag.edge === 'l' ? main.at : main.at + main.len) + d, skip);
      if (drag.it.kind === 'caption') { const ds = (b - (drag.edge === 'l' ? main.at : main.at + main.len)) * spb; if (drag.edge === 'l') shiftCaption(ref, main, Math.min(ds, main.e - main.s - 0.1), 0); else shiftCaption(ref, main, 0, Math.max(ds, -(main.e - main.s - 0.1))); }
      else { Object.assign(ref, { at: main.at, len: main.len }); if (main.in != null) ref.in = main.in; trimClip(ref, drag.edge, b, spb, app.total()); }
    } else {
      const snapped = snap(main.at + d, skip), byEnd = snap(main.at + main.len + d, skip) - main.len;
      let delta = (Math.abs(snapped - (main.at + d)) <= Math.abs(byEnd - (main.at + d)) ? snapped : byEnd) - main.at;
      delta = Math.max(delta, -Math.min(...drag.orig.filter((o) => o.i.kind !== 'caption').map((o) => o.at), Infinity));
      for (const o of drag.orig) {
        if (o.i.kind === 'caption') shiftCaption(o.i.ref, o, delta * spb);
        else o.i.ref.at = Math.max(0, Math.min(app.total() - MIN_LEN, o.at + delta));
      }
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.lane')?.dataset.lane;
      if (drag.it.kind === 'clip' && drag.orig.length === 1 && over && over[0] === 'V') ref.lane = over;
    }
    render(); app.draw();
  });
  const end = () => {
    if (!drag) return;
    if (['move', 'trim', 'slip'].includes(drag.mode)) {
      for (const o of drag.orig) if (o.i.kind === 'clip') { const c = o.i.ref; c.len = Math.min(c.len, app.total() - c.at); S.p.clips = overwrite(S.p.clips, c, app.spb()); }
      app.commit();
    }
    drag = null;
  };
  lanes.addEventListener('pointerup', end); lanes.addEventListener('pointercancel', end);
  // the project bin drags onto a lane
  lanes.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/u2c-media')) e.preventDefault(); });
  lanes.addEventListener('drop', (e) => { const id = e.dataTransfer.getData('text/u2c-media'); if (!id) return; e.preventDefault(); e.stopPropagation(); const l = e.target.closest('.lane')?.dataset.lane; addMedia(id, l && l[0] === 'V' ? l : 'V1', Math.max(0, snap(beatAt(e)))); });
  labels.addEventListener('click', (e) => { const l = e.target.dataset.hide; if (l) app.edit((p) => { p.hidden = { ...p.hidden, [l]: !(p.hidden || {})[l] }; }); });
  let scrub = false;
  ruler.addEventListener('pointerdown', (e) => { scrub = true; ruler.setPointerCapture(e.pointerId); app.seek(snap(beatAt(e))); });
  ruler.addEventListener('pointermove', (e) => { if (scrub) app.seek(snap(beatAt(e))); });
  ruler.addEventListener('pointerup', () => { scrub = false; });
  scroll.addEventListener('scroll', drawRuler);
  scroll.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); setZoom(z() * (e.deltaY < 0 ? 1.15 : 0.87)); } }, { passive: false });

  function setZoom(v) { const mid = S.playhead; S.zoom = Math.max(6, Math.min(160, v)); $('#zoom').value = S.zoom; render(); scroll.scrollLeft = Math.max(0, mid * S.zoom - scroll.clientWidth / 2); }
  const fit = () => { setZoom((scroll.clientWidth - PAD) / app.total()); scroll.scrollLeft = 0; };
  const setTool = (t) => { S.tool = t; document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === t)); lanes.classList.toggle('lanes-cut', t === 'c'); };
  const setSnap = (on) => { S.snapOn = on; $('#snapBtn').setAttribute('aria-pressed', on); };
  const cutPoints = () => [...new Set([0, ...S.p.clips.flatMap((c) => [c.at, c.at + c.len])])].sort((a, b) => a - b);

  document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $('#zoom').addEventListener('input', (e) => setZoom(+e.target.value));
  $('#fitBtn').onclick = fit;
  $('#snapBtn').onclick = () => setSnap(!S.snapOn);
  $('#snapStep').addEventListener('change', (e) => app.edit((p) => { p.snap = +e.target.value; }));
  $('#splitBtn').onclick = () => splitAt(S.playhead);
  $('#delBtn').onclick = () => remove(false);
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
    else if (mod && k === 'a') { items().forEach((i) => S.sel.add(i.id)); app.changed(); }
    else if (mod) used = false;
    else if (k === ' ') app.toggle();
    else if (k === 'k') { if (app.clock.playing) app.toggle(); }
    else if (k === 'l') { if (!app.clock.playing) app.toggle(); }
    else if (k === 'j') app.seek(S.playhead - 4);
    else if (k === 'arrowleft') app.seek(S.playhead - frame() * (e.shiftKey ? 5 : 1));
    else if (k === 'arrowright') app.seek(S.playhead + frame() * (e.shiftKey ? 5 : 1));
    else if (k === 'arrowup') app.seek([...cutPoints()].reverse().find((b) => b < S.playhead - 1e-3) ?? 0);
    else if (k === 'arrowdown') app.seek(cutPoints().find((b) => b > S.playhead + 1e-3) ?? app.total());
    else if (k === 'home') app.seek(0);
    else if (k === 'end') app.seek(app.total());
    else if ('vcyh'.includes(k) && k.length === 1) setTool(k);
    else if (k === 's') setSnap(!S.snapOn);
    else if (k === 'delete' || k === 'backspace') remove(e.shiftKey);
    else if (k === '+' || k === '=') setZoom(z() * 1.25);
    else if (k === '-') setZoom(z() * 0.8);
    else if (k === '\\') fit();
    else if (k === 'escape') { S.sel.clear(); app.changed(); }
    else used = false;
    if (used) e.preventDefault();
  });
  new ResizeObserver(() => S.track && render()).observe(scroll);
  return { render, playhead, fit, setZoom, splitAt, remove, addMedia };
}
