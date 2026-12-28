// Command palette (Ctrl/Cmd+Shift+K, or "/"): every action of the page, every Properties tab, every property and word of
// the look. Type, arrows, Enter.
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Subsequence match; lower is better, -1 is no match. Words that start with the query come first. */
export function score(query, text) {
  const q = query.toLowerCase().trim(), t = text.toLowerCase();
  if (!q) return 0;
  const at = t.indexOf(q);
  if (at >= 0) return at === 0 || t[at - 1] === ' ' ? at / 100 : 1 + at / 100;
  let i = 0, gaps = 0;
  for (const c of q.replace(/\s+/g, '')) { const j = t.indexOf(c, i); if (j < 0) return -1; gaps += j - i; i = j + 1; }
  return 2 + gaps / 100;
}

export function createPalette(app) {
  const $ = (s) => document.querySelector(s);
  const dlg = document.body.appendChild(h('<dialog id="pal" aria-label="Commands"><input class="field" aria-label="Search commands" placeholder="Type a command or a property" spellcheck="false"><ul role="listbox"></ul></dialog>'));
  const input = dlg.querySelector('input'), ul = dlg.querySelector('ul');
  let items = [], shown = [], sel = 0;

  function commands() {
    const S = app.S, out = [];
    const add = (name, run, hint = '') => out.push({ name, run, hint });
    const press = (id) => () => $(id).click();
    add('Play or pause', () => app.toggle(), 'Space'); add('Go to start', () => app.seek(0), 'Home'); add('Go to end', () => app.seek(app.total()), 'End');
    add('Undo', () => app.undo(), 'Ctrl+Z'); add('Redo', () => app.redo(), 'Shift+Ctrl+Z');
    add('Save project', () => app.projects.save(), 'Ctrl+S'); add('Projects: open, duplicate, files', () => app.projects.dialog()); add('New project', () => app.projects.newProject()); add('Export project file', () => app.projects.exportFile());
    add('Export video', () => app.exportTemplates([null])); add('Review the key moments', () => app.review()); add('Open in U2C Studio', () => app.openStudio()); add('Import files', press('#pick'));
    add('Keys view: keyframes, curves, patterns', () => app.openKeys()); add('Clips view', press('#clipsBtn'));
    add('Split at the playhead', press('#splitBtn'), 'Ctrl+K'); add('Delete the selection', press('#delBtn'), 'Del'); add('Add marker', press('#markBtn'), 'M'); add('Fit the timeline', press('#fitBtn'), '\\');
    add('Add title', () => app.addTitle()); add('Jump to the drop', () => app.seek(app.ctxFor(S.p).drop));
    add('Loop on or off', press('#loopBtn')); add('Fullscreen preview', () => app.viewer.fullscreen(), 'F'); add('Hold version B', () => app.viewer.hold()); add('Compare A / B', () => app.viewer.compare()); add('Filmstrip', () => app.viewer.toggleStrip());
    for (const [g, n] of [['safe', 'Safe zones'], ['center', 'Centre lines'], ['thirds', 'Thirds'], ['action', 'Action safe'], ['title', 'Title safe'], ['off', 'No guides']]) add(`Guides: ${n}`, () => app.viewer.setGuide(g));
    add('Keyboard shortcuts', press('#helpBtn'), '?'); add('MPC pads', () => app.extras.openMpc());
    add('Show or hide the project panel', () => hidePanel('left')); add('Show or hide the properties panel', () => hidePanel('right'));
    for (const [tab, name] of [['look', 'Look'], ['camera', 'Camera'], ['text', 'Text'], ['colour', 'Colour'], ['layers', 'Layers'], ['audio', 'Audio'], ['export', 'Export'], ['project', 'Project'], ['all', 'All']]) add(`Properties: ${name}`, () => { S.sel.clear(); app.panels.showTab('right', 'props'); app.changed(); $(`#props [data-ptab="${tab}"]`)?.click(); });
    for (const t of app.TEMPLATES) if (t.look || S.media.length) add(`Template: ${t.name}`, () => app.applyTemplate(t.id));
    // every property of the look, opened in the inspector of the Keys view
    if (app.sx.sync()) {
      for (const e of app.sx.registry().elements) {
        add(`Property: ${e.label}`, () => inspect(e.id), e.group);
        for (const p of e.props) add(`Property: ${e.label} · ${p.label || p.path}`, () => inspect(e.id, p.path), p.path);
      }
    }
    return out;
  }
  function inspect(element, path) {
    app.openKeys();
    setTimeout(() => { app.sx.inspector.showElement(element); if (path) { const f = app.keys.insp.querySelector(`[data-path="${path}"]`); f?.scrollIntoView({ block: 'center' }); f?.querySelector('input, select, button')?.focus(); } }, 350);
  }
  function hidePanel(side) { const w = $('#work'); w.classList.toggle('no-' + side); app.draw(); }
  function render() {
    shown = items.map((c) => ({ c, s: score(input.value, c.name + ' ' + c.hint) })).filter((x) => x.s >= 0).sort((a, b) => a.s - b.s).slice(0, 40).map((x) => x.c);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    ul.innerHTML = shown.map((c, i) => `<li role="option" aria-selected="${i === sel}" data-i="${i}"><span>${esc(c.name)}</span><kbd>${esc(c.hint)}</kbd></li>`).join('') || '<li class="hint">Nothing matches.</li>';
    ul.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  function open() { if (dlg.open || $('#dlg').open || !app.S.track) return; items = commands(); input.value = ''; sel = 0; render(); dlg.showModal(); input.focus(); }
  const run = (i) => { const c = shown[i]; if (!c) return; dlg.close(); c.run(); };
  input.oninput = () => { sel = 0; render(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % (shown.length || 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
  };
  ul.onclick = (e) => { const li = e.target.closest('[data-i]'); if (li) run(+li.dataset.i); };
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  addEventListener('keydown', (e) => {
    const chord = (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'k', slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.target.matches?.('input, textarea, select');
    if (!chord && !slash) return;
    e.preventDefault(); e.stopImmediatePropagation(); open();
  }, true);
  return { open, commands };
}
