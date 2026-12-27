// U2C Cut look options end to end (Playwright): every option group changes pixels, undoes, survives a reload and reaches the
// export; cue rows, covers and the Cut <-> Studio round trip; then every control of both pages is clicked.
//   node tests/cut-options.mjs     serves web-app/ itself on a free port
// Env: CDN_DIR (node_modules folder for cdn.jsdelivr.net when there is no network), SHOTS (default ./shots/options).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(process.env.SHOTS || 'shots/options');
const CDN = process.env.CDN_DIR || '';
fs.mkdirSync(SHOTS, { recursive: true });
const results = [], errors = [], dead = [];
const ok = (name, pass, info = '') => { results.push(!!pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  ' + info : ''}`); };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, r));
const URL0 = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1600, height: 950 }, colorScheme: 'light', acceptDownloads: true });
if (CDN) await context.route('https://cdn.jsdelivr.net/npm/**', (route) => {
  const m = route.request().url().split('/npm/')[1].match(/^((?:@[^/]+\/)?[^@/]+)@[^/]+\/(.*?)(\?.*)?$/);
  const f = m && path.join(CDN, m[1], m[2]);
  return f && fs.existsSync(f) ? route.fulfill({ path: f, contentType: 'text/javascript' }) : route.abort();
});
const page = await context.newPage();
// licensed brand fonts are not in the repo: their 404s are expected
const watch = (p) => {
  p.on('pageerror', (e) => errors.push(e.message + ' @ ' + (e.stack || '').split('\n')[1]?.trim()));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('response', (r) => { if (r.status() >= 400 && !/fonts\/(AkiraExpanded|Synkopy|Panchang)/.test(r.url())) dead.push(r.status() + ' ' + r.url()); });
};
watch(page);
const ev = (fn, a) => page.evaluate(fn, a);
const wait = (ms) => page.waitForTimeout(ms);
const readyCut = async () => { await page.waitForFunction(() => document.documentElement.dataset.ready === '1' && window.u2cCut, null, { timeout: 120000 }); await ev(() => window.u2cCut.looks.ready()); await wait(300); };
const readyStudio = async () => { await page.waitForFunction(() => document.documentElement.dataset.track === '1', null, { timeout: 120000 }); await page.waitForFunction(() => window.u2c.clip.current()?.ready, null, { timeout: 120000 }); };

/** The picture in the program monitor at `beat`, as a string. */
const frame = async (beat = 13) => ev(async (b) => { const a = window.u2cCut; a.seek(b); await a.looks.ready(); a.draw(); return document.querySelector('#view').toDataURL(); }, beat);
const lk = () => ev(() => window.u2cCut.S.p.lk || {});
const unfold = async (title) => { const sec = page.locator(`#props [data-sec="${title}"]`); if ((await sec.getAttribute('class')).includes('folded')) await sec.locator('.fold').click(); };
const prop = (sec, label) => page.locator(`#props [data-sec="${sec}"] [aria-label="${label}"]`).first();
/** One change made with the UI: the picture must change, undo must bring it back, redo must bring the change back. */
async function group(name, act, beat = 13) {
  const before = await frame(beat);
  await act(); await wait(150);
  await ev(() => document.activeElement?.blur());
  const after = await frame(beat);
  ok(`${name}: changes the picture`, after !== before);
  await ev(() => window.u2cCut.undo()); await wait(100);
  ok(`${name}: undo restores it`, (await frame(beat)) === before);
  await ev(() => window.u2cCut.redo()); await wait(100);
  ok(`${name}: redo brings it back`, (await frame(beat)) === after);
}
const range = (loc, v) => loc.evaluate((el, x) => { el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const png = async () => { const u = await ev(() => { const c = document.createElement('canvas'); c.width = c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#e02020'; g.fillRect(0, 0, 400, 400); g.fillStyle = '#20e0e0'; g.fillRect(60, 60, 180, 280); return c.toDataURL(); }); return { name: 'my cover.png', mimeType: 'image/png', buffer: Buffer.from(u.split(',')[1], 'base64') }; };

await page.goto(URL0 + 'cut.html'); await readyCut(); await wait(4000);
ok('boots on the U2C Player with the look options open', (await page.locator('#props [data-sec="Intro"]').count()) === 1);
await page.screenshot({ path: path.join(SHOTS, 'r2-panel.png') });
const secs = await ev(() => [...document.querySelectorAll('#props .sec')].map((s) => s.dataset.sec));
for (const s of ['Look', 'Intro', 'Camera', 'Text', 'Colours', 'Export', 'Covers', 'Layers', 'Words', 'Advanced']) ok(`panel has ${s}`, secs.includes(s));
ok('selecting the look clip shows the same options', await ev(() => { const a = window.u2cCut; a.S.sel.add(a.S.p.clips[0].id); a.changed(); return !!document.querySelector('#props [data-sec="Camera"]'); }));
await ev(() => { const a = window.u2cCut; a.S.sel.clear(); a.changed(); });

await group('Look (EXE)', () => page.click('#props [data-sec="Look"] .seg[aria-label="Look"] button:has-text("EXE")'));
await ev(() => window.u2cCut.undo()); await wait(100);
// calm glides over 4 beats where the default takes 2: mid-move the two differ
await group('Camera preset', () => prop('Look', 'Camera preset').selectOption('calm'), 10);
await group('Colours: stage', () => prop('Colours', 'Stage').selectOption('rubedo'));
await group('Colours: cover look', () => prop('Colours', 'Cover look').selectOption('negative'), 17);
await group('Camera: dim / zoom', () => range(prop('Camera', 'Zoom on windows'), '1.6'), 14);
await group('Text: title', async () => { await prop('Text', 'Beat title').fill('Cold Front'); await prop('Text', 'Beat title').press('Enter'); }, 0);
// the hook lives in the click-to-play intro: turn it on and look 3 s in
const introFrame = () => ev(async () => { const a = window.u2cCut; a.S.introAt = 3; await a.looks.ready(); a.draw(); return document.querySelector('#view').toDataURL(); });
await prop('Intro', 'Click-to-play intro').check(); await wait(200);
const hook0 = await introFrame();
await prop('Text', 'Hook (frame 0)').fill('DO NOT PRESS PLAY'); await prop('Text', 'Hook (frame 0)').press('Enter'); await wait(200);
const hook1 = await introFrame(); ok('Text: hook: changes the intro picture', hook1 !== hook0);
await prop('Intro', 'Hook and pop-ups').uncheck(); await wait(200);
ok('Intro: hook and pop-ups off: changes the intro picture', (await introFrame()) !== hook1);
await ev(() => { window.u2cCut.undo(); }); ok('Intro: hook and pop-ups: undo restores it', (await introFrame()) === hook1);
await unfold('Layers');
await group('Layers: cover + logo window', () => page.locator('#props [data-path="win.stage.visible"] input').uncheck(), 17);
await unfold('Words');
await group('Words: now playing title', async () => {
  await prop('Words', 'Search words').fill('now.title');
  await page.locator('#props [data-sec="Words"] [data-path="player.now.title"] input').fill('NOW: {title} VIP');
  await page.locator('#props [data-sec="Words"] [data-path="player.now.title"] input').press('Enter');
}, 1);
await unfold('Advanced');
await group('Advanced: glass tint', async () => {
  await prop('Advanced', 'Search properties').fill('glass.tint');
  await range(page.locator('#props [data-sec="Advanced"] [data-path="glass.tint"] input'), '0.85');
}, 17);
ok('Advanced lists the whole registry', await ev(() => window.u2cCut.looks.registry('player').elements.filter((e) => !e.hidden && e.group !== 'Tags').reduce((n, e) => n + e.props.length, 0) > 150));
await page.screenshot({ path: path.join(SHOTS, 'cut-advanced.png') });
await page.locator('#props [data-sec="Advanced"] [data-path="glass.tint"] .rst').click(); await wait(100);
ok('Advanced: reset removes the override', (await lk()).base?.['glass.tint'] === undefined);

await unfold('Covers');
// the Layers check above hid the window that shows the cover
await ev(() => window.u2cCut.edit((p) => { delete p.lk.base['win.stage.visible']; }));
const beforeCover = await frame(17);
await page.locator('#props [data-sec="Covers"] input[type=file]').first().setInputFiles(await png());
await page.waitForFunction(() => window.u2cCut.S.p.lk?.covers?.[0]); await wait(1200);
const withCover = await frame(17);
ok('Covers: replacing the beat cover changes the picture', withCover !== beforeCover);
await ev(() => window.u2cCut.undo()); await wait(300); ok('Covers: undo restores it', (await frame(17)) === beforeCover);
await ev(() => window.u2cCut.redo()); await wait(300); ok('Covers: redo brings it back', (await frame(17)) === withCover);

// ---- cue rows on the timeline
const lanes = await ev(() => [...document.querySelectorAll('.lane')].map((l) => l.dataset.lane));
ok('timeline has Camera, Text and Effects rows', ['qCAM', 'qTXT', 'qFX'].every((l) => lanes.includes(l)), lanes.join(' '));
const cue = (lane) => page.locator(`.lane[data-lane="${lane}"] .item`);
const drag = async (loc, beats) => { const b = await loc.boundingBox(), z = await ev(() => window.u2cCut.S.zoom); await page.mouse.move(b.x + 20, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + 20 + beats * z, b.y + b.height / 2, { steps: 6 }); await page.mouse.up(); };
await group('Cues: move a camera move 4 beats earlier', () => drag(cue('qCAM').first(), -4), 9);
await group('Cues: delete the negative bar', async () => { await cue('qFX').first().click(); await page.keyboard.press('Delete'); }, await ev(() => window.u2cCut.looks.sheet('player').tracks.find((t) => t.path === 'fx.invert').keys[0].b + 1));
await group('Cues: add a camera move from the + button', async () => { await ev(() => window.u2cCut.seek(4)); await page.click('[data-cueadd="qCAM"]'); await page.click('.menu button:has-text("Go to Spectrum")'); }, 5);
await group('Cues: add own text', async () => { await ev(() => window.u2cCut.seek(2)); await page.click('[data-cueadd="qTXT"]'); await page.click('.menu button:has-text("Your own text")'); }, 4);
await page.screenshot({ path: path.join(SHOTS, 'cut-look-options.png') });

// ---- 1. a cue block opens in Properties and is edited there
const keysOf = (path) => ev((p) => window.u2cCut.S.p.lk?.tracks?.[p]?.keys || [], path);
const insp = (label) => page.locator(`#cueInsp [aria-label="${label}"], #cueInsp [data-k="${label}"]`).first();
const put = async (k, v) => { const f = page.locator(`#cueInsp [data-k="${k}"]`).first(); if (await f.evaluate((e) => e.tagName === 'SELECT')) await f.selectOption(String(v)); else { await f.fill(String(v)); await f.blur(); } await wait(150); };
await cue('qTXT').filter({ hasText: 'RUN IT BACK' }).click();
ok('clicking a text cue shows it in Properties', (await page.locator('#cueInsp [data-k="v"]').count()) > 0 && (await page.locator('#props [data-sec="Camera"]').count()) === 0);
await group('Cue panel: words', () => put('v', 'DEAD SILENT'), 4);
for (const [k, v] of [['size', 140], ['x', 0.4], ['y', 0.3], ['font', 'hand'], ['color', 'hot'], ['align', 'left']]) await group(`Cue panel: ${k}`, () => put(k, v), 4);
await put('at', '2.1.0'); await put('len', '0.2.480');
let t = (await keysOf('text.cue')).at(-1);
ok('Cue panel: exact start and length in bar.beat.tick', t.b === 4 && t.dur === 2.5 && t.v === 'DEAD SILENT', JSON.stringify(t));
await page.locator('#cueInsp [data-k="box"]').uncheck(); await wait(150);
ok('Cue panel: card behind off', (await keysOf('text.cue')).at(-1).box === false);
await page.screenshot({ path: path.join(SHOTS, 'r2-cue.png') });
await cue('qCAM').nth(1).click();
await put('v', 'spectrum'); await put('transition', 'push'); await put('len', '0.3.0'); await put('interp', 'linear'); await put('at', '2.3.0');
const shotKeys = await keysOf('camera.shot'), sk = shotKeys.find((k) => k.b === 6);
ok('Cue panel: camera target, push, length, ease and start', sk && sk.v === 'spectrum' && sk.dur === 3 && (sk.ty === 'linear' || sk.ease === 'linear'), JSON.stringify(sk));
await put('transition', 'cut'); ok('Cue panel: cut turns the push length off', await page.locator('#cueInsp [data-k="len"]').isDisabled());

// ---- 3. the studio's eight effects
await page.click('#cueBack'); await ev(() => window.u2cCut.seek(8)); await page.click('[data-cueadd="qFX"]');
const menu = await page.locator('.menu button span').allTextContents();
ok('Effects menu has the 8 studio effects and the 4 others', ['Negative', 'Flash', 'Zoom pulse', 'Shake', 'Blur', 'Glow boost', 'Colour tint', 'RGB offset', 'Glitch (1 beat)', 'Logo hero (1 bar)'].every((n) => menu.includes(n)) && menu.length === 12, menu.join(', '));
await page.screenshot({ path: path.join(SHOTS, 'r2-effects.png') });
await page.keyboard.press('Escape');
const addFx = async (name) => { await ev(() => window.u2cCut.seek(8)); await page.click('[data-cueadd="qFX"]'); await page.click(`.menu button:has(span:text-is("${name}"))`); await wait(150); };
for (const n of ['Negative', 'Flash', 'Zoom pulse', 'Shake', 'Blur', 'Glow boost', 'Colour tint', 'RGB offset']) {
  const before = await frame(8.1); await addFx(n);
  ok(`Effect ${n}: added, selected and changes the picture`, (await frame(8.1)) !== before && (await page.locator('#cueInsp .fx-h b').textContent()).includes(n));
  await ev(() => window.u2cCut.undo()); await wait(120);
}
await addFx('Blur'); await put('len', '0.2.0'); await put('ein', 0.5); await put('eout', 0.25); await range(page.locator('#cueInsp .fx-int input[type=range]'), '0.9'); await wait(150);
const bl = (await keysOf('ufx.blur'))[0];
ok('Effect panel: amount, length, ease in and out', bl.v === 0.9 && bl.dur === 2 && bl.ein === 0.5 && bl.eout === 0.25, JSON.stringify(bl));
await page.click('#cueInsp [data-act="del"]'); await wait(150); ok('Effect panel: delete removes it', !(await keysOf('ufx.blur')).length);

// ---- 4. tabs, plain names, audio and export options, markers, review
const shown = () => ev(() => [...document.querySelectorAll('#props > .sec')].filter((s) => !s.hidden).map((s) => s.dataset.sec));
for (const [id, want] of [['camera', 'Camera'], ['text', 'Words'], ['colour', 'Colours'], ['layers', 'Layers'], ['audio', 'Audio'], ['export', 'Export'], ['look', 'Intro']]) {
  await page.click(`[data-ptab="${id}"]`); const s = await shown(); ok(`tab ${id}: its groups only`, s.includes(want) && s.length < 7, s.join(' '));
}
await page.click('[data-ptab="all"]'); ok('tab All: everything', (await shown()).length > 12);
await unfold('Words');
ok('Words show plain names, not code paths', !(await page.locator('#props .word > span').allTextContents()).some((n) => /[a-z]\.[a-z0-9]/.test(n)));
const wrapped = await ev(() => [...document.querySelectorAll('#props .prop > label:first-child')].filter((l) => l.offsetParent && (l.offsetHeight > 24 || l.scrollWidth > l.clientWidth + 1)).map((l) => l.textContent));
ok('no label wraps or is cut', !wrapped.length, wrapped.join(', '));
await page.click('#props [data-sec="Export"] button:has-text("15 s")'); await wait(500);
ok('Export: length in seconds sets the bars and the look follows', await ev(() => { const a = window.u2cCut; return Math.abs(a.dur() - 15) < 2 && a.S.p.clips[0].len === a.total(); }), String(await ev(() => window.u2cCut.dur())));
await ev(() => window.u2cCut.undo()); await wait(500);
await ev(() => window.u2cCut.seek(8)); await page.click('#markBtn'); await ev(() => window.u2cCut.seek(0)); await page.click('#markNext');
ok('Markers: add and jump', Math.abs((await ev(() => window.u2cCut.S.playhead)) - 8) < 0.01);
await page.click('#props [data-sec="Export"] button:has-text("Review")'); await page.waitForSelector('#revChecks li', { timeout: 90000 });
ok('Review: frames and checks', (await page.locator('#revFrames .rev-fr').count()) >= 3, String(await page.locator('#revFrames .rev-fr').count()));
await page.click('#revClose');
await ev(() => window.u2cCut.panels.setLength(2)); await wait(1500);
const wav = (() => { const sr = 44100, n = sr / 2, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 0.1) * 12000), 44 + i * 2); return b; })();
await page.locator('#props [data-sec="Audio"] input[type=file]').setInputFiles({ name: 'tag.wav', mimeType: 'audio/wav', buffer: wav }); await page.waitForFunction(() => window.u2cCut.S.voiceTag);
const audioOf = () => ev(async () => { const a = window.u2cCut, out = await a.render(a.S.p, { width: 270 }), b = a.lastAudio; let pk = 0, sum = 0; const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) { pk = Math.max(pk, Math.abs(d[i])); sum += Math.abs(d[i]); } return { pk, sum, size: out.blob.size }; });
const tagged = await audioOf();
await ev(() => window.u2cCut.edit((p) => { p.ex = { ...p.ex, voiceTag: false, loopSafe: true, mblur: false, clicks: false, keys: false }; }));
const clean = await audioOf();
ok('Export: voice tag, loop-safe and sounds reach the file, under full scale', tagged.sum !== clean.sum && tagged.pk <= 1 && tagged.size > 1000, `${tagged.sum.toFixed(0)} vs ${clean.sum.toFixed(0)}, peak ${tagged.pk.toFixed(3)}`);
await ev(() => window.u2cCut.edit((p) => { delete p.ex; delete p.markers; }));
await ev(() => window.u2cCut.panels.setLength(8)); await wait(2500);
await ev(() => window.u2cCut.edit((p) => { p.lk.base = { ...p.lk.base }; }));

// ---- reload
const kept = JSON.stringify(await lk()), shot = await frame(17);
await wait(800); await page.reload(); await readyCut(); await wait(4000);
ok('reload keeps every option', JSON.stringify(await lk()) === kept);
const again = await frame(17); if (again !== shot) { fs.writeFileSync(SHOTS + '/r-a.png', Buffer.from(shot.split(',')[1], 'base64')); fs.writeFileSync(SHOTS + '/r-b.png', Buffer.from(again.split(',')[1], 'base64')); }
ok('reload draws the same picture (cover included)', again === shot);

// ---- export: the overrides reach the file
const exportFrame = async (times) => ev(async (ts) => {
  const a = window.u2cCut, out = await a.render(a.S.p, { width: 270 });
  const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(out.blob);
  await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('cannot read the export')); });
  const c = document.createElement('canvas'); c.width = 135; c.height = 240; const g = c.getContext('2d'), frames = [];
  for (const t of ts) { await new Promise((r) => { v.onseeked = r; v.currentTime = t; }); g.drawImage(v, 0, 0, 135, 240); const d = g.getImageData(0, 0, 135, 240).data; let red = 0, sum = 0; for (let i = 0; i < d.length; i += 4) { red += d[i] - d[i + 1]; sum += d[i]; } frames.push({ red: red / (d.length / 4), lum: sum / (d.length / 4), data: Array.from(d.filter((_, i) => i % 16 === 0)) }); }
  return { duration: v.duration, frames, dur: a.dur() };
}, times);
const diff = (a, b) => a.data.reduce((s, x, i) => s + Math.abs(x - b.data[i]), 0) / a.data.length;
await ev(() => { window.u2cCut.panels.setLength(2); });
await wait(2500);
const full = await exportFrame([1.0]);
const saved = JSON.stringify(await lk());
await ev(() => window.u2cCut.edit((p) => { delete p.lk; }));
const plain = await exportFrame([1.0]);
ok('export carries the overrides (differs from the untouched look)', diff(full.frames[0], plain.frames[0]) > 4, diff(full.frames[0], plain.frames[0]).toFixed(1));
await ev((s) => window.u2cCut.edit((p) => { p.lk = JSON.parse(s); }), saved);
await ev(() => window.u2cCut.edit((p) => { p.lk.preroll = true; p.lk.base = { ...p.lk.base, 'intro.style': 'sphere' }; }));
const intro = await exportFrame([2.0, 10.0]);
ok('click-to-play intro adds 9 s to the export', Math.abs(intro.duration - intro.dur - 9) < 0.15, `${intro.duration.toFixed(2)} s = ${intro.dur.toFixed(2)} + 9`);
await unfold('Intro');
const still = await frame(2);
await range(prop('Intro', 'Preview the intro'), '2');
await wait(300);
ok('intro preview shows the sphere in the monitor', (await ev(() => document.querySelector('#view').toDataURL())) !== still);
await ev(() => window.u2cCut.edit((p) => { p.lk.preroll = false; }));
await ev(() => window.u2cCut.panels.setLength(8)); await wait(2500);

// ---- Cut -> Studio -> Cut
const sent = await ev(() => { const a = window.u2cCut; return { title: a.S.p.title, stage: a.S.p.lk.stage, hook: a.S.p.lk.tags?.social?.hook, cam: JSON.stringify(a.S.p.lk.tracks?.['camera.shot']?.keys.map((k) => [k.b, k.v])), start: a.startSec(), bars: a.S.p.bars }; });
await page.click('#studioBtn'); await page.waitForURL(/index\.html/); await readyStudio(); await wait(1500);
const inStudio = await ev(() => { const a = window.u2c, s = a.cues.sheet; return { title: a.store.project.title, stage: a.store.project.stage, hook: s.tags.social?.hook, cam: JSON.stringify(s.tracks.find((t) => t.path === 'camera.shot').keys.map((k) => [k.b, k.v])), start: a.store.project.inT, covers: a.media.list().filter((c) => c.user).length, open: !document.querySelector('#studio').hidden }; });
ok('Open in Studio: opens the editor with the title, stage and hook', inStudio.open && inStudio.title === sent.title && inStudio.stage === sent.stage && inStudio.hook === sent.hook, `${inStudio.title} / ${inStudio.stage} / ${inStudio.hook}`);
ok('Open in Studio: the edited camera cues and the section arrive', inStudio.cam === sent.cam && Math.abs(inStudio.start - sent.start) < 0.01);
ok('Open in Studio: the cover arrives', inStudio.covers === 1);
await ev(() => window.u2c.actions.setProp('camera.zoom', 1.33));
await ev(() => window.u2c.actions.setProp('win.spectrum.visible', false));
await wait(500);
await page.click('#cutBtn'); await page.waitForURL(/cut\.html/); await readyCut(); await wait(1500);
const back = await ev(() => { const a = window.u2cCut; return { title: a.S.p.title, stage: a.S.p.lk.stage, hook: a.S.p.lk.tags?.social?.hook, cam: JSON.stringify(a.S.p.lk.tracks?.['camera.shot']?.keys.map((k) => [k.b, k.v])), zoom: a.S.p.lk.base?.['camera.zoom'], spec: a.S.p.lk.base?.['win.spectrum.visible'], start: a.startSec(), bars: a.S.p.bars, cover: Object.keys(a.S.p.lk.covers).length }; });
ok('back to Cut: title, stage, hook, camera cues, section and cover kept', back.title === sent.title && back.stage === sent.stage && back.hook === sent.hook && back.cam === sent.cam && Math.abs(back.start - sent.start) < 0.01 && back.bars === sent.bars && back.cover === 1, JSON.stringify(back).slice(0, 200));
ok('back to Cut: what was changed in the studio comes back', back.zoom === 1.33 && back.spec === false);

await page.click('.appbar .home'); await page.waitForURL(/index\.html/); await readyStudio(); await wait(1000);
ok('the U2C Cut wordmark carries the project to the studio', await ev((t) => window.u2c.store.project.title === t && !document.querySelector('#studio').hidden, sent.title));
await page.goto(URL0 + 'cut.html'); await readyCut(); await wait(1000);

// ---- footage keeps its own panel
await ev(() => window.u2cCut.edit((p) => { delete p.lk; }));

// ---- every link, tab and button of both pages
async function sweep(name, selector, skip) {
  const total = await page.locator(selector).count();
  let clicked = 0;
  for (let i = 0; i < total; i++) {
    const el = page.locator(selector).nth(i);
    if (!(await el.isVisible().catch(() => false)) || !(await el.isEnabled().catch(() => false))) continue;
    const label = await el.evaluate((n) => n.id || n.getAttribute('aria-label') || n.textContent.trim().slice(0, 30));
    if (skip.test(label)) continue;
    const before = errors.length;
    try { await el.click({ timeout: 10000 }); clicked++; } catch (e) { errors.push(`${name}: cannot click "${label}": ${e.message.split('\n').filter((l) => /intercepts|not stable|not enabled|not visible/.test(l)).slice(0, 1).join('')}`); }
    await wait(120);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await ev(() => { document.querySelector('.menu')?.remove(); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); });
    if (errors.length > before) errors.push(`${name}: after clicking "${label}"`);
  }
  return clicked;
}
page.on('filechooser', () => {}); page.on('dialog', (d) => d.dismiss().catch(() => {}));
let n = 0;
n += await sweep('cut top bar', '.appbar button', /^(newSeq|export|studioBtn)$/);
n += await sweep('cut tabs', '.tabs button', /$^/);
await page.click('.tabs button[data-tab="props"]'); await page.click('.tabs button[data-tab="project"]');
n += await sweep('cut transport', '.transport button, .tl-head button, .tools button, #tlLabels button', /$^/);
n += await sweep('cut properties', '#props .fold', /$^/);
ok('Cut: every visible button and tab can be clicked', n > 20, n + ' clicked');
const links = async () => { const hrefs = await ev(() => [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))); const bad = []; for (const h of hrefs) { if (h.startsWith('#') || h.startsWith('data:')) continue; const r = await context.request.get(new URL(h, URL0).href, { maxRedirects: 3, timeout: 15000 }).catch(() => null); if (!r || r.status() >= 400) bad.push(`${h} ${r ? r.status() : 'unreachable'}`); } return { n: hrefs.length, bad }; };
const cl = await links(); ok('Cut: every link answers', !cl.bad.filter((x) => !/^https?:/.test(x)).length, `${cl.n} links ${cl.bad.join(', ')}`);


// ---- everything the studio has, inside Cut
await page.goto(URL0 + 'cut.html'); await readyCut();
await ev(() => { const a = window.u2cCut; a.S.sel.clear(); a.changed(); });
n = await sweep('cut view bar', '.viewbar button', /^(fullBtn)$/);
ok('Cut: the view bar buttons can be clicked', n >= 3, n + ' clicked');
await page.reload(); await readyCut();
const past = () => ev(() => window.u2cCut.history().past);
await page.click('#keysBtn'); await wait(900);
ok('Keys view: the studio timeline and inspector open', await ev(() => window.u2cCut.keys.on && window.u2cCut.sx.cuetl.rows().length > 3 && !!document.querySelector('#props #sxInsp')));
await group('Keys view: a property set in the inspector', () => ev(() => window.u2cCut.sx.actions.setProp('camera.zoom', 1.6)));
await ev(() => window.u2cCut.seek(8)); await page.click('#kBarIn'); await wait(300);
ok('Keys view: insert bar is one undo step', (await past()).at(-1) === 'insert bar', (await past()).at(-1));
await ev(() => window.u2cCut.undo()); await wait(200);
await page.screenshot({ path: path.join(SHOTS, 'keys.png') });
await page.click('#clipsBtn'); await wait(300);
ok('Keys view: Clips brings the lanes back', await ev(() => getComputedStyle(document.querySelector('.tl-main')).display !== 'none' && !document.querySelector('#props #sxInsp')));
const tabSections = async (id) => { await page.click(`[data-ptab="${id}"]`); await wait(400); return shown(); };
let tab = await tabSections('look'); ok('studio presets are in Look', tab.includes('Presets') && (await page.locator('#props [data-host="presets"] [data-quick]').count()) >= 5, tab.join(' '));
await unfold('Presets');
const camOf = () => ev(() => { const a = window.u2cCut; a.sx.sync(); return JSON.stringify(a.sx.cues.sheet.tracks.find((t) => t.path === 'camera.shot').keys.map((k) => [k.b, k.v])); });
const camBefore = await camOf(); await page.click('#props [data-quick="calm"]'); await wait(400);
ok('a quick preset rebuilds the camera cues', (await camOf()) !== camBefore && (await ev(() => window.u2cCut.S.p.lk.preset)) === 'calm');
await ev(() => window.u2cCut.undo()); await wait(300); ok('and undoes', (await camOf()) === camBefore);
tab = await tabSections('camera'); ok('shot order is in Camera', (await page.locator('#props [data-host="shots"] .shot-row').count()) > 0);
tab = await tabSections('audio'); ok('voice lab, voice take, lab sounds and pads are in Audio', tab.includes('Voice') && (await page.locator('#props [data-host="lab"] #vlL0').count()) === 1, tab.join(' '));
await unfold('Voice');
await page.locator('#props [data-sec="Voice"] input[type=file]').first().setInputFiles({ name: 'take.wav', mimeType: 'audio/wav', buffer: wav });
await page.waitForFunction(() => window.u2cCut.S.voiceTake); ok('a voice take is loaded', true);
tab = await tabSections('layers'); ok('the video layer is in Layers', (await page.locator('#props [data-host="video"] #vidFile').count()) === 1);
tab = await tabSections('project'); ok('Project tab: metadata, post text, batch, files, history', ['Metadata', 'Post text', 'Batch', 'Files', 'History'].every((x) => tab.includes(x)), tab.join(' '));
for (const x of ['Metadata', 'Post text', 'Batch', 'Files', 'History']) await unfold(x);
await page.locator('#props [data-sec="Post text"] [aria-label="Artist A"]').fill('Alpha'); await page.locator('#props [data-sec="Post text"] [aria-label="Artist A"]').press('Enter'); await wait(300);
ok('post text is built from the beat', /Alpha/.test(await page.locator('#props .post-out').inputValue()));
await page.click('#props [data-sec="Batch"] button:has-text("+ Reels")'); await wait(200);
ok('a batch item is queued with its file name', (await page.locator('#props .batch-row').count()) === 1 && (await ev(() => /reels_916_15s$/.test(window.u2cCut.extras.nameOf({ key: 'reels', aspect: '916', len: 15, look: 'current' })))));
ok('batch variant: 15 s in 9:16 is a whole number of bars', await ev(() => { const a = window.u2cCut, p = a.extras.variant({ key: 'reels', aspect: '916', len: 15, look: 'scope' }); return p.bars === Math.round(15 / a.S.track.barDur) && p.clips.every((c) => String(c.src) === 'look:scope' || !String(c.src).startsWith('look:')); }));
const cueDl = page.waitForEvent('download'); await page.click('#props [data-sec="Files"] button:has-text("Export cue sheet")'); const cueFile = await cueDl;
ok('cue sheet exports', /\.cues\.json$/.test(cueFile.suggestedFilename()), cueFile.suggestedFilename());
const steps = (await past()).length; ok('history lists the edits by name', steps > 0 && (await page.locator('#props .hist button').count()) > 0, (await past()).slice(-3).join(', '));
await page.locator('#props .hist button').nth(1).click(); await wait(300); ok('a history entry goes back there', (await past()).length === steps - 1);
await ev(() => window.u2cCut.redo());
// windows on the picture
await ev(() => { const a = window.u2cCut; a.S.sel.clear(); a.changed(); a.seek(13); }); await wait(400);
const vb = await page.locator('#view').boundingBox(), count = (await past()).length;
await page.mouse.move(vb.x + vb.width * 0.5, vb.y + vb.height * 0.33); await page.mouse.down(); await page.mouse.move(vb.x + vb.width * 0.6, vb.y + vb.height * 0.4, { steps: 6 }); await page.mouse.up(); await wait(500);
ok('a window is moved on the picture as one undo step', (await past()).length === count + 1 && /^move /.test((await past()).at(-1)), (await past()).at(-1));
await ev(() => window.u2cCut.undo()); await page.keyboard.press('Escape');
// view tools
await page.click('#abHold'); await ev(() => window.u2cCut.edit((p) => { p.lk = { ...p.lk, stage: 'rubedo' }; }));
const only = await frame(13); await page.click('#abBtn'); await wait(300);
ok('A / B shows the held version beside the new one', (await frame(13)) !== only); await page.click('#abBtn'); await ev(() => window.u2cCut.undo());
await page.selectOption('#guideSel', 'thirds'); ok('guides draw on the monitor', (await page.locator('.guides i').count()) === 4); await page.selectOption('#guideSel', 'off');
await page.selectOption('#resSel', '0.25'); ok('preview size: quarter', (await ev(() => document.querySelector('#view').width)) === 270); await page.selectOption('#resSel', '0.5');
await page.click('#stripBtn'); await page.waitForFunction(() => document.querySelectorAll('#strip button').length === 10, null, { timeout: 60000 }); ok('filmstrip: ten stills of the section', true); await page.click('#stripBtn');
await ev(() => document.activeElement?.blur()); await page.keyboard.press('/'); await page.waitForSelector('#pal[open]'); await page.keyboard.type('glass tint'); await wait(200);
ok('command palette finds any property', /Glass tint/i.test(await page.locator('#pal li').first().textContent()));
await page.keyboard.press('Enter'); await wait(900); ok('the palette opens it in the inspector', await ev(() => window.u2cCut.keys.on && !!document.querySelector('#sxInsp [data-path="glass.tint"]')));
await page.click('#clipsBtn');
// projects
await ev(() => window.u2cCut.setTitle('Kept beat')); await page.click('#projBtn'); await page.click('#pjSave'); await wait(800);
ok('a project saves under its name', await ev(async () => (await window.u2cCut.projects.list()).some((r) => r.name === 'Kept beat'))); await page.click('#pjClose');
const file = await ev(async () => JSON.stringify(await window.u2cCut.projects.fileDoc()));
ok('project file: studio format plus the timeline', (() => { const d = JSON.parse(file); return d.format === 'u2cproj' && !!d.sheet && !!d.project && d.cut.p.title === 'Kept beat'; })());
await page.click('#newSeq'); await page.click('#pjKeep'); await wait(1500); await readyCut();
ok('New saves first, then starts clean', await ev(() => window.u2cCut.S.p.title !== 'Kept beat' && !window.u2cCut.projects.current));
await page.click('#projBtn'); await page.setInputFiles('#pjImport', { name: 'kept.u2cproj', mimeType: 'application/json', buffer: Buffer.from(file) }); await wait(2500); await readyCut();
ok('the file opens again', await ev(() => window.u2cCut.S.p.title === 'Kept beat'));
await page.screenshot({ path: path.join(SHOTS, 'cut-all.png') });

await page.goto(URL0 + 'index.html'); await readyStudio(); await wait(1000);
n = await sweep('studio home', '#home button, header button', /demoBtn|backBtn|exportTop|Record/);
await page.reload(); await readyStudio(); await wait(1000);
await page.locator('#grid .card:visible').first().click(); await wait(1500);
ok('studio opens a look', await ev(() => !document.querySelector('#studio').hidden));
await page.screenshot({ path: path.join(SHOTS, 'studio.png') });
for (const tab of await page.locator('.tabs [role=tab]:visible, #railTabs button:visible').all()) { await tab.click(); await wait(200); n++; }
n += await sweep('studio header', 'header button', /backBtn/);
n += await sweep('studio toggles', '#studio .seg button:visible', /$^/);
ok('Studio: every visible header button, tab and toggle can be clicked', n > 20, n + ' clicked');
const sl = await links(); ok('Studio: every link answers', !sl.bad.filter((x) => !/^https?:/.test(x)).length, `${sl.n} links ${sl.bad.join(', ')}`);
const theme = await ev(() => getComputedStyle(document.body).backgroundColor);
ok('studio is dark when the OS is light', theme === 'rgb(9, 9, 7)', theme);
const light = await ev(() => { document.documentElement.dataset.theme = 'light'; const c = getComputedStyle(document.body).backgroundColor; delete document.documentElement.dataset.theme; return c; });
ok('data-theme="light" still gives the light chrome', light === 'rgb(236, 235, 231)', light);

ok('no console errors on either page', !errors.length, [...new Set(errors)].slice(0, 8).join(' | '));
ok('no missing files on either page (licensed fonts aside)', !dead.length, [...new Set(dead)].slice(0, 8).join(' | '));
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
await browser.close(); server.close();
process.exit(results.every(Boolean) ? 0 : 1);
