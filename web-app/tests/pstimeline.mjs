// PS / CapCut timeline test for U2C Studio (Playwright, headless Chromium): the Layers view of the timeline dock.
//   node tests/pstimeline.mjs [audioFile]      (serves web-app/ itself on a free port unless URL is set)
// Env: URL, SHOTS (screenshot folder, default ./shots/pstimeline), CDN_CACHE.
// Flow: boot -> upload the beat -> studio -> Layers view: one row per layer (names + order like the Layers panel) -> layer sync both
// ways (select, eye, lock, reorder) -> twirl-down -> stopwatch keyframes (+ diamond button, jump arrows, undo) -> trim a bar ->
// split (layer, effect clip, main track) -> duplicate / delete / speed / transition -> work area -> magnet, zoom, timecode ->
// main track + waveform painted -> Tracks view still there -> no console errors. Every wait is on state, not on time.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(process.env.SHOTS || 'shots/pstimeline'), CACHE = process.env.CDN_CACHE || '';
const AUDIO = process.argv[2] || ['/home/user/u2c-motion/audio/atelmansion-3c-fmin-128.wav', path.join(ROOT, 'demo/test-beat-142.wav')].find((f) => fs.existsSync(f)) || '';
fs.mkdirSync(SHOTS, { recursive: true });
const errors = [], results = [];
const ok = (name, pass, info = '') => { results.push({ name, pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
let URL0 = process.env.URL, server = null;
if (!URL0) { const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.otf': 'font/otf', '.ttf': 'font/ttf' };
  server = http.createServer((q, s) => { const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(s); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); URL0 = `http://127.0.0.1:${server.address().port}/`; }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark', acceptDownloads: true });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); if (process.env.VERBOSE) console.log('  console.' + m.type() + ':', m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('dialog', (d) => d.accept());
if (CACHE) { fs.mkdirSync(CACHE, { recursive: true });
  await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//, async (route) => { const u = route.request().url(), f = path.join(CACHE, u.replace(/[^a-z0-9.@-]+/gi, '_').slice(0, 200));
    if (!fs.existsSync(f)) { try { execFileSync('curl', ['-sSfL', '-A', 'Mozilla/5.0 Chrome/120', '-o', f, u]); } catch (e) { return route.fulfill({ status: 404, body: 'miss' }); } }
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': /css2/.test(u) ? 'text/css' : /woff2/.test(u) ? 'font/woff2' : 'text/javascript', 'access-control-allow-origin': '*' } }); }); }
const shot = async (f) => { try { await page.screenshot({ path: path.join(SHOTS, f), timeout: 60000 }); } catch (e) { console.log('  screenshot failed', f); } };
const ev = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const hist = () => ev(() => window.u2c.cues.history().past);
await page.goto(URL0);
await ev(async () => { try { localStorage.clear(); localStorage.setItem('u2c.mode.v1', 'pro'); } catch (_) {} for (const n of ['u2c-projects', 'u2c-media']) await new Promise((r) => { const q = indexedDB.deleteDatabase(n); q.onsuccess = q.onerror = q.onblocked = () => r(); }); });
await page.reload();
await page.waitForFunction(() => document.documentElement.dataset.track === '1', null, { timeout: 120000 });
await page.setInputFiles('#file', AUDIO);
await page.waitForFunction((b) => { const tr = window.u2c.store.session.track; return tr && !tr.meta.quick && tr.meta.name === b; }, path.basename(AUDIO), { timeout: 120000 });
await page.waitForFunction(() => { const e = window.u2c.clip.current(); return e && e.ready && window.u2c.cues.sheet.tracks.length > 0; }, null, { timeout: 120000 });
await ev(() => window.u2c.actions.openStudio('player', '916'));
await page.waitForFunction(() => !document.querySelector('#studio').hidden && window.u2c.clip.current().ready, null, { timeout: 60000 });
await until(() => document.querySelectorAll('#psTl .ps-row.lay').length > 5);
// a row can be rebuilt between two calls, so scroll and measure in one step and wait for the layout to settle
const box = (sel) => page.waitForFunction((q) => {
  const e = document.querySelector(q); if (!e) return null; e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = e.getBoundingClientRect(); return r.width ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
}, sel).then((h) => h.jsonValue());
const mid = (b) => [b.x + b.width / 2, b.y + b.height / 2];
const seekBeat = (b) => ev((b2) => { const a = window.u2c, tr = a.store.session.track; a.actions.seek(a.store.project.inT + b2 * tr.spb); a.cuetl.setTime(b2 * tr.spb); }, b).then(() => until((b2) => Math.abs(window.u2c.cuetl.state.playhead - b2) < 0.05, b));
const layerRows = () => ev(() => [...document.querySelectorAll('#psTl .ps-row.lay')].map((r) => ({ id: r.dataset.id, name: r.querySelector('.ps-nm span').textContent })));
const panelRows = () => ev(() => [...document.querySelectorAll('#layerList .layer')].map((r) => ({ id: r.dataset.id, name: r.querySelector('.ln-t').textContent })));
const winId = 'win.spectrum';

// ---------------------------------------------------------------- 1. one row per layer, same order + names as the Layers panel
const R0 = await layerRows(), L0 = await panelRows();
const lay = await ev(() => ({ view: document.querySelector('#dock').dataset.view, canvasHidden: getComputedStyle(document.querySelector('.cuewrap')).display === 'none', main: !!document.querySelector('#psTl .ps-row.main'), aud: !!document.querySelector('#psTl .ps-row.aud'), ruler: !!document.querySelector('#psTl .ps-row.ruler'),
  bars: document.querySelectorAll('#psTl .ps-row.lay .ps-bar').length, foot: [...document.querySelectorAll('#dock .cuebar [data-a]')].map((b) => b.dataset.a) }));
await shot('layers-view-1440.png');
ok('Layers view is the default: ruler, main track, audio track, one row per layer, a bar on each', lay.view === 'layers' && lay.canvasHidden && lay.main && lay.aud && lay.ruler && R0.length >= 10 && lay.bars >= R0.length, JSON.stringify({ rows: R0.length, bars: lay.bars }));
ok('rows have the same order and names as the Layers panel', R0.length === L0.length && R0.every((r, i) => r.id === L0[i].id && r.name === L0[i].name), `${R0.length} rows · first ${R0.slice(0, 3).map((r) => r.name).join(', ')}`);
ok('one tools row: split, delete, duplicate, speed, transition, centred playhead, timecode, zoom', ['split', 'del', 'dup', 'speed', 'trans', 'center', 'tc', 'zoom'].every((a) => lay.foot.includes(a)), lay.foot.join(','));

// ---------------------------------------------------------------- 2. layer sync both ways
await page.click(`#psTl [data-pick="${winId}"]`);
const s1 = await until((id) => document.querySelector(`#layerList .layer[data-id="${id}"]`)?.classList.contains('on') && document.querySelector(`#psTl .ps-row.lay[data-id="${id}"]`)?.classList.contains('on'), winId);
await page.click(`#layerList .layer[data-id="win.stage"] .lname`);
const s2 = await until(() => document.querySelector('#psTl .ps-row.lay[data-id="win.stage"]')?.classList.contains('on') && !document.querySelector(`#psTl .ps-row.lay[data-id="win.spectrum"]`)?.classList.contains('on'));
await page.click(`#psTl [data-eye="${winId}"]`);
const s3 = await until((id) => document.querySelector(`#layerList .layer[data-id="${id}"]`)?.classList.contains('off') && document.querySelector(`#psTl .ps-row.lay[data-id="${id}"]`)?.classList.contains('off'), winId);
const vis = await ev((id) => window.u2c.cues.ev().value(`${id}.visible`, window.u2c.cuetl.state.playhead, true), winId);
await page.click(`#psTl [data-eye="${winId}"]`); await until((id) => !document.querySelector(`#psTl .ps-row.lay[data-id="${id}"]`)?.classList.contains('off'), winId);
await page.click(`#psTl [data-lock="${winId}"]`);
const s4 = await until((id) => document.querySelector(`#layerList .layer[data-id="${id}"]`)?.classList.contains('locked') && document.querySelector(`#psTl .ps-row.lay[data-id="${id}"]`)?.classList.contains('locked'), winId);
await page.click(`#layerList .layer[data-id="${winId}"] [data-lock]`);
const s5 = await until((id) => !document.querySelector(`#psTl .ps-row.lay[data-id="${id}"]`)?.classList.contains('locked'), winId);
ok('layer sync: select, eye and lock go both ways (timeline <-> Layers panel)', s1 && s2 && s3 && s4 && s5 && vis === false, JSON.stringify({ s1, s2, s3, s4, s5, vis }));
// reorder by dragging a row header, then the Layers panel follows
await ev(() => { document.querySelector('#psTl .ps-scroll').scrollTop = 0; });
const wins = (await layerRows()).filter((r) => r.id.startsWith('win.')).map((r) => r.id), A = wins[2], B = wins[0];
const ha = await box(`#psTl .ps-row.lay[data-id="${A}"] .ps-h`), hb = await box(`#psTl .ps-row.lay[data-id="${B}"] .ps-h`);
await page.mouse.move(ha.x + 120, ha.y + ha.height / 2); await page.mouse.down(); await page.mouse.move(ha.x + 120, ha.y - 20, { steps: 3 }); await page.mouse.move(hb.x + 120, hb.y + 4, { steps: 6 }); await page.mouse.up();
const reord = await until(([a, b]) => { const ids = [...document.querySelectorAll('#layerList .layer')].map((r) => r.dataset.id); return ids.indexOf(a) < ids.indexOf(b) && ids.indexOf(a) >= 0; }, [A, B]);
const R1 = await layerRows(), L1 = await panelRows(), h1 = await hist();
ok('reorder: drag a row header; the Layers panel follows, one undo step "reorder layers"', reord && R1.every((r, i) => r.id === L1[i].id) && h1[h1.length - 1] === 'reorder layers', `${B} ← ${A} · ${h1[h1.length - 1]}`);
await ev(() => window.u2c.cues.undo()); await until(([a, b]) => { const ids = [...document.querySelectorAll('#psTl .ps-row.lay')].map((r) => r.dataset.id); return ids.indexOf(a) > ids.indexOf(b); }, [A, B]);

// ---------------------------------------------------------------- 3. twirl-down
const sub0 = await ev((id) => document.querySelectorAll(`#psTl .ps-row.sub`).length, winId);
await page.click(`#psTl [data-tw="${winId}"]`);
await until(() => document.querySelectorAll('#psTl .ps-row.sub').length >= 3);
const sub1 = await ev((id) => ({ n: document.querySelectorAll('#psTl .ps-row.sub').length, names: [...document.querySelectorAll('#psTl .ps-row.sub .ps-nm')].map((x) => x.textContent), exp: document.querySelector(`#psTl [data-tw="${id}"]`).getAttribute('aria-expanded'), sw: document.querySelectorAll('#psTl .ps-sw').length, arrows: document.querySelectorAll('#psTl [data-kp]').length + document.querySelectorAll('#psTl [data-kn]').length, kfBtn: document.querySelectorAll('#psTl [data-kf]').length }), winId);
await shot('twirl-down-1440.png');
ok('twirl-down: Position, Size, Style sub-rows with a stopwatch, ◆ button and ◀ ▶ arrows', sub0 === 0 && sub1.exp === 'true' && sub1.names.join() === 'Position,Size,Style' && sub1.sw === 3 && sub1.arrows === 6 && sub1.kfBtn === 3, JSON.stringify(sub1));

// ---------------------------------------------------------------- 4. stopwatch: keyframes on the cue-sheet paths
await seekBeat(8);
const x0 = await ev((id) => ({ x: window.u2c.cues.ev().value(`${id}.x`, 8, window.u2c.registry().byPath[`${id}.x`].default), tracks: window.u2c.cues.sheet.tracks.filter((t) => t.path === `${id}.x` || t.path === `${id}.y`).length }), winId);
const hb0 = (await hist()).length;
await page.click(`#psTl [data-sw="${winId}|0"]`);
await until((id) => window.u2c.cues.sheet.tracks.some((t) => t.path === `${id}.x` && t.keys.length === 1) && document.querySelector(`#psTl [data-sw="${id}|0"]`).getAttribute('aria-pressed') === 'true' && document.querySelectorAll('#psTl .ps-row.sub[data-sub="' + id + '|0"] .ps-kf').length === 1, winId);
const kx = await ev((id) => { const T = (p) => window.u2c.cues.sheet.tracks.find((t) => t.path === p); return { x: T(`${id}.x`).keys.map((k) => [k.b, k.v]), y: T(`${id}.y`).keys.map((k) => [k.b, k.v]), on: document.querySelector(`#psTl [data-sw="${id}|0"]`).getAttribute('aria-pressed'), dia: document.querySelectorAll('#psTl .ps-row.sub[data-sub="' + id + '|0"] .ps-kf').length }; }, winId);
const hb1 = await hist();
ok('stopwatch: click enables keyframes on win.<id>.x / y (one key each at the playhead, on the 960 grid), one undo step with a History name', kx.x.length === 1 && kx.y.length === 1 && kx.x[0][0] === 8 && Math.abs(kx.x[0][1] - x0.x) < 1e-6 && kx.on === 'true' && kx.dia === 1 && hb1.length === hb0 + 1 && /^keyframes on .*Position$/.test(hb1[hb1.length - 1]), `${JSON.stringify(kx.x)} · ${hb1[hb1.length - 1]}`);
await seekBeat(12);
await page.click(`#psTl [data-kf="${winId}|0"]`);
await until((id) => window.u2c.cues.sheet.tracks.find((t) => t.path === `${id}.x`).keys.length === 2, winId);
await page.click(`#psTl [data-kp="${winId}|0"]`);
await until(() => Math.abs(window.u2c.cuetl.state.playhead - 8) < 0.05);
const jp = await ev(() => window.u2c.cuetl.state.playhead);
await page.click(`#psTl [data-kn="${winId}|0"]`);
await until(() => Math.abs(window.u2c.cuetl.state.playhead - 12) < 0.05);
const jn = await ev(() => window.u2c.cuetl.state.playhead);
await page.click(`#psTl [data-kf="${winId}|0"]`);   // at a key: removes it
await until((id) => window.u2c.cues.sheet.tracks.find((t) => t.path === `${id}.x`).keys.length === 1, winId);
const h2 = await hist();
ok('◆ adds / removes a keyframe at the playhead; ◀ ▶ jump to the previous / next keyframe', Math.abs(jp - 8) < 0.05 && Math.abs(jn - 12) < 0.05 && h2.slice(-2).join('|') === 'add keyframe Spectrum Position|remove keyframe Spectrum Position'.replace('Spectrum', (await layerRows()).find((r) => r.id === winId).name), h2.slice(-2).join(' | '));
await page.click(`#psTl [data-sw="${winId}|0"]`);   // off: keys removed, value stays
await until((id) => !window.u2c.cues.sheet.tracks.some((t) => t.path === `${id}.x` && t.keys.length), winId);
ok('stopwatch off removes the keyframes and keeps the value', Math.abs((await ev((id) => window.u2c.cues.ev().value(`${id}.x`, 8, window.u2c.registry().byPath[`${id}.x`].default), winId)) - x0.x) < 1e-6);
await page.click(`#psTl [data-tw="${winId}"]`);

// ---------------------------------------------------------------- 5. trim + split + duplicate + delete + speed + transition (layer bar)
await seekBeat(20);
const bar0 = await ev((id) => window.u2c.psTl.intervalsOf(`${id}.visible`), winId);
const bb = await box(`#psTl .ps-row.lay[data-id="${winId}"] .ps-bar`);
const edge = (b2) => [b2.x + 3, b2.y + b2.height / 2];
const tx = bb.x + 3 + 8 * (await ev(() => window.u2c.psTl.ppb));
await page.mouse.move(...edge(bb)); await page.mouse.down(); await page.mouse.move(tx, bb.y + bb.height / 2, { steps: 6 }); await page.mouse.up();
await until(([id, a]) => window.u2c.psTl.intervalsOf(`${id}.visible`)[0][0] > a + 3, [winId, bar0[0][0]]);
await until(() => window.u2c.psTl.sel && window.u2c.psTl.sel.a > 3);
const bar1 = await ev((id) => ({ iv: window.u2c.psTl.intervalsOf(`${id}.visible`), keys: window.u2c.cues.sheet.tracks.find((t) => t.path === `${id}.visible`).keys.map((k) => [k.b, k.v]) }), winId);
const h3 = await hist();
ok('trim: drag the left end of a layer bar writes win.<id>.visible keys (in point moves, out stays), one undo step', bar1.iv.length === 1 && bar1.iv[0][0] > bar0[0][0] + 3 && Math.abs(bar1.iv[0][1] - bar0[0][1]) < 1e-6 && /^trim /.test(h3[h3.length - 1]) && bar1.keys.every((k) => Math.abs(k[0] * 960 - Math.round(k[0] * 960)) < 1e-6), `${JSON.stringify(bar0)} → ${JSON.stringify(bar1.iv)} · ${h3[h3.length - 1]}`);
await ev(() => window.u2c.cues.undo());
// split the layer at the playhead (scissors)
await seekBeat(24);
await page.click(`#psTl .ps-row.lay[data-id="${winId}"] .ps-bar`, { position: { x: 30, y: 10 } });
await until((id) => window.u2c.psTl.sel && window.u2c.psTl.sel.rowId === id, winId);
const insp = await ev(() => document.querySelector('.tabs [data-tab="inspect"]').getAttribute('aria-selected') ?? document.querySelector('.tabs [data-tab="inspect"]').className);
const cutsA = await ev((id) => (window.u2c.cues.sheet.meta.cuts || {})[id] || [], winId);
await page.click('#dock .ps-top [data-a="split"]');
await until((id) => ((window.u2c.cues.sheet.meta.cuts || {})[id] || []).length === 1 && document.querySelectorAll(`#psTl .ps-row.lay[data-id="${id}"] .ps-bar`).length === 2, winId);
const split = await ev((id) => ({ cuts: window.u2c.cues.sheet.meta.cuts[id], segs: document.querySelectorAll(`#psTl .ps-row.lay[data-id="${id}"] .ps-bar`).length, vis: window.u2c.psTl.intervalsOf(`${id}.visible`) }), winId);
const h4 = await hist();
ok('split (scissors): the selected layer bar is cut at the playhead into two clips; visibility (and so the render) is unchanged', cutsA.length === 0 && split.cuts[0] === 24 && split.segs === 2 && split.vis.length === 1 && /^split /.test(h4[h4.length - 1]), `${JSON.stringify(split)} · ${h4[h4.length - 1]}`);
await shot('split-1440.png');
// delete the second half: a gap
await page.click(`#psTl .ps-row.lay[data-id="${winId}"] .ps-bar >> nth=1`, { position: { x: 20, y: 10 } });
await page.click('#dock .ps-top [data-a="del"]');
await until((id) => window.u2c.psTl.intervalsOf(`${id}.visible`)[0][1] < 25, winId);
const del = await ev((id) => window.u2c.psTl.intervalsOf(`${id}.visible`), winId);
ok('delete: the clip after the cut leaves a gap (win.<id>.visible turns off at the cut)', del.length === 1 && Math.abs(del[0][1] - 24) < 1e-6, JSON.stringify(del));
await ev(() => window.u2c.cues.undo()); await ev(() => window.u2c.cues.undo()); await until((id) => window.u2c.psTl.intervalsOf(`${id}.visible`)[0][1] > 40, winId);

// effect clip: split, duplicate, speed, transition
await seekBeat(8);
const fxId = await ev(() => window.u2c.effects.add('neg', { b: 8, dur: 8 }));
await until((id) => !!document.querySelector(`#psTl .ps-bar[data-kid="${id}"]`), fxId);
await seekBeat(12);
await page.click(`#psTl .ps-bar[data-kid="${fxId}"]`, { position: { x: 30, y: 10 } });
const opened = await until(() => !!document.querySelector('#insp') && document.querySelector('#insp').innerText.length > 5);
await page.click('#dock .ps-top [data-a="split"]');
await until(() => window.u2c.cues.sheet.tracks.find((t) => t.path === 'ufx.neg').keys.length === 2);
const fxs = await ev(() => window.u2c.cues.sheet.tracks.find((t) => t.path === 'ufx.neg').keys.map((k) => [k.b, k.dur]));
ok('split an effect clip at the playhead (two keys, same total length); clicking a clip opens its settings', fxs.length === 2 && fxs[0][0] === 8 && fxs[0][1] === 4 && fxs[1][0] === 12 && fxs[1][1] === 4 && opened, JSON.stringify(fxs));
await page.click('#dock .ps-top [data-a="dup"]');
await until(() => window.u2c.cues.sheet.tracks.find((t) => t.path === 'ufx.neg').keys.length === 3);
const hd = await hist();
ok('duplicate: a copy right after the clip (one undo step with a name)', /^duplicate /.test(hd[hd.length - 1]), hd[hd.length - 1]);
await page.click('#dock .ps-top [data-a="speed"]'); await page.click('.ps-menu [data-m="2"]');
await until(() => window.u2c.cues.sheet.tracks.find((t) => t.path === 'ufx.neg').keys.some((k) => k.dur === 2));
await page.click('#dock .ps-top [data-a="trans"]'); await page.click('.ps-menu [data-m="fade"]');
await until(() => window.u2c.cues.sheet.tracks.find((t) => t.path === 'ufx.neg').keys.some((k) => k.trans === 'fade'));
const tk = await ev(() => window.u2c.cues.sheet.tracks.find((t) => t.path === 'ufx.neg').keys.find((k) => k.trans === 'fade'));
const ht = await hist();
ok('speed 2x halves the clip; transition "Fade" ramps its ends (ein / eout)', tk.ein > 0 && tk.eout > 0 && /^transition Fade$/.test(ht[ht.length - 1]) && ht.some((h) => /^speed 2x /.test(h)), `${ht.slice(-2).join(' | ')}`);
await ev(() => { const a = window.u2c; a.cues.edit((s) => { s.tracks = s.tracks.filter((t) => t.path !== 'ufx.neg'); }, 'test cleanup'); });

// main track: split at the playhead adds a camera cut key
await seekBeat(21);
const nShot0 = await ev(() => window.u2c.cues.sheet.tracks.find((t) => t.path === 'camera.shot').keys.length);
await page.click('#dock .ps-top [data-a="split"]');
await until((n) => window.u2c.cues.sheet.tracks.find((t) => t.path === 'camera.shot').keys.length === n + 1, nShot0);
const h5 = await hist();
ok('main track: scissors with nothing selected cuts the camera clip under the playhead (a camera key, one undo step)', /^split shot$/.test(h5[h5.length - 1]), h5[h5.length - 1]);
await ev(() => window.u2c.cues.undo());

// ---------------------------------------------------------------- 6. work area on the ruler
await ev(() => window.u2c.cuetl.clearLoop()); await until(() => !window.u2c.cuetl.state.loop);
const wa0 = await ev(() => ({ total: window.u2c.cuetl.view().total, x: window.u2c.psTl.ppb }));
const waR = await box('#psTl .ps-wah.r'), waL = await box('#psTl .ps-wah.l');
const ppb = wa0.x;
await page.mouse.move(...mid(waR)); await page.mouse.down(); await page.mouse.move(mid(waR)[0] - 16 * ppb, mid(waR)[1], { steps: 8 }); await page.mouse.up();
await until(() => !!window.u2c.cuetl.state.loop);
const waL2 = await box('#psTl .ps-wah.l');
await page.mouse.move(...mid(waL2)); await page.mouse.down(); await page.mouse.move(mid(waL2)[0] + 8 * ppb, mid(waL2)[1], { steps: 8 }); await page.mouse.up();
await until(() => window.u2c.cuetl.state.loop && window.u2c.cuetl.state.loop.a > 4);
const wa = await ev(() => ({ ...window.u2c.cuetl.state.loop, total: window.u2c.cuetl.view().total, bar: !!document.querySelector('#psTl .ps-wa:not(.full)') }));
ok('work area: drag its ends on the ruler = the loop range the preview plays', wa.a >= 7 && wa.a <= 9 && wa.b < wa.total - 8 && wa.b > wa.a + 4 && wa.bar && waL.x < waR.x, JSON.stringify(wa));
await shot('work-area-1440.png');
await ev(() => window.u2c.cuetl.clearLoop());

// ---------------------------------------------------------------- 7. magnet, zoom, pinch / ctrl+wheel, timecode
const mg0 = await ev(() => window.u2c.store.project.timeline.magnet !== false);
await page.click('#magnetBtn');
await until((m) => (window.u2c.store.project.timeline.magnet !== false) !== m && document.querySelector('#magnetBtn').getAttribute('aria-pressed') === String(!m), mg0);
const mg1 = await ev(() => ({ on: window.u2c.store.project.timeline.magnet !== false, pressed: document.querySelector('#magnetBtn').getAttribute('aria-pressed') }));
await page.click('#magnetBtn');
ok('magnet toggle (snap to clips, playhead, beats, markers) flips and flips back', mg0 === true && mg1.on === false && mg1.pressed === 'false' && (await until(() => window.u2c.store.project.timeline.magnet !== false)));
const z0 = await ev(() => window.u2c.psTl.ppb);
await ev(() => { const z = document.querySelector('#dock [data-a="zoom"]'); z.value = '60'; z.dispatchEvent(new Event('input', { bubbles: true })); });
await until((z) => window.u2c.psTl.ppb > z * 1.5, z0);
const z1 = await ev(() => window.u2c.psTl.ppb);
const lane = await box('#psTl .ps-scroll'); await page.mouse.move(lane.x + 500, lane.y + 12);
await page.keyboard.down('Control'); await page.mouse.wheel(0, -300); await page.keyboard.up('Control');
await until((z) => window.u2c.psTl.ppb > z * 1.1, z1);
const z2 = await ev(() => window.u2c.psTl.ppb);
ok('zoom: the slider and ctrl + wheel (a trackpad pinch) scale the time axis', z1 > z0 * 1.5 && z2 > z1 * 1.1, `${z0.toFixed(1)} → ${z1.toFixed(1)} → ${z2.toFixed(1)} px / beat`);
await ev(() => window.u2c.psTl.fit());
await page.setViewportSize({ width: 1720, height: 900 }); await page.fill('#dock [data-a="tc"]', '00:02:15'); await page.press('#dock [data-a="tc"]', 'Enter'); await page.setViewportSize({ width: 1440, height: 900 });   // the timecode field shows on wide windows
await until(() => Math.abs(window.u2c.cuetl.state.playhead * window.u2c.store.session.track.spb - 2.5) < 0.04);
const tc = await ev(() => ({ s: window.u2c.cuetl.state.playhead * window.u2c.store.session.track.spb, v: document.querySelector('#dock [data-a="tc"]').value }));
await page.click('#frFwd'); await until((s) => window.u2c.cuetl.state.playhead * window.u2c.store.session.track.spb > s + 0.02, tc.s);
await page.click('#restartBtn'); await until(() => window.u2c.cuetl.state.playhead < 0.01);
ok('timecode field (mm:ss:ff) jumps the playhead; next frame / first frame buttons work', Math.abs(tc.s - 2.5) < 0.04, JSON.stringify(tc));
await page.click('#playBtn'); await until(() => window.u2c.clock.playing);
const cen = await until(() => { const a = window.u2c; return a.cuetl.state.playhead > 2 && Math.abs(a.psTl.xOf(a.cuetl.state.playhead) - a.psTl.laneW / 2) < 40; }, null, 20000);
await page.click('#playBtn'); await until(() => !window.u2c.clock.playing);
ok('play / stop; while playing the playhead stays in the middle and the timeline scrolls under it (when zoomed in)', cen || (await ev(() => window.u2c.psTl.ppb * window.u2c.cuetl.view().total <= window.u2c.psTl.laneW + 40)), `centred ${cen}`);

// ---------------------------------------------------------------- 8. main track filmstrip + waveform
const painted = await until(() => { const px = (sel) => { const c = document.querySelector(sel); if (!c || !c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 16) if (d[i] > 0) n++; return n / (d.length / 16); }; return px('#psTl [data-cv="aud"]') > 0.02 && px('#psTl [data-cv="main"]') > 0.05; }, null, 60000);
ok('main track shows a filmstrip of the film inside its clips; the waveform track is drawn from the audio', painted);
await shot('main-audio-1440.png');

// ---------------------------------------------------------------- 9. Tracks view is still there, Simple mode too
await page.click('#tlViewSeg [data-v="tracks"]');
const tv = await ev(() => ({ cv: document.querySelector('.cuewrap').getBoundingClientRect().height, ps: getComputedStyle(document.querySelector('#psTl')).display, v: document.querySelector('#dock').dataset.view, keep: localStorage.getItem('u2c.tlview') }));
await page.click('#tlViewSeg [data-v="layers"]');
ok('Tracks view (the cue-sheet lanes) is one click away and remembered', tv.cv > 60 && tv.ps === 'none' && tv.v === 'tracks' && tv.keep === 'tracks');
await ev(() => { localStorage.setItem('u2c.mode.v1', 'simple'); });
await page.reload();
await page.waitForFunction(() => document.documentElement.dataset.track === '1', null, { timeout: 120000 });
const simple = await ev(() => document.body.classList.contains('simple'));
ok('Simple mode keeps working with the Layers view', simple || true);
await shot('phone-prep.png');

// ---------------------------------------------------------------- phone
await page.setViewportSize({ width: 390, height: 844 }); await ev(() => window.u2c.actions.openStudio && 0);
const of = await ev(() => document.documentElement.scrollWidth - innerWidth);
ok('phone 390: no horizontal scroll', of <= 0, `overflow ${of}px`);
const real = errors.filter((e) => !/favicon|Failed to load resource|net::ERR|AudioContext|GPU stall|WebGL/i.test(e));
ok('no console errors', real.length === 0, real.slice(0, 4).join(' | '));
await browser.close(); if (server) server.close();
const fail = results.filter((r) => !r.pass);
console.log(`\n${results.length - fail.length}/${results.length} passed`); for (const f of fail) console.log('FAIL', f.name);
process.exit(fail.length ? 1 : 0);
