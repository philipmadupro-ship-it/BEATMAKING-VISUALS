// Audio, Export, markers and the Review: what the studio's Export tab offers that Cut can do itself, and a plain
// "In Studio" button (the existing hand-off) for what it cannot.
import { timecode } from './timeline.js';
import { icon } from './icons.js';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function createOutPanel(app, ui) {
  const S = app.S, { section, seg, hot, row, button, filePick } = ui;
  const ex = () => S.p.ex || {};
  const setEx = (patch) => app.edit((p) => { p.ex = { ...(p.ex || {}), ...patch }; });
  const hint = (t) => h(`<p class="phint">${esc(t)}</p>`);
  const select = (label, value, options, fn) => { const r = h(`<div class="prop"><label>${label}</label><select aria-label="${label}">${options.map(([v, n]) => `<option value="${v}"${String(v) === String(value) ? ' selected' : ''}>${n}</option>`).join('')}</select></div>`); r.lastElementChild.onchange = (e) => { const v = options[e.target.selectedIndex][0]; e.target.blur(); fn(v); }; return r; };
  const toggle = (label, on, fn, tip = '') => { const r = h(`<div class="prop"><label>${label}</label><label class="sw"><input type="checkbox" role="switch" aria-label="${label}"${on ? ' checked' : ''}><i></i></label></div>`); r.querySelector('input').onchange = (e) => { const v = e.target.checked; e.target.blur(); fn(v); }; const f = document.createDocumentFragment(); f.append(r); if (tip) f.append(hint(tip)); return f; };
  /** Something only the studio can do: say what, and hand the project over. */
  function inStudio(what) {
    const r = h(`<div class="studio-only"><span>${esc(what)}</span></div>`);
    r.append(button('In Studio', () => app.openStudio())); return r;
  }

  function audio(box) {
    const e = ex(), sec = section('Audio', 'what you hear in the file');
    sec.append(select('Loudness', e.loudness ?? -14, [[-12, '-12 LUFS (louder)'], [-14, '-14 LUFS (social)'], [-16, '-16 LUFS'], ['off', 'As the file']], (v) => setEx({ loudness: v })));
    sec.append(toggle('Loop-safe audio', !!e.loopSafe, (v) => setEx({ loopSafe: v }), 'The last beat blends into the lead-in, so a repeat has no click. Needs music before the section.'));
    sec.append(toggle('Voice tag', !!e.voiceTag && !!S.voiceTag, (v) => { if (v && !S.voiceTag) { app.status('Choose your voice tag file first.'); return app.changed(); } setEx({ voiceTag: v }); }, 'Your tag, mixed over the beat in the export.'));
    sec.append(row(filePick(S.voiceTag ? 'Replace tag file' : 'Choose tag file', 'audio/*', (f) => app.setVoiceTag(f)), h(`<span class="mut">${esc(S.voiceTag?.name || 'No file yet')}</span>`)));
    if (S.voiceTag) sec.append(hot('Every', e.voiceEvery || 25, { min: 5, max: 120, unit: ' s', set: (v) => { S.p.ex = { ...(S.p.ex || {}), voiceEvery: Math.round(v) }; } }));
    sec.append(toggle('UI click sounds', e.clicks !== false, (v) => setEx({ clicks: v }), 'Mouse clicks on the U2C Player.'),
      toggle('Keyboard taps', e.keys !== false, (v) => setEx({ keys: v }), 'Typing sounds under the words the player types.'),
      toggle('Lab sounds', e.labSfx !== false, (v) => setEx({ labSfx: v }), 'Room tone, stove and glass under the click-to-play intro.'),
      inStudio('Voice lab, intro voice take, your recorded lab sounds'));
    box.append(sec);
  }

  /** Length by the clock: the nearest whole number of bars, or the whole beat from its first bar. */
  function seconds(v) {
    const tr = S.track;
    if (v === 'full') return app.setSection(tr.song.startIdx, tr.bars.length - tr.song.startIdx, false, true);
    app.setSection(S.p.startBar, Math.max(1, Math.round(v / tr.barDur)), false, null);
  }
  function exportSection(box) {
    const e = ex(), tr = S.track, sec = section('Export', 'what you deliver');
    sec.append(seg('Format', S.p.aspect, [['916', '9:16'], ['45', '4:5'], ['169', '16:9']], (v) => (S.p.aspect = v)));
    sec.append(toggle('Both formats', !!e.both, (v) => setEx({ both: v }), S.p.aspect === '916' ? 'Also saves a 16:9 copy.' : 'Also saves a 9:16 copy.'));
    sec.append(select('Length', S.p.bars, app.lengths().map((n) => [n, `${n} bars`]), (v) => app.panels.setLength(v)));
    const full = tr.bars.length - tr.song.startIdx, secs = h('<div class="prop"><label>Length in time</label><div class="seg" role="group" aria-label="Length in time"></div></div>');
    for (const [v, name] of [[15, '15 s'], [30, '30 s'], [60, '1 min'], ['full', 'Full beat']]) {
      const b = h(`<button aria-pressed="${v === 'full' ? S.p.bars === full : S.p.bars !== full && S.p.bars === Math.round(v / tr.barDur)}">${name}</button>`); b.onclick = () => seconds(v); if (v !== 'full' && Math.round(v / tr.barDur) > tr.bars.length) { b.disabled = true; b.title = 'The beat is shorter than this'; } secs.lastElementChild.append(b);
    }
    sec.append(secs, hint(`Now ${app.dur().toFixed(1)} s, ${S.p.bars} bars. The beat is ${tr.duration.toFixed(0)} s.`));
    sec.append(select('Frame rate', e.fps || 30, [[30, '30 fps'], [60, '60 fps']], (v) => setEx({ fps: v })),
      select('Video quality', e.mbps || 12, [[8, '8 Mbps'], [12, '12 Mbps'], [20, '20 Mbps'], [35, '35 Mbps']], (v) => setEx({ mbps: v })));
    sec.append(toggle('Draft', !!e.draft, (v) => setEx({ draft: v }), 'Smaller and faster, for a check.'),
      toggle('Motion blur', e.mblur !== false, (v) => setEx({ mblur: v }), 'On the U2C looks, in the exported file. Slower to render.'));
    if (e.mblur !== false) sec.append(hot('Shutter', e.shutter ?? 0.5, { min: 0.1, max: 1, step: 0.05, digits: 2, set: (v) => { S.p.ex = { ...(S.p.ex || {}), shutter: +v.toFixed(2) }; } }));
    sec.append(row(button('Review', () => app.review()), button('Export video', () => app.exportTemplates([null]), 'primary')),
      inStudio('Batch queue, cue sheet file, video layer'));
    box.append(sec);
  }

  function markers(box) {
    const list = app.timeline.markers(), sec = section('Markers', `${list.length}`);
    for (const m of list) {
      const r = h(`<div class="capline"><button title="Go to this marker">${timecode(m.b * app.spb()).slice(0, 5)}</button><input class="field" aria-label="Marker name" value="${esc(m.label)}"><button aria-label="Delete ${esc(m.label)}">${icon('close')}</button></div>`);
      const [go, name, del] = r.children;
      go.onclick = () => app.seek(m.b);
      name.onchange = () => { const v = name.value; name.blur(); app.edit((p) => { p.markers.find((q) => q.id === m.id).label = v; }); };
      name.onkeydown = (ev) => { if (ev.key === 'Enter') name.blur(); };
      del.onclick = () => app.edit((p) => { p.markers = p.markers.filter((q) => q.id !== m.id); });
      sec.append(r);
    }
    sec.append(row(button('Add marker at playhead', () => app.addMarker())));
    box.append(sec);
  }
  return { audio, exportSection, markers, inStudio };
}
