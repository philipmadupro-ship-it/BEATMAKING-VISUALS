// The look options in Cut's right panel: the studio's task controls (ui/quick.js G, same table), its layers, covers, every
// word, and every property of the look. All of it writes project.lk (cut/lookopts.js), so it is undoable and saved.
import { G } from '../ui/quick.js';
import { LOOKS, LOOK_NAMES, LAYOUT, WINDOW_LABELS } from '../v8/layout.js';
import { STAGES, STAGE_IDS } from '../v8/core.js';
import { PRESETS, PLAYER_PRESETS } from '../cues/generate.js';
import { look as lookOf, opts, setBase, resetBase, overridden, unsetTag, flatTags, tagsOf, getPath } from './lookopts.js';
import { setTagIn } from '../ui/metadata.js';
import { PRE_S } from './looks.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const userPresets = () => { try { return JSON.parse(localStorage.getItem('u2c.presets.v1')) || []; } catch { return []; } };
const COVER_NAMES = ['Beat cover', 'Browse 1', 'Browse 2', 'Browse 3', 'Browse 4'];

export function createLookPanel(app, ui) {
  const S = app.S, { section, seg, hot, row, button, filePick } = ui;
  let wordQ = '', propQ = '';
  const openGroups = new Set();
  const lk = () => opts(S.p);
  const set = (path, v) => app.edit((p) => setBase(p, path, v));
  const setTag = (path, v) => app.edit((p) => setTagIn((p.lk ||= {}), path, v));
  const setLk = (patch) => app.edit((p) => { p.lk = { ...(p.lk || {}), ...patch }; });
  const resetBtn = (label, fn) => { const b = h(`<button class="rst" title="Reset ${esc(label)}" aria-label="Reset ${esc(label)}">↺</button>`); b.onclick = fn; return b; };
  const field = (label, control, hint = '') => { const r = h(`<div class="prop"${hint ? ` title="${esc(hint)}"` : ''}><label>${esc(label)}</label></div>`); r.append(control); return r; };
  const select = (label, value, options, fn) => { const s = h(`<select aria-label="${esc(label)}">${options.map(([v, n]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`); s.onchange = () => { const v = options[s.selectedIndex][0]; s.blur(); fn(v); }; return s; };
  const toggle = (label, on, fn) => { const l = h(`<label class="sw"><input type="checkbox" role="switch" aria-label="${esc(label)}"${on ? ' checked' : ''}><i></i></label>`); l.firstElementChild.onchange = (e) => { const v = e.target.checked; e.target.blur(); fn(v); }; return l; };
  /** A slider that previews while dragging and is one undo step. */
  function slider(label, value, { min = 0, max = 1, step = 0.01 }, show, fn) {
    const box = h(`<div class="slide"><input type="range" aria-label="${esc(label)}" min="${min}" max="${max}" step="${step}" value="${value}"><output>${esc(show(value))}</output></div>`), [input, out] = box.children;
    input.oninput = () => { app.begin(); fn(+input.value); out.textContent = show(+input.value); app.draw(); };
    input.onchange = () => { input.blur(); app.commit(); };
    return box;
  }
  function textInput(label, value, fn) { const i = h(`<input class="field" aria-label="${esc(label)}" value="${esc(value)}" spellcheck="false">`); i.onchange = () => { const v = i.value; i.blur(); fn(v); }; i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); }; return i; }
  function colour(label, value, fn) { const i = h(`<input type="color" aria-label="${esc(label)}" value="${/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}">`); i.oninput = () => { app.begin(); fn(i.value); app.draw(); }; i.onchange = () => { i.blur(); app.commit(); }; return i; }

  function render(box, id) {
    const reg = app.looks.registry(id).byPath, val = (path) => app.looks.value(id, path, S.playhead, reg[path]?.default), tags = tagsOf(lk());
    const has = (path) => !!reg[path];
    const withReset = (el, path) => { if (overridden(lk(), path)) el.append(resetBtn(path, () => app.edit((p) => resetBase(p, path)))); return el; };

    // ---- the look itself
    const main = section('Look', 'all look clips', Object.keys(lk()).length ? () => app.edit((p) => { delete p.lk; }) : null);
    main.append(seg('Look', id, LOOKS.map((l) => [l, LOOK_NAMES[l]]), (v) => app.setLook(v)));
    const presets = (id === 'player' ? PLAYER_PRESETS : ['default', 'drop']).map((k) => [k, PRESETS[k].name]);
    const mine = userPresets().filter((q) => q.data);
    main.append(field('Camera preset', select('Camera preset', lk().user || lk().preset || 'default', [...presets, ...mine.map((q) => [q.id, '★ ' + q.name])], (v) => app.applyPreset(v, mine.find((q) => q.id === v)))));
    main.append(row(button('Open in Studio', () => app.openStudio()), button('New variation', () => setLk({ seed: Math.random().toString(36).slice(2, 8) }))));
    box.append(main);

    // ---- the studio's task groups, from the same table
    const ctl = (c) => {
      const label = c.label, tip = c.hint || '';
      switch (c.k) {
        case 'num': { if (!has(c.path)) return null; const d = reg[c.path], k = c.scale || 1; return withReset(field(label, slider(label, +val(c.path), d, (v) => `${(v * k).toFixed(c.dp ?? 2)}${c.unit ? ' ' + c.unit : ''}`, (v) => setBase(S.p, c.path, v)), tip), c.path); }
        case 'bool': return has(c.path) ? withReset(field(label, toggle(label, val(c.path) !== false, (v) => set(c.path, v)), tip), c.path) : null;
        case 'seg': return has(c.path) ? withReset(seg(label, val(c.path), c.opts, (v) => setBase(S.p, c.path, v)), c.path) : null;
        case 'sel': return has(c.path) ? withReset(field(label, select(label, val(c.path), c.opts, (v) => set(c.path, v)), tip), c.path) : null;
        case 'color': return has(c.path) ? withReset(field(label, colour(label, val(c.path), (v) => setBase(S.p, c.path, v)), tip), c.path) : null;
        case 'tag': {
          let v = getPath(tags, c.path) ?? ''; if (c.path === 'producer' && getPath(lk().tags || {}, 'producer') === undefined) v = S.p.handle;
          const el = field(label, textInput(label, v, (x) => setTag(c.path, x)), tip);
          if (getPath(lk().tags || {}, c.path) !== undefined) el.append(resetBtn(label, () => app.edit((p) => unsetTag(p.lk, c.path))));
          return el;
        }
        case 'proj': return field(label, textInput(label, S.p.title, (x) => app.setTitle(x)), tip);
        case 'seed': return field(label, textInput(label, lk().seed ?? 'cut', (x) => setLk({ seed: x.trim() || 'cut' })), tip);
        case 'projbool': return field(label, toggle(label, !!lk().preroll, (v) => setLk({ preroll: v })), 'Adds the 9 s silent browse before bar 1 of the exported video.');
        case 'stage': return seg(label, lk().stage || 'nigredo', STAGE_IDS.map((s) => [s, STAGES[s].label || STAGES[s].name]), (v) => { S.p.lk = { ...(S.p.lk || {}), stage: v }; });
        default: return null;
      }
    };
    for (const [name, note, controls] of G) {
      const sec = section(name, note);
      if (name === 'Export') {
        const ex = S.p.ex || {}, setEx = (patch) => app.edit((p) => { p.ex = { ...(p.ex || {}), ...patch }; });
        sec.append(seg('Format', S.p.aspect, [['916', '9:16'], ['45', '4:5'], ['169', '16:9']], (v) => (S.p.aspect = v)));
        sec.append(field('Length', select('Length', S.p.bars, app.lengths().map((n) => [n, `${n} bars`]), (v) => app.panels.setLength(v))));
        sec.append(field('Frame rate', select('Frame rate', ex.fps || 30, [[30, '30 fps'], [60, '60 fps']], (v) => setEx({ fps: v }))));
        sec.append(field('Video quality', select('Video quality', ex.mbps || 12, [[8, '8 Mbps'], [12, '12 Mbps'], [20, '20 Mbps'], [35, '35 Mbps']], (v) => setEx({ mbps: v }))));
        sec.append(field('Loudness', select('Loudness', ex.loudness ?? -14, [[-14, '-14 LUFS (social)'], [-16, '-16 LUFS'], ['off', 'As the file']], (v) => setEx({ loudness: v }))));
        sec.append(row(button('Export video', () => app.exportTemplates([null]))));
      } else for (const c of controls) {
        if (c.k === 'action') { if (c.id === 'words') sec.append(row(button('All other words', () => app.panels.unfold('Words')))); continue; }
        const el = ctl(c); if (el) sec.append(el);
      }
      if (name === 'Intro') {
        if (lk().preroll) {
          const r = h(`<div class="prop"><label>Preview intro</label><div class="slide"><input type="range" aria-label="Preview the intro" min="0" max="${PRE_S}" step="0.1" value="${S.introAt ?? PRE_S}"><output></output></div></div>`);
          r.querySelector('input').oninput = (e) => { S.introAt = +e.target.value >= PRE_S ? null : +e.target.value; app.draw(); };
          r.querySelector('input').onchange = (e) => e.target.blur();
          sec.append(r);
        } else sec.append(h('<p class="hint">The sphere and flow intros play in the 9 s click-to-play part. Turn it on to see and export them.</p>'));
      }
      if (name === 'Text') sec.append(h('<p class="hint">The hook shows in the click-to-play intro (or on the cover frame). The pop-ups need a section longer than 8 bars.</p>'));
      box.append(sec);
    }

    covers(box);
    layers(box, id, reg, val);
    words(box);
    advanced(box, id, val);
  }

  // ---- covers: the five pictures the film uses
  function covers(box) {
    const sec = section('Covers', 'slot 0 is the beat cover');
    const grid = h('<div class="covers"></div>'), list = app.looks.covers();
    for (let i = 0; i < 5; i++) {
      const own = lk().covers?.[i], cell = h(`<div class="cv"><canvas width="96" height="96"></canvas><span>${COVER_NAMES[i]}</span></div>`);
      const g = cell.firstElementChild.getContext('2d'), im = list[i];
      if (im && im.width) { const k = Math.max(96 / im.width, 96 / im.height); g.drawImage(im, (96 - im.width * k) / 2, (96 - im.height * k) / 2, im.width * k, im.height * k); }
      else { g.fillStyle = '#11110f'; g.fillRect(0, 0, 96, 96); }
      cell.append(row(filePick('Replace', 'image/*', (f) => app.setCover(i, f))));
      if (own) cell.lastElementChild.append(resetBtn(COVER_NAMES[i], () => app.edit((p) => { delete p.lk.covers[i]; })));
      grid.append(cell);
    }
    sec.append(grid); box.append(sec);
  }

  // ---- layers: show or hide everything on screen
  function layers(box, id, reg, val) {
    const aspect = S.p.aspect === '169' ? '169' : '916', sec = section('Layers', 'show or hide');
    const rows = [...Object.keys(LAYOUT[id][aspect]).map((w) => [WINDOW_LABELS[w] || w, `win.${w}.visible`]),
      ['Logo on the hero', 'hero.on'], ['Cover behind the logo', 'hero.cover'], ['Elephant mark', 'hero.elephant'], ['Detection boxes', 'scan.on'], ['MIDI map', 'roll.on'],
      ['Hook and pop-ups', 'social.on'], ['Terminal lines', 'term.on'], ['Voice captions', 'voice.captions'], ['HUD', 'hud.on'], ['Mouse cursor', 'cursor.on'],
      ['Window traffic lights', 'chrome.lights'], ['Focus bracket', 'focus.bracket'], ['Depth of field', 'fx.dof'], ['Intro', 'intro.on'], ['Result card', 'result.on']];
    for (const [label, path] of rows) {
      if (!reg[path]) continue;
      const r = field(label, toggle(label, val(path) !== false && val(path) !== 0, (v) => set(path, v)));
      r.classList.add('layer'); r.dataset.path = path;
      if (overridden(lk(), path)) r.append(resetBtn(label, () => app.edit((p) => resetBase(p, path))));
      sec.append(r);
    }
    box.append(sec);
  }

  // ---- words: every text on screen
  function words(box) {
    const sec = section('Words', 'every text on screen', null, true);
    const q = h(`<input class="field" type="search" aria-label="Search words" placeholder="Search the words" value="${esc(wordQ)}">`), list = h('<div class="words"></div>');
    const fill = () => {
      list.innerHTML = '';
      const f = wordQ.toLowerCase(), all = Object.entries(flatTags(lk())).filter(([k, v]) => !f || k.toLowerCase().includes(f) || String(v).toLowerCase().includes(f));
      for (const [path, v] of all) {
        const r = h(`<div class="word"><code>${esc(path)}</code></div>`);
        r.append(textInput(path, v, (x) => setTag(path, x)));
        if (getPath(lk().tags || {}, path) !== undefined) r.append(resetBtn(path, () => app.edit((p) => unsetTag(p.lk, path))));
        list.append(r);
      }
      if (!all.length) list.append(h('<p class="hint">No word matches.</p>'));
    };
    q.oninput = () => { wordQ = q.value; fill(); };
    fill(); sec.append(q, list); box.append(sec);
  }

  // ---- advanced: every property of the look, from the studio's registry
  function advanced(box, id, val) {
    const reg = app.looks.registry(id), sec = section('Advanced', 'every property', null, true);
    const q = h(`<input class="field" type="search" aria-label="Search properties" placeholder="Search properties" value="${esc(propQ)}">`), list = h('<div></div>');
    const control = (d) => {
      const v = val(d.path);
      if (d.kind === 'number') return slider(d.path, +v || 0, d, (x) => `${+x.toFixed(3)}${d.unit ? ' ' + d.unit : ''}`, (x) => setBase(S.p, d.path, x));
      if (d.kind === 'bool') return toggle(d.path, v !== false && v !== 0 && v != null, (x) => set(d.path, x));
      if (d.kind === 'enum' || d.kind === 'shot') return select(d.path, v, (d.options || []).map((o) => [o, o]), (x) => set(d.path, x));
      if (d.kind === 'color') return colour(d.path, v, (x) => setBase(S.p, d.path, x));
      if (d.kind === 'text') return textInput(d.path, v ?? '', (x) => set(d.path, x));
      return h(`<span class="hint">on the timeline (Text / Effects rows)</span>`);
    };
    const fill = () => {
      list.innerHTML = '';
      const f = propQ.trim().toLowerCase();
      for (const el of reg.elements) {
        if (el.hidden || el.group === 'Tags') continue;
        const props = el.props.filter((d) => !f || `${d.path} ${d.label} ${el.label}`.toLowerCase().includes(f));
        if (!props.length) continue;
        const d = h(`<details class="pgroup"${f || openGroups.has(el.id) ? ' open' : ''}><summary>${esc(el.label)}<small>${props.length}</small></summary></details>`);
        const build = () => {
          if (d.dataset.built) return; d.dataset.built = '1';
          for (const p of props) {
            const r = h(`<div class="aprop" data-path="${esc(p.path)}"><label title="${esc(p.path)}">${esc(p.label)}</label></div>`);
            r.append(control(p));
            if (overridden(lk(), p.path)) r.append(resetBtn(p.path, () => app.edit((pr) => resetBase(pr, p.path))));
            d.append(r);
          }
        };
        d.ontoggle = () => { d.open ? (openGroups.add(el.id), build()) : openGroups.delete(el.id); };
        if (d.open) build();
        list.append(d);
      }
      if (!list.children.length) list.append(h('<p class="hint">No property matches.</p>'));
    };
    q.oninput = () => { propQ = q.value; fill(); };
    fill(); sec.append(q, list); box.append(sec);
  }

  /** The look the panel edits: the selected look clip, or (nothing selected) the look on the timeline. */
  function active() {
    const looks = S.p.clips.filter((c) => lookOf(c.src));
    if (!looks.length) return null;
    const selected = looks.find((c) => S.sel.has(c.id));
    if (selected) return lookOf(selected.src);
    if ([...S.p.clips, ...S.p.texts].some((c) => S.sel.has(c.id))) return null;
    return lookOf((looks.find((c) => S.playhead >= c.at && S.playhead < c.at + c.len) || looks[0]).src);
  }
  return { render, active };
}
