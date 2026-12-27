// The Keys view of the timeline: the studio's keyframe timeline (ui/cuetimeline.js: every track, curve graph, key
// patterns, colour keys, markers, ripple) in the place of the clip lanes, and the studio's inspector in Properties.
import { createCueTimeline } from '../ui/cuetimeline.js';
import { createInspector } from '../ui/inspector.js';
import { createTimelineEdit } from '../ui/tledit.js';
import { serializeSheet, parseSheet, validateSheet, snapBeat, SNAPS } from '../cues/schema.js';
import { saveFile } from '../export/save.js';
import { slug } from '../util/draw.js';

const $ = (s) => document.querySelector(s);
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

export function createKeysView(app, sx) {
  const S = app.S;
  const view = h(`<div id="keysView" class="sx" hidden>
    <div class="kv-bar" role="toolbar" aria-label="Keyframe tools">
      <select id="kSnap" aria-label="Keyframe snap"><option value="bar">Bar</option><option value="beat" selected>Beat</option><option value="1/8">1/8</option><option value="1/16">1/16</option><option value="off">Off</option></select>
      <button class="btn small" id="kMagnet" title="Snap to markers and keys (N)">Magnet</button>
      <button class="btn small" id="kGraph" title="Curve graph of the focused number lane (E)">Graph</button>
      <button class="btn small" id="kCompact" title="Compact lanes">Compact</button>
      <button class="btn small" id="kFold" title="Collapse or expand every lane group">Lanes</button>
      <button class="btn small" id="kAdd" title="Animate any property: pick it in the inspector, then press the diamond">+ Track</button>
      <button class="btn small" id="kKey" title="Add or remove a key at the playhead (;)">Key</button>
      <select id="kPreset" aria-label="Cue preset"></select>
      <button class="btn small" id="kBarIn" title="Insert a bar at the playhead (R)">+ Bar</button>
      <button class="btn small" id="kBarOut" title="Delete the bar at the playhead (Shift+R)">- Bar</button>
      <button class="btn small" id="kLoopIn" title="Loop from here (I)">Loop in</button>
      <button class="btn small" id="kLoopOut" title="Loop to here (O)">Loop out</button>
      <span class="spacer"></span>
      <button class="btn small" id="kZoomOut" aria-label="Zoom keyframes out">-</button><button class="btn small" id="kFit">Fit</button><button class="btn small" id="kZoomIn" aria-label="Zoom keyframes in">+</button>
    </div>
    <div class="kv-wrap"><canvas id="cueCv" tabindex="0" aria-label="Keyframe timeline"></canvas></div>
  </div>`);
  $('#timeline .tl-main').after(view);
  const insp = h('<div id="sxInsp" class="sx"></div>');
  let tl = null, on = false, raf = 0;

  function build() {
    if (tl) return;
    sx.cuetl = tl = createCueTimeline(sx, view.querySelector('#cueCv'));
    sx.inspector = createInspector(sx, insp);
    sx.tlEdit = createTimelineEdit(sx);
    document.querySelector('.tl-menu')?.classList.add('sx');
    // lists and switches do not keep focus, so the inspector can redraw with what they changed
    insp.addEventListener('change', (e) => { if (e.target.matches('select, input[type=checkbox], input[type=radio]')) { e.target.blur(); sx.inspector.show(); } });
    insp.addEventListener('focusout', () => app.commit());
  }
  const frame = () => {
    if (!on) return;
    raf = requestAnimationFrame(frame);
    if (!S.track) return;
    const L = tl.state.loop;
    if (app.clock.playing && L && (S.playhead >= L.b || S.playhead < L.a - 0.5)) app.seek(L.a);
    tl.setTime(S.playhead * S.track.spb); tl.draw();
    if (!app.clock.playing) sx.inspector.tick?.();
  };
  function syncTools() {
    const t = sx.store.project.timeline;
    view.querySelector('#kSnap').value = t.snap;
    view.querySelector('#kMagnet').setAttribute('aria-pressed', t.magnet !== false);
    view.querySelector('#kGraph').setAttribute('aria-pressed', !!tl?.state.graph);
    view.querySelector('#kCompact').setAttribute('aria-pressed', !!tl?.compact);
  }
  function show(v) {
    on = v;
    $('#timeline').classList.toggle('kv-on', v);
    view.hidden = !v;
    $('#keysBtn').setAttribute('aria-pressed', v); $('#clipsBtn').setAttribute('aria-pressed', !v);
    cancelAnimationFrame(raf);
    if (v) {
      build(); sx.sync(); app.panels.showTab('right', 'props'); app.changed(); tl.fit(); syncTools();
      const sel = view.querySelector('#kPreset');
      sel.innerHTML = '<option value="">Preset…</option>' + Object.entries(sx.presetNames).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
      raf = requestAnimationFrame(frame);
    } else app.changed();
  }
  const act = (id, fn) => (view.querySelector(id).onclick = () => { sx.sync(); fn(); syncTools(); });
  act('#kMagnet', () => sx.store.set({ project: { timeline: { magnet: sx.store.project.timeline.magnet === false } } }));
  act('#kGraph', () => { if (!tl.toggleGraph() && !tl.state.graph) app.status('Click a number lane first, then Graph.'); });
  act('#kCompact', () => tl.setCompact(!tl.compact));
  let folded = false; act('#kFold', () => tl.collapseAll((folded = !folded)));
  act('#kAdd', () => { tl.clearSel(); app.panels.showTab('right', 'props'); const s = insp.querySelector('[data-k="element"]'); if (s) { s.focus(); try { s.showPicker?.(); } catch {} } });
  act('#kKey', () => tl.toggleKey());
  // a bar in or out moves the cues and, in the same undo step, the clips, titles and markers after it
  function ripple(dir) {
    const at = Math.floor(S.playhead / 4 + 1e-6) * 4;
    app.begin();
    for (const list of [S.p.clips, S.p.texts]) for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.at >= at + (dir < 0 ? 4 : 0) - 1e-6) c.at = Math.max(0, c.at + dir * 4);
      else if (dir < 0 && c.at >= at - 1e-6) list.splice(i, 1);
    }
    app.clampToSection(S.p);
    tl.rippleBar(dir);
  }
  act('#kBarIn', () => ripple(1)); act('#kBarOut', () => ripple(-1));
  act('#kLoopIn', () => tl.setLoopIn()); act('#kLoopOut', () => tl.setLoopOut());
  act('#kZoomOut', () => tl.zoomBy(1 / 1.5)); act('#kZoomIn', () => tl.zoomBy(1.5)); act('#kFit', () => tl.fit());
  view.querySelector('#kSnap').onchange = (e) => { sx.store.set({ project: { timeline: { snap: e.target.value } } }); e.target.blur(); };
  view.querySelector('#kPreset').onchange = (e) => { const v = e.target.value; e.target.value = ''; e.target.blur(); if (v) sx.actions.applyPreset(v); };

  // ---- cue sheet files (the studio's format, both ways)
  async function exportCues() { sx.sync(); await saveFile(new Blob([JSON.stringify(serializeSheet(sx.cues.sheet), null, 1)], { type: 'application/json' }), slug(S.p.title) + '.cues.json'); }
  async function importCues(file) {
    try {
      const doc = JSON.parse(await file.text()), problems = validateSheet(doc, sx.registry().byPath), sheet = parseSheet(doc);
      sx.sync();
      sx.cues.replace(sheet, 'import cue sheet');
      app.status(`Cue sheet imported${problems.length ? `, with ${problems.length} note${problems.length > 1 ? 's' : ''}: ${problems[0]}` : '.'}`);
    } catch (e) { app.status('Could not import the cue sheet: ' + e.message); }
  }

  // ---- keyboard, as in the studio (only while the Keys view is open)
  addEventListener('keydown', (e) => {
    if (!on || !S.track || e.defaultPrevented || $('#dlg').open || document.querySelector('#pal[open]')) return;
    const a = document.activeElement;
    if (a && a.matches('input:not([type=range]):not([type=checkbox]), textarea, select')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), grid = SNAPS[sx.store.project.timeline.snap] || 0.25;
    const done = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (mod) {
      if (k === 'c') { if (tl.copy()) done(); } else if (k === 'v') { if (e.shiftKey ? tl.pasteAttributes() : tl.paste()) done(); }
      else if (k === 'd') { tl.duplicate(); done(); } else if (k === 'a') { tl.selectAll(); done(); }
      return;   // undo, redo and the palette keep their Cut handlers
    }
    if (k === 'i') tl.setLoopIn(); else if (k === 'o') tl.setLoopOut(); else if (k === 's') tl.split();
    else if (k === 'delete' || k === 'backspace') tl.del();
    else if (k === 'escape') { if (tl.selected().length) tl.clearSel(); else tl.clearLoop(); }
    else if (k === 'arrowright' || k === 'arrowleft') { const d = k === 'arrowright' ? 1 : -1; if (!tl.nudge(d, e.shiftKey)) app.seek(snapBeat(S.playhead, grid) + d * (e.shiftKey ? 4 : grid)); }
    else if (k === 'arrowup' || k === 'arrowdown') tl.nudgeValue(k === 'arrowup' ? 1 : -1);
    else if (k === '+' || k === '=') tl.zoomBy(1.5); else if (k === '-') tl.zoomBy(1 / 1.5);
    else if (k === '[' || k === ']' || k === '{' || k === '}') { const d = k === ']' || k === '}' ? 1 : -1; if (e.shiftKey) tl.navMarker(d); else tl.navKey(d, null, e.altKey); }
    else if (k === 'm') tl.addMarker(); else if (k === 'z') { if (e.shiftKey) tl.zoomToLoop(); else tl.zoomToSelection(); }
    else if (k === '\\') tl.fit(); else if (k === 'g') tl.toggleLaneHeight(); else if (k === 'e') tl.toggleGraph();
    else if (k === 'q') tl.quantise(e.shiftKey ? 'grid' : 'markers', 1); else if (k === 'b') tl.cycleInterp();
    else if (k === 'n') sx.store.set({ project: { timeline: { magnet: sx.store.project.timeline.magnet === false } } });
    else if (k === 'r') tl.rippleBar(e.shiftKey ? -1 : 1);
    else if (k === 't') { const r = tl.rows()[tl.state.focusRow]; if (r && !r.summary) tl.setTarget?.(r.path, !r.track?.target); }
    else if (k === ';') tl.toggleKey();
    else return;
    syncTools(); done();
  }, true);

  app.openKeys = () => { if (!on && S.track) app.looks.ready().then(() => show(true)); };
  $('#keysBtn').onclick = app.openKeys;
  $('#clipsBtn').onclick = () => { if (on) show(false); };
  sx.keys = { syncTools };
  return { show, get on() { return on; }, get tl() { return tl; }, insp, exportCues, importCues };
}
