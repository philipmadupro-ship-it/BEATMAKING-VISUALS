// The Properties of one cue block (camera move, text, effect): the studio's own key view (ui/inspector.js), fed from
// the Cut project. Every change is written to project.lk like a drag on the timeline, so undo and reload carry it.
import { createInspector } from '../ui/inspector.js';
import { applyEasePreset, toBezier } from '../cues/ops.js';
import { CUE_KIND, cueKeys, setCues } from './lookopts.js';

export function createCueInspector(app) {
  const S = app.S, root = document.createElement('div');
  root.id = 'cueInsp';
  let cur = null, inspector = null;
  const picked = () => [...S.sel].find((id) => id.startsWith('q|'));
  const typing = () => root.contains(document.activeElement) && document.activeElement.matches('textarea, input:not([type]), input[type=text], input[type=number]');
  function selected() {
    const id = picked(), sheet = id && app.timeline.cueSheet(); if (!sheet) return (cur = null), [];
    const [, path, i] = id.split('|'), keys = cueKeys(sheet, path).map((k, n) => ({ ...k, id: 'k' + n })), key = keys[+i];
    if (!key) return (cur = null), [];
    const track = { path, kind: CUE_KIND[path], keys };
    cur = { path, key, track, sheet: { tracks: [track] } };
    return [[{ path, kind: track.kind, label: path, track }, key]];
  }
  /** Run one change on the working copy of the track and store it. */
  function apply(fn) {
    if (!cur) return;
    app.begin(); fn(cur.sheet);
    const keys = cur.track.keys.slice().sort((a, b) => a.b - b.b), at = keys.indexOf(cur.key);
    setCues(S.p, null, cur.path, keys.map(({ id, ...k }) => ({ ...k })));
    S.sel.clear(); S.sel.add(`q|${cur.path}|${at}`);
  }
  const cues = {
    get sheet() { return cur.sheet; }, subscribe() {},
    edit: (fn) => { apply(fn); if (typing()) { app.draw(); app.timeline.render(); } else app.commit(); },
    begin: () => app.begin(), preview: (fn) => { apply(fn); app.draw(); app.timeline.render(); }, commit: () => app.commit(),
  };
  const next = (r, k) => (r.kind === 'shot' ? k : r.track.keys[r.track.keys.indexOf(k) + 1]);
  const tl = {
    state: { playhead: 0, sel: new Set(), loop: null, selMarker: null }, selected, presets: () => [],
    setInterp(id) { const [[r, k]] = selected(); cues.edit(() => { const nx = next(r, k); if (id !== 'bezier') applyEasePreset(k, nx, id); else if (r.kind === 'shot') { k.ty = 'bezier'; k.ob = k.ob || [0.45, 0]; k.ib = k.ib || [-0.45, 0]; } else toBezier(k, nx); }); },
    setEaseStrength(x) { const [[r, k]] = selected(); if (k.ty === 'bezier') cues.edit(() => { const nx = next(r, k); k.ob = [x, (k.ob || [0, 0])[1]]; if (nx) nx.ib = [-x, (nx.ib || [0, 0])[1]]; }); },
    del: () => app.timeline.removeCues(), focusRowOf: () => 0, rows: () => [cur && { path: cur.path }],
    navKey(dir) {
      const [[r, k]] = selected(), i = r.track.keys.indexOf(k) + dir; if (i < 0 || i >= r.track.keys.length) return;
      S.sel.clear(); S.sel.add(`q|${r.path}|${i}`); app.seek(r.track.keys[i].b); app.changed();
    },
  };
  const adapter = {
    cues, cuetl: tl,
    registry: () => app.looks.registry(app.panels.lookId() || 'player'),
    lines: () => [0, 1, 2, 3].map((n) => app.timeline.cueSheet()?.tags.social?.terminal?.[n] ?? app.looks.defaults.social.terminal[n]),
    store: { get project() { return { look: app.panels.lookId() || 'player', aspect: S.p.aspect === '169' ? '169' : '916', timeline: {}, inT: 0 }; }, get session() { return { track: S.track }; } },
    actions: { seek: (sec) => app.seek(sec / app.spb()) },
  };
  // leaving a field closes the undo step that typing in it opened
  root.addEventListener('focusout', () => app.commit());
  return {
    // a selected id can point at a cue that undo or delete took away
    active: () => selected().length > 0,
    render(box) {
      if (!inspector) {
        inspector = createInspector(adapter, root, { plain: true });
        // lists and switches do not keep focus, so the panel can redraw with what they changed (added after the inspector's own listener)
        root.addEventListener('change', (e) => { if (e.target.matches('select, input[type=checkbox], input[type=radio]')) { e.target.blur(); app.changed(); } });
      }
      const back = document.createElement('button'); back.className = 'btn small'; back.id = 'cueBack'; back.textContent = 'All options';
      back.onclick = () => { S.sel.clear(); app.changed(); };
      const row = document.createElement('div'); row.className = 'row'; row.append(back);
      box.append(row, root); inspector.show();
    },
  };
}
