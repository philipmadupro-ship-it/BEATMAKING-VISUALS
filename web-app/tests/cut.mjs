// U2C Cut end to end (Playwright, headless Chromium). Every edit is done with the real mouse and keyboard.
//   node tests/cut.mjs                 serves web-app/ itself on a free port; needs ffmpeg + ffprobe
// Env: SHOTS (default ./shots/cut), WORK (generated footage and exports, default a temp folder), URL,
//      CDN_DIR (a node_modules folder: serve cdn.jsdelivr.net/npm from it when there is no network),
//      NOEXPORT=1 (skip the renders).
// Footage and beat are generated here; nothing is committed. Transcription is tested with a stubbed worker: the real
// Whisper model (huggingface.co) is NOT exercised.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(process.env.SHOTS || 'shots/cut');
const WORK = path.resolve(process.env.WORK || fs.mkdtempSync(path.join(os.tmpdir(), 'u2ccut-')));
const CDN = process.env.CDN_DIR || '';
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync(WORK, { recursive: true });
const results = [], errors = [];
const ok = (name, pass, info = '') => { results.push(!!pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? '  ' + info : ''}`); };
const note = (t) => console.log('      ' + t);

// ---------------------------------------------------------------- media
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a]);
const inWork = (f) => path.join(WORK, f);
// each file has its own background colour (so a frame says which file it came from) and a moving patch (so frozen shows)
const COLORS = { 'red.webm': [200, 30, 30], 'green.webm': [30, 160, 40], 'blue.webm': [30, 50, 200], 'photo.jpg': [200, 190, 40] };
const hex = (c) => '0x' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
for (const [f, c] of Object.entries(COLORS)) {
  if (fs.existsSync(inWork(f))) continue;
  if (f.endsWith('.jpg')) ff('-f', 'lavfi', '-i', `color=c=${hex(c)}:s=720x1280`, '-frames:v', '1', inWork(f));
  else ff('-f', 'lavfi', '-i', `color=c=${hex(c)}:s=720x1280:r=30:d=12`, '-f', 'lavfi', '-i', 'testsrc2=s=240x240:r=30:d=12', '-f', 'lavfi', '-i', 'sine=f=330:d=12',
    '-filter_complex', "[0][1]overlay=x='240+200*sin(t*2)':y='520+300*sin(t*1.3)'[v]", '-map', '[v]', '-map', '2:a', '-c:v', 'libvpx-vp9', '-b:v', '600k', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-shortest', inWork(f));
}
/** A 142 BPM beat: kick on every beat, snare on 2 and 4, hats; 4 quiet bars, 12 full ones, 4 quiet, 12 full. */
function makeBeat(file, bpm = 142, bars = 32) {
  const sr = 44100, spb = 60 / bpm, n = Math.round(bars * 4 * spb * sr), pcm = new Float32Array(n);
  let seed = 7; const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let b = 0; b < bars * 4; b++) {
    const bar = Math.floor(b / 4), full = (bar >= 4 && bar < 16) || bar >= 20, at = Math.round(b * spb * sr);
    for (let i = 0; i < sr * 0.25 && at + i < n; i++) pcm[at + i] += Math.sin(2 * Math.PI * (48 + 90 * Math.exp(-i / 900)) * i / sr) * Math.exp(-i / (sr * 0.09)) * (full ? 0.8 : 0.35);
    if (full && b % 4 % 2 === 1) for (let i = 0; i < sr * 0.15 && at + i < n; i++) pcm[at + i] += noise() * Math.exp(-i / (sr * 0.04)) * 0.4;
    for (const off of [0.5]) { const h = Math.round((b + off) * spb * sr); for (let i = 0; i < sr * 0.04 && h + i < n; i++) pcm[h + i] += noise() * Math.exp(-i / (sr * 0.008)) * (full ? 0.2 : 0.08); }
    if (full) for (let i = 0; i < spb * sr && at + i < n; i++) pcm[at + i] += Math.sin(2 * Math.PI * [55, 55, 65.4, 49][bar % 4] * i / sr) * 0.22 * Math.min(1, i / 300);
  }
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.tanh(pcm[i] * 2.5) * 26000) /* limited like a master */, 44 + i * 2);
  fs.writeFileSync(file, buf);
}
const BEAT = inWork('night drive 142bpm Am.wav'); makeBeat(BEAT);
const VOCAL = inWork('vocal take.wav'); fs.copyFileSync(BEAT, VOCAL);

// ---------------------------------------------------------------- server + browser
let URL0 = process.env.URL, server = null;
if (!URL0) {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
  server = http.createServer((q, s) => { const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(s); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); URL0 = `http://127.0.0.1:${server.address().port}/`;
}
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', acceptDownloads: true });
if (CDN) await ctx.route(/^https:\/\/cdn\.jsdelivr\.net\/npm\//, (r) => {
  const m = r.request().url().match(/npm\/((?:@[^/]+\/)?[^@/]+)@[^/]+\/(.*)$/), f = m && path.join(CDN, m[1], m[2]);
  if (!f || !fs.existsSync(f)) return r.fulfill({ status: 404 });
  r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' } });
});
// the speech model is not reachable from a test machine: answer for the worker
await ctx.route('**/src/cut/lyrics.worker.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `self.onmessage = (e) => { const { audio, language, model } = e.data;
  self.postMessage({ stage: 'download', p: 0.5 }); self.postMessage({ stage: 'listening' });
  const words = 'we run the night, we never sleep'.split(' ').map((w, i) => ({ w, s: 0.5 + i * 0.4, e: 0.85 + i * 0.4 }));
  self.postMessage({ stage: 'done', words, got: [audio.length, language, model] }); };` }));
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400 && !/akira|synkopy|panchang|favicon/i.test(r.url())) errors.push(r.status() + ' ' + r.url()); });
page.on('dialog', (d) => d.accept());

const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const shot = (f) => page.screenshot({ path: path.join(SHOTS, f) });
const P = () => ev(() => JSON.parse(JSON.stringify(window.u2cCut.S.p)));
const clips = async (lane) => (await P()).clips.filter((c) => !lane || c.lane === lane).sort((a, b) => a.at - b.at);
const sel = () => ev(() => [...window.u2cCut.S.sel]);
const ready = () => page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 120000 });
/** Screen point of beat `b` on a lane (scrolls it into view). */
const at = async (lane, b) => {
  await ev(([l, b]) => { const s = document.querySelector('#tlScroll'), z = window.u2cCut.S.zoom, x = b * z; if (x < s.scrollLeft + 10 || x > s.scrollLeft + s.clientWidth - 10) s.scrollLeft = x - s.clientWidth / 2; document.querySelector(`#lanes .lane[data-lane="${l}"]`).scrollIntoView({ block: 'nearest' }); }, [lane, b]);
  return ev(([l, b]) => { const r = document.querySelector(`#lanes .lane[data-lane="${l}"]`).getBoundingClientRect(); return { x: r.left + b * window.u2cCut.S.zoom, y: r.top + r.height / 2 }; }, [lane, b]);
};
const click = async (lane, b, opts) => { const p = await at(lane, b); await page.mouse.click(p.x, p.y, opts); };
const drag = async (from, to, mods = []) => {
  for (const k of mods) await page.keyboard.down(k);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 }); await page.mouse.move(to.x, to.y, { steps: 4 }); await page.mouse.up();
  for (const k of mods) await page.keyboard.up(k);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Do the edit, check it, then undo and redo it. */
async function edit(name, act, check) {
  const before = await P(); await act(); const after = await P();
  const pass = await check(before, after);
  await page.keyboard.press('Control+z'); const undone = await P();
  await page.keyboard.press('Control+Shift+z'); const redone = await P();
  ok(name + ' + undo/redo', pass && same(undone, before) && same(redone, after), pass ? (same(undone, before) ? (same(redone, after) ? '' : 'redo differs') : 'undo differs') : 'edit wrong');
}
/** Put a known edit on the timeline (not through the UI: a fixed starting point for the pointer tests). */
const fixture = () => ev(() => {
  const app = window.u2cCut, id = (n) => app.S.media.find((m) => m.name === n).id;
  const c = (o) => ({ ...app.M.clipDefaults(), ...o });
  app.edit((p) => { p.clips = [c({ src: id('red.webm'), at: 0, len: 8, in: 2 }), c({ src: id('green.webm'), at: 8, len: 8, in: 2 }), c({ src: id('blue.webm'), at: 16, len: 8, in: 2 }), c({ src: id('photo.jpg'), at: 24, len: 8 })]; p.texts = []; p.snap = 1; });
  app.S.sel.clear(); app.changed(); app.timeline.fit();
});

// ---------------------------------------------------------------- boot + import
await page.goto(URL0 + 'cut.html'); await ready();
ok('boot with the demo beat and a U2C look', (await clips()).some((c) => String(c.src).startsWith('look:')));
await page.setInputFiles('#pick', [BEAT]);
await page.waitForFunction(() => window.u2cCut.S.beat && /night drive/.test(window.u2cCut.S.beat.name), null, { timeout: 120000 });
const bpm = await ev(() => window.u2cCut.S.track.bpm);
ok('import a beat by file picker', Math.abs(bpm - 142) < 0.6, bpm.toFixed(2) + ' BPM');
await page.setInputFiles('#pick', ['red.webm', 'green.webm'].map(inWork));
await page.waitForFunction(() => window.u2cCut.S.media.length === 2, null, { timeout: 120000 });
// by drop, onto the window
const bytes = ['blue.webm', 'photo.jpg'].map((f) => [f, fs.readFileSync(inWork(f)).toString('base64'), f.endsWith('jpg') ? 'image/jpeg' : 'video/webm']);
const dt = await page.evaluateHandle((list) => { const d = new DataTransfer(); for (const [n, b64, type] of list) d.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], n, { type })); return d; }, bytes);
await page.dispatchEvent('body', 'dragenter', { dataTransfer: dt }); const dz = await page.isVisible('#dropzone');
await page.dispatchEvent('body', 'drop', { dataTransfer: dt });
await page.waitForFunction(() => window.u2cCut.S.media.length === 4, null, { timeout: 120000 });
ok('import video + photo by drop', dz && !(await page.isVisible('#dropzone')));
ok('footage is cut straight away', (await clips()).filter((c) => !String(c.src).startsWith('look:')).length >= 3);
await wait(600); await shot('01-imported.png');

// ---------------------------------------------------------------- select, move, trim, razor, split, slip
await fixture();
await click('V1', 10);
ok('click selects a clip', (await sel()).length === 1 && (await clips('V1'))[1].id === (await sel())[0]);
const u0 = await ev(() => window.u2cCut.S.p); await click('V1', 2); await click('V1', 10);
ok('a click alone changes nothing', same(u0, await ev(() => window.u2cCut.S.p)));
await edit('move a clip (snaps to the beat)', async () => drag(await at('V1', 27), await at('V1', 27 - 3.8)), (b, a) => a.clips.some((c) => Math.abs(c.at - 20) < 1e-6 && c.len === 8));
await fixture();
await edit('trim the right edge', async () => { const p = await at('V1', 8); await drag({ x: p.x - 3, y: p.y }, await at('V1', 6)); }, () => clips('V1').then((c) => c[0].len === 6 && c[0].at === 0 && c[0].in === 2));
await fixture();
await edit('trim the left edge (in point follows)', async () => { const p = await at('V1', 8); await drag({ x: p.x + 3, y: p.y }, await at('V1', 10)); }, async () => { const c = (await clips('V1'))[1]; return c.at === 10 && c.len === 6 && Math.abs(c.in - (2 + 2 * 60 / bpm)) < 1e-6; });
await fixture();
await click('V1', 24 + 4); // the photo
await edit('a photo can be stretched to the left', async () => { const p = await at('V1', 24); await drag({ x: p.x + 3, y: p.y }, await at('V1', 20)); }, async () => { const c = (await clips('V1')).at(-1); return c.at === 20 && c.len === 12; });
await fixture();
await ev(() => window.u2cCut.edit((p) => { p.clips = [p.clips[0]]; p.clips[0].in = 8; p.clips[0].len = 6; }));
await edit('video cannot be stretched past its last frame', async () => { const p = await at('V1', 6); await drag({ x: p.x - 3, y: p.y }, await at('V1', 31)); }, async () => { const c = (await clips('V1'))[0]; return 8 + c.len * 60 / bpm <= 12.01 && c.len >= 6; });
await fixture();
await page.keyboard.press('c');
await edit('razor', () => click('V1', 4), () => clips('V1').then((c) => c.length === 5 && c[0].len === 4 && c[1].at === 4));
await page.keyboard.press('v');
await fixture();
await ev(() => window.u2cCut.seek(12));
await edit('Ctrl+K splits under the playhead', () => page.keyboard.press('Control+k'), () => clips('V1').then((c) => c.length === 5 && c[2].at === 12));
await fixture();
await click('V1', 2); await ev(() => window.u2cCut.seek(12));
await edit('Ctrl+K still splits when the selection is elsewhere', () => page.keyboard.press('Control+k'), () => clips('V1').then((c) => c.length === 5));
await fixture();
await page.keyboard.press('y');
await edit('slip tool', async () => drag(await at('V1', 12), await at('V1', 10)), (b, a) => { const x = a.clips.find((c) => c.at === 8), y = b.clips.find((c) => c.at === 8); return x.len === 8 && x.in > y.in + 0.5; });
await page.keyboard.press('v');

// ---------------------------------------------------------------- delete, duplicate, copy, alt-drag, bin drag, tracks
await fixture(); await click('V1', 10);
await edit('Delete leaves the gap', () => page.keyboard.press('Delete'), () => clips('V1').then((c) => c.length === 3 && c[1].at === 16));
await fixture(); await click('V1', 10);
await edit('Shift+Delete ripples', () => page.keyboard.press('Shift+Delete'), () => clips('V1').then((c) => c.length === 3 && c[1].at === 8 && c[2].at === 16));
await fixture(); await click('V1', 2);
await edit('duplicate (Ctrl+D)', () => page.keyboard.press('Control+d'), () => clips('V1').then((c) => c.filter((q) => q.src === c[0].src).length === 2 && c[1].at === 8));
await fixture(); await click('V1', 2); await page.keyboard.press('Control+c'); await ev(() => window.u2cCut.seek(20));
await edit('copy / paste at the playhead', () => page.keyboard.press('Control+v'), () => clips('V1').then((c) => c.some((q) => q.at === 20 && q.src === c[0].src)));
await fixture();
await edit('alt-drag copies', async () => drag(await at('V1', 2), await at('V2', 2), ['Alt']), (b, a) => a.clips.length === 5 && a.clips.filter((c) => c.lane === 'V2' && c.at === 0).length === 1 && a.clips.some((c) => c.lane === 'V1' && c.at === 0));
await fixture(); const n0 = (await clips()).length; const pa = await at('V1', 2); await page.keyboard.down('Alt'); await page.mouse.click(pa.x, pa.y); await page.keyboard.up('Alt');
ok('alt-click without dragging keeps the timeline as it was', (await clips()).length === n0);
await edit('move to another video track', async () => drag(await at('V1', 10), await at('V2', 10)), () => clips('V2').then((c) => c.length === 1 && c[0].at === 8));
ok('a free track stays above the top clip', await ev(() => !!document.querySelector('#lanes .lane[data-lane=V3]')));
await fixture(); await ev(() => window.u2cCut.edit((p) => { p.clips[1].lane = 'V2'; }));
await click('V2', 10); await page.keyboard.down('Shift'); await click('V1', 18); await page.keyboard.up('Shift');
await edit('two clips change track together', async () => drag(await at('V1', 18), await at('V2', 18)), (b, a) => a.clips.filter((c) => c.lane === 'V3').length === 1 && a.clips.filter((c) => c.lane === 'V2').length === 1);
await fixture();
const red = await ev(() => window.u2cCut.S.media.find((m) => m.name === 'red.webm').id);
await ev(() => document.querySelector('#lanes .lane[data-lane=V2]').scrollIntoView({ block: 'nearest' }));
await edit('drag from the project to the timeline', () => page.dragAndDrop('#bin .asset[title^="red.webm"]', '#lanes .lane[data-lane=V2]', { targetPosition: { x: 5, y: 10 } }), () => clips('V2').then((c) => c.length === 1 && c[0].src === red && c[0].at === 0));
await fixture(); await ev(() => window.u2cCut.seek(4));
await edit('double-click in the project adds at the playhead', () => page.dblclick(`#bin .asset[title^="blue.webm"]`), () => clips('V1').then((c) => c.some((q) => q.at === 4)));
await fixture(); await click('V1', 2); await page.keyboard.press('Delete'); await click('V1', 10);
await edit('Alt+arrow nudges', () => page.keyboard.press('Alt+ArrowLeft'), () => clips('V1').then((c) => c[0].at === 7));

// ---------------------------------------------------------------- snapping, zoom, scroll
await fixture();
await page.keyboard.press('s');
await edit('snap off moves freely', async () => drag(await at('V1', 27), await at('V1', 25.5)), (b, a) => a.clips.some((c) => c.at > 22 && c.at < 23 && Math.abs(c.at - Math.round(c.at)) > 0.05));
await page.keyboard.press('s');
await ev(() => window.u2cCut.seek(16));
for (let i = 0; i < 5; i++) await page.keyboard.press('Equal');
const align = () => ev(() => { const s = document.querySelector('#tlScroll'), z = window.u2cCut.S.zoom, head = document.querySelector('#playhead').getBoundingClientRect().left, lane = document.querySelector('#lanes .lane').getBoundingClientRect().left, r = document.querySelector('#ruler').getBoundingClientRect(); return { z, scroll: s.scrollLeft, off: head - (lane + window.u2cCut.S.playhead * z), ruler: r.left - s.getBoundingClientRect().left, wide: s.scrollWidth > s.clientWidth }; });
let a = await align();
ok('zoom in: playhead on its beat, ruler pinned', a.wide && a.scroll > 0 && Math.abs(a.off) < 1.5 && Math.abs(a.ruler) < 1, JSON.stringify(a));
await ev(() => { document.querySelector('#tlScroll').scrollLeft = 0; }); await wait(100);
const rb = await page.locator('#ruler').boundingBox();
await ev(() => { document.querySelector('#tlScroll').scrollLeft = 300; }); await wait(100);
const z = await ev(() => window.u2cCut.S.zoom);
await page.mouse.click(rb.x + 4 * z - 300 + Math.ceil(300 / (4 * z)) * 4 * z - 4 * z, rb.y + 24);
const ph = await ev(() => window.u2cCut.S.playhead);
ok('ruler click lands on the bar after scrolling', Math.abs(ph - Math.ceil(300 / (4 * z)) * 4) < 1e-6, 'beat ' + ph);
await page.mouse.move(rb.x + 200, rb.y + 80); await page.mouse.wheel(0, 200); await wait(150);
ok('mouse wheel scrolls the timeline', await ev(() => document.querySelector('#tlScroll').scrollLeft > 300 || document.querySelector('.tl-main').scrollTop > 0));
await shot('02-zoomed.png');
await page.keyboard.press('Backslash'); a = await align();
ok('fit shows the whole section', !a.wide && a.scroll === 0, JSON.stringify(a));
await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight');
ok('arrow steps one frame', Math.abs(await ev(() => window.u2cCut.S.playhead) - (bpm / 60) / 30) < 1e-6);
await page.keyboard.press('ArrowDown'); ok('down arrow jumps to the next cut', Math.abs(await ev(() => window.u2cCut.S.playhead) - 8) < 1e-6);
await page.keyboard.press('?'); ok('shortcuts help opens', await page.isVisible('#dlg .keys')); await shot('03-help.png'); await page.keyboard.press('Escape');
await page.keyboard.press('Space'); await wait(1500);
const playing = await ev(() => ({ on: window.u2cCut.clock.playing, head: window.u2cCut.S.playhead }));
await page.keyboard.press('Space');
ok('space plays and pauses', playing.on && playing.head > 9 && !(await ev(() => window.u2cCut.clock.playing)), JSON.stringify(playing));

// ---------------------------------------------------------------- menus, mute, in / out
await fixture();
await click('V1', 10, { button: 'right' });
ok('right-click menu on a clip', (await page.locator('.menu button').count()) >= 8); await shot('04-context-menu.png');
await edit('menu: ripple delete', () => page.click('.menu button:has-text("Ripple delete")'), () => clips('V1').then((c) => c.length === 3 && c[1].at === 8));
await edit('mute the beat track', () => page.click('[data-mute=beat]'), (b, x) => x.mute.beat === true);
await page.keyboard.press('Control+z');
await click('V1', 2);
await page.click('#right button.hot[aria-label=Sound]'); await page.keyboard.type('80'); await page.keyboard.press('Enter');
ok('footage sound shows its own track with a mute button', await ev(() => !!document.querySelector('#lanes .lane[data-lane=A3] .item') && !!document.querySelector('[data-mute=footage]')));
await fixture(); await ev(() => window.u2cCut.seek(8));
const s0 = (await P()).startBar;
await edit('I starts the section at the playhead, cuts stay put in the song', () => page.keyboard.press('i'), (b, x) => x.startBar === s0 + 2 && x.bars === b.bars - 2 && x.clips[0].at === 0 && x.clips[1].at === 8);
await page.keyboard.press('Control+z');
await ev(() => window.u2cCut.seek(16));
await edit('O ends the section at the playhead', () => page.keyboard.press('o'), (b, x) => x.bars === 4 && x.clips.length === 2);
await page.keyboard.press('Control+z');
const bc = await page.locator('#beatcard canvas').boundingBox();
await drag({ x: bc.x + bc.width * 0.25, y: bc.y + 10 }, { x: bc.x + bc.width * 0.5, y: bc.y + 10 });
ok('drag on the beat waveform picks the section', (await P()).bars >= 8 && (await P()).bars <= 10, 'bars ' + (await P()).bars);
await page.keyboard.press('Control+z');

// ---------------------------------------------------------------- program monitor + properties
await fixture(); await page.keyboard.press('Home');
const vb = await page.locator('#view').boundingBox();
await edit('drag the picture in the monitor', () => drag({ x: vb.x + vb.width / 2, y: vb.y + vb.height / 2 }, { x: vb.x + vb.width * 0.75, y: vb.y + vb.height / 2 }), (b, x) => Math.abs(x.clips[0].x - 0.25) < 0.03);
await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2); await page.mouse.wheel(0, -100); await page.mouse.wheel(0, -100); await wait(500);
ok('scroll over the picture zooms the clip', (await clips('V1'))[0].scale > 1.05);
const h0 = await page.locator('#props button.hot[aria-label=Scale]').boundingBox();
await edit('hot text: drag to change', () => drag({ x: h0.x + 5, y: h0.y + 5 }, { x: h0.x + 65, y: h0.y + 5 }), (b, x) => x.clips[0].scale > b.clips[0].scale + 0.1);
await edit('hot text: click and type', async () => { await page.click('#props button.hot[aria-label="Position X"]'); await page.keyboard.type('-30'); await page.keyboard.press('Enter'); }, (b, x) => x.clips[0].x === -0.3);
await page.click('#props button.hot[aria-label=Scale]'); await page.keyboard.type('175'); await click('V1', 10);
ok('typed value is kept when you click the timeline, panel follows the new clip', (await clips('V1'))[0].scale === 1.75 && (await page.textContent('#props h3 small')).startsWith('green'));
await edit('Black & white', () => page.click('#props .seg[aria-label="Black & white"] button:has-text("On")'), (b, x) => x.clips[1].mono === true);

// ---------------------------------------------------------------- titles
await fixture(); await page.keyboard.press('Escape'); await page.keyboard.press('Home');
await page.click('#props button:has-text("Add title")');
await page.fill('#props textarea', 'first title'); await page.click('#lanes .lane[data-lane=A1]');
await page.keyboard.press('Escape'); await page.keyboard.press('Home'); await page.click('#props button:has-text("Add title")');
ok('overlapping titles get their own rows', (await ev(() => document.querySelectorAll('#lanes .item.text').length)) === 2 && (await ev(() => !!document.querySelector('#lanes .lane[data-lane=T2]'))));
await page.keyboard.press('Escape'); await click('T1', 2); await page.dblclick('#lanes .item.text >> nth=0');
ok('double-click a title to type', await ev(() => document.activeElement === document.querySelector('#props textarea')));
await page.keyboard.type('typed title'); await click('V1', 10);
ok('title text saved', (await P()).texts.some((t) => t.text === 'typed title'));
await page.keyboard.press('Control+z'); ok('title text undo', !(await P()).texts.some((t) => t.text === 'typed title'));
await page.keyboard.press('Control+Shift+z');

// ---------------------------------------------------------------- captions
await page.keyboard.press('Escape'); await page.keyboard.press('Home');
await page.click('[data-tab=captions]');
await page.fill('#captions textarea[aria-label=Lyrics]', 'first line of the verse\nsecond line comes in\nthird one');
await ev(() => window.u2cCut.edit((p) => { p.capStyle.words = 2; }));
await page.click('#captions button:has-text("Place on bars")');
ok('Place on bars groups by words a line', (await P()).captions.every((l) => l.words.length <= 2) && (await P()).captions.length === 6, (await P()).captions.map((l) => l.words.length).join(''));
await ev(() => window.u2cCut.edit((p) => { p.capStyle.words = 8; }));
await page.click('#captions button:has-text("Place on bars")');
let caps = (await P()).captions;
await ev(() => window.u2cCut.edit((p) => { p.capStyle.words = 4; })); const spb = 60 / bpm, start = await ev(() => window.u2cCut.startSec());
ok('paste lyrics on bars', caps.length === 3 && Math.abs(caps[0].s - start) < 1e-6 && Math.abs(caps[1].s - caps[0].s - 4 * spb) < 1e-6);
await page.fill('#captions .capline input >> nth=1', 'second line was fixed by me'); await page.press('#captions .capline input >> nth=1', 'Enter');
ok('edit a line', (await P()).captions[1].words.map((w) => w.w).join(' ') === 'second line was fixed by me');
for (const style of ['Karaoke', 'One word', 'Subtitle', 'Highlight']) await page.click(`#captions .seg[aria-label=Style] button:has-text("${style}")`);
ok('caption styles', (await P()).capStyle.preset === 'highlight');
await ev(() => window.u2cCut.seek(1)); await wait(400); await shot('05-captions.png');
const dl = async (fn) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 600000 }), fn()]); const f = inWork(d.suggestedFilename()); await d.saveAs(f); return f; };
const srt = await dl(() => page.click('#captions button:has-text("Export .srt")'));
ok('export .srt', /00:00:00,000 --> /.test(fs.readFileSync(srt, 'utf8')) && /fixed by me/.test(fs.readFileSync(srt, 'utf8')));
await page.click('#captions button:has-text("Clear all")');
await page.setInputFiles('#captions input[type=file][accept=".srt,.lrc,.vtt"]', srt); await wait(300);
caps = (await P()).captions;
ok('the exported .srt imports back onto the section', caps.length === 3 && Math.abs(caps[0].s - start) < 0.01, caps.length + ' lines');
fs.writeFileSync(inWork('a.lrc'), `[ar:u2c]\n[00:${(start + 1).toFixed(2).padStart(5, '0')}]lrc line one\n[00:${(start + 3).toFixed(2).padStart(5, '0')}]lrc line two\n`);
await page.setInputFiles('#captions input[type=file][accept=".srt,.lrc,.vtt"]', inWork('a.lrc')); await wait(300);
ok('import .lrc', (await P()).captions.length === 2 && (await P()).captions[0].words[0].w === 'lrc');
const ddt = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(['1\n00:00:01,000 --> 00:00:02,000 line:90%\ndropped caption\n'], 'x.vtt', { type: 'text/vtt' })); return d; });
await page.dispatchEvent('body', 'drop', { dataTransfer: ddt }); await wait(300);
ok('drop a .vtt file with cue settings', (await P()).captions.length === 1 && (await P()).captions[0].words.length === 2);
await page.click('#captions button:has-text("Add line at playhead")');
await page.keyboard.type('typed line'); await page.keyboard.press('Enter');
ok('add a line by hand', (await P()).captions.some((l) => l.words.map((w) => w.w).join(' ') === 'typed line'));
// tap to time
await page.fill('#captions textarea[aria-label=Lyrics]', 'tap one\ntap two');
await page.click('#captions button:has-text("Tap to time")'); await wait(1200);
await page.keyboard.press('Enter'); await wait(900); await page.keyboard.press('Enter'); await wait(300);
caps = (await P()).captions;
ok('tap to time', caps.length === 2 && caps[1].s - caps[0].s > 0.5 && caps[1].s - caps[0].s < 1.6 && !(await ev(() => window.u2cCut.clock.playing)), caps.map((l) => (l.s - start).toFixed(2)).join(', '));
await page.click('#captions button:has-text("Tap to time")'); await wait(300); await page.keyboard.press('Escape');
ok('Escape cancels tapping', (await P()).captions.length === 2 && !(await ev(() => window.u2cCut.clock.playing)));
// transcription (stubbed model)
await page.click('#captions button.btn:has-text("Transcribe")');
await page.waitForFunction(() => window.u2cCut.S.p.captions.some((l) => l.words.some((w) => w.w === 'sleep')), null, { timeout: 30000 });
caps = (await P()).captions;
ok('transcribe the beat (STUBBED model): words land in song time, grouped in lines', Math.abs(caps[0].s - (start + 0.5)) < 0.01 && caps.length >= 2);
await page.selectOption('#captions select[aria-label="Listen to"]', 'vocal');
await page.setInputFiles('#captions input[type=file][accept="audio/*"]', VOCAL);
await page.waitForFunction(() => !!window.u2cCut.S.vocal, null, { timeout: 30000 });
ok('add a vocal file: its own track', await ev(() => !!document.querySelector('#lanes .lane[data-lane=A2]')));
await page.click('[data-tab=props]');

// ---------------------------------------------------------------- reload, BPM, replace the beat, remove media
await ev(() => window.u2cCut.setSection(6, 8)); await fixture();
const keep = await P(); await wait(900);
await page.reload(); await ready(); await wait(800);
const back = await P();
ok('reload restores the project, media, beat and vocal', same(back, keep) && (await ev(() => window.u2cCut.S.media.length === 4 && !!window.u2cCut.S.vocal && /night drive/.test(window.u2cCut.S.beat.name))));
await page.click('#beatcard button:has-text("÷2")'); await wait(900);
const half = await ev(() => ({ bpm: window.u2cCut.S.track.bpm, t: window.u2cCut.startSec() }));
await page.reload(); await ready();
ok('a corrected BPM survives reload', Math.abs(await ev(() => window.u2cCut.S.track.bpm) - half.bpm) < 0.01 && half.bpm < 80, half.bpm.toFixed(1));
await page.click('#beatcard button:has-text("×2")');
ok('doubling it again keeps the section where it was', Math.abs(await ev(() => window.u2cCut.S.track.bpm) - bpm) < 0.01 && Math.abs(await ev(() => window.u2cCut.startSec()) - keep.startBar * 240 / bpm) < 0.2);
makeBeat(inWork('other beat 120bpm.wav'), 120, 24);
await fixture();
await page.setInputFiles('#beatcard input[type=file]', inWork('other beat 120bpm.wav'));
await page.waitForFunction(() => Math.abs(window.u2cCut.S.track.bpm - 120) < 0.6, null, { timeout: 120000 }); await wait(300);
let now = await P();
ok('replacing the beat keeps the cuts on the grid, inside the section', now.clips.length >= 3 && now.clips.every((c) => Number.isInteger(c.at) && c.at + c.len <= now.bars * 4), `bars ${now.bars}`);
await page.keyboard.press('Control+z');
await page.setInputFiles('#beatcard input[type=file]', BEAT);
await page.waitForFunction((b) => Math.abs(window.u2cCut.S.track.bpm - b) < 0.6, bpm, { timeout: 120000 }); await wait(300);
await fixture();
await page.click('#bin .asset[title^="blue.webm"]', { button: 'right' }); await page.click('.menu button:has-text("Remove from project")');
const gone = (await ev(() => window.u2cCut.S.media.length)) === 3 && (await clips()).length === 3;
await page.keyboard.press('Control+z');
ok('removing footage can be undone', gone && (await ev(() => window.u2cCut.S.media.length)) === 4 && (await clips()).length === 4);

// ---------------------------------------------------------------- templates
await page.click('[data-tab=templates]'); await wait(4000); await shot('06-templates.png');
const names = await ev(() => window.u2cCut.TEMPLATES.map((t) => ({ id: t.id, look: !!t.look })));
let bad = [];
for (const t of names) {
  await page.click(`.tpl[data-id="${t.id}"]`); await wait(250);
  const r = await ev(() => { const app = window.u2cCut, p = app.S.p, T = app.total(); return { n: p.clips.length, inside: p.clips.every((c) => c.at >= -1e-6 && c.at + c.len <= T + 1e-6 && Math.abs(c.at * 4 - Math.round(c.at * 4)) < 1e-6), rows: document.querySelectorAll('#lanes .item.text').length === p.texts.length }; });
  if (!r.n || !r.inside || !r.rows) bad.push(t.id + JSON.stringify(r));
}
ok(`all ${names.length} templates apply, every cut on the grid`, !bad.length, bad.join(' '));
await page.click('[data-tab=project]');

// ---------------------------------------------------------------- bar 1, section placement, the user's words, key
await page.click('[data-tab=project]'); await page.keyboard.press('Escape');
await ev(() => window.u2cCut.setSection(6, 8)); await fixture();
const g0 = await ev(() => ({ t0: window.u2cCut.S.track.t0, start: window.u2cCut.startSec(), spb: window.u2cCut.spb() }));
const near = (x, y, m) => { const d = (((x - y) % m) + m) % m; return Math.min(d, m - d) < 1e-6; };
await edit('Bar 1: one beat later', () => page.click('#beatcard button:has-text("beat ▸")'), async () => { const n = await ev(() => ({ t0: window.u2cCut.S.track.t0, start: window.u2cCut.startSec(), p: window.u2cCut.S.p.t0 })); return near(n.t0, g0.t0 + g0.spb, 4 * g0.spb) && n.p != null && Math.abs(n.start - g0.start - g0.spb) < 1e-6; });
await page.click('#beatcard button:has-text("+10 ms")');
const g1 = await ev(() => ({ t0: window.u2cCut.S.track.t0, start: window.u2cCut.startSec() }));
ok('Bar 1: +10 ms moves the grid and the section with it', Math.abs(g1.start - g0.start - g0.spb - 0.01) < 1e-6);
await wait(900); await page.reload(); await ready();
ok('Bar 1 survives reload', Math.abs(await ev(() => window.u2cCut.S.track.t0) - g1.t0) < 1e-6 && Math.abs(await ev(() => window.u2cCut.startSec()) - g1.start) < 1e-6);
await ev(() => window.u2cCut.timeline.fit());
const rr = await page.locator('#ruler').boundingBox(), zz = await ev(() => window.u2cCut.S.zoom);
await page.mouse.click(rr.x + 6 * zz, rr.y + 26, { button: 'right' });
const here = await ev(() => window.u2cCut.startSec() + 6 * window.u2cCut.spb());
await page.click('.menu button:has-text("Set bar 1 here")');
ok('right-click the ruler: Set bar 1 here', near(await ev(() => window.u2cCut.S.track.t0), here, 4 * g0.spb));
await ev(() => window.u2cCut.edit((p) => { p.t0 = null; }));

const placed = () => ev(async () => { const app = window.u2cCut, p = app.S.p, T = app.S.track, lead = app.TEMPLATES.find((t) => t.id === p.template).lead ?? 1; const { defaultSection, dropBeat } = await import('./src/cut/templates.js'); return { start: p.startBar, want: defaultSection(T, p.bars * T.barDur, lead).startBar, drop: dropBeat(T, p.startBar, p.bars), lead }; });
await page.click('[data-tab=templates]');
await ev(() => window.u2cCut.edit((p) => { p.hand = false; p.bars = 8; p.startBar = 0; }));
const bad2 = [];
for (const t of await ev(() => window.u2cCut.TEMPLATES.map((t) => t.id))) { await page.click(`.tpl[data-id="${t}"]`); const r = await placed(); if (r.start !== r.want || r.drop !== r.lead * 4) bad2.push(`${t}:${r.start}/${r.want} lead ${r.lead} drop beat ${r.drop}`); }
ok('every template puts the section `lead` bars before the drop', !bad2.length, bad2.join(' '));
await ev(() => window.u2cCut.setSection(9, 8)); await page.click('.tpl[data-id=cookup]');
ok('a section placed by hand stays put', (await placed()).start === 9);
await ev(() => window.u2cCut.edit((p) => { p.hand = false; p.copy = {}; }));

// words
await page.click('.tpl[data-id=cookup]');
const hookOf = async () => (await P()).texts.filter((t) => t.ck === 'hook').map((t) => t.text);
ok('templates give their titles roles', (await hookOf()).length > 0);
await page.click('[data-tab=project]'); await page.keyboard.press('Escape');
await page.fill('#props input[aria-label=Hook]', 'my own hook'); await page.press('#props input[aria-label=Hook]', 'Enter');
await page.click('#props button:has-text("Add title")'); await page.fill('#props textarea', 'kept title'); await click('V1', 10);
await page.click('[data-tab=templates]'); await page.click('.tpl[data-id=flip]');
let tx = (await P()).texts;
ok('switching template keeps the hook words and the added title', tx.some((t) => t.ck === 'hook' && t.text === 'my own hook') && tx.some((t) => t.text === 'kept title' && t.own), tx.map((t) => `${t.ck || ''}:${t.text}`).join(' | '));
ok('thumbnails and Export several use the same words', await ev(() => window.u2cCut.templated('versus').texts.some((t) => t.text === 'my own hook')));
await page.click('[data-tab=project]');

// structural labels are safe from the supporting line, every title stays in the frame
await ev(() => window.u2cCut.edit((p) => { p.copy = {}; }));
await page.click('[data-tab=templates]'); await page.click('.tpl[data-id=flip]'); await page.click('[data-tab=project]'); await page.keyboard.press('Escape');
await page.fill('#props input[aria-label="Supporting line"]', 'chopped on the 404 at three in the morning with the window open'); await page.press('#props input[aria-label="Supporting line"]', 'Enter');
const labels = await ev(() => {
  const app = window.u2cCut, out = { changed: [], outside: [] };
  for (const t of app.TEMPLATES) {
    app.applyTemplate(t.id);
    const v = document.querySelector('#view');
    for (const q of app.S.p.texts) {
      if (q.kind || q.own) continue;
      if (q.role !== 'sub' && q.text !== q.orig) out.changed.push(`${t.id}:${q.orig}->${q.text}`);
      app.seek(q.at + Math.min(0.5, q.len / 2));
      const hit = app.S.hits.find((h) => h.id === q.id), [x, y, w, hh] = hit?.box || [-1, 0, 0, 0];
      if (!(x >= 0 && y >= 0 && x + w <= v.width + 0.5 && y + hh <= v.height + 0.5)) out.outside.push(`${t.id}:${q.text}`);
    }
  }
  return out;
});
ok('a typed supporting line never replaces a label, in any template', !labels.changed.length, labels.changed.join(' | '));
ok('every title box is inside the frame, in every template', !labels.outside.length, labels.outside.join(' | '));
await ev(() => window.u2cCut.applyTemplate('stems'));
ok('the Text panel names every title of the template', await ev(() => ['Layer 1', 'Layer 4', 'Full-beat line'].every((n) => document.querySelector(`#props input[aria-label="${n}"]`))));
ok('one drop count, in words', /· \d+ drops? ·/.test(await page.textContent('#beatcard .meta')), await page.textContent('#beatcard .meta'));
await ev(() => window.u2cCut.edit((p) => { p.copy = {}; }));

// lyrics that do not fit: half bars, then a warning and a longer section
await ev(() => window.u2cCut.setSection(0, 4)); await ev(() => window.u2cCut.applyTemplate('cookup')); await ev(() => window.u2cCut.seek(9));
await page.click('[data-tab=captions]');
const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');
const starts = () => ev(() => window.u2cCut.S.p.captions.map((l) => Math.round((l.s - window.u2cCut.startSec()) / window.u2cCut.spb() * 100) / 100));
await page.fill('#captions textarea[aria-label=Lyrics]', lines(3)); await page.click('#captions button:has-text("Place on bars")');
ok('Place on bars starts at the first bar, wherever the playhead is', same(await starts(), [0, 4, 8]), String(await starts()));
await page.click('#captions button:has-text("From playhead")');
ok('From playhead starts on the playhead\'s bar, half bars when tight', same(await starts(), [8, 10, 12]), String(await starts()));
await page.fill('#captions textarea[aria-label=Lyrics]', lines(11)); await page.click('#captions button:has-text("Place on bars")');
ok('too many lines: says how many run past', /3 of 11 lines run past/.test(await page.textContent('#captions .warn')));
await page.click('#captions button:has-text("Lengthen to 8 bars")'); await wait(300);
const long = await ev(() => { const a = window.u2cCut, end = Math.max(...a.S.p.clips.map((c) => c.at + c.len)); return { bars: a.S.p.bars, end, past: a.S.p.captions.filter((l) => l.s >= a.startSec() + a.dur()).length }; });
ok('lengthening fits them all, picture to the end', long.bars === 8 && long.end === 32 && long.past === 0 && !(await page.isVisible('#captions .warn')), JSON.stringify(long));

// photos push in, and can be held still
await fixture(); await ev(() => window.u2cCut.seek(25));
await click('V1', 28); await page.click('[data-tab=props]');
ok('a photo has a push switch, on by default', (await page.getAttribute('#props .seg[aria-label="Photo push"] button:has-text("On")', 'aria-pressed')) === 'true');
await page.click('#props .seg[aria-label="Photo push"] button:has-text("Off")');
ok('photo push off', (await clips('V1')).at(-1).push === false);

// key
ok('key read from the file name', await ev(() => window.u2cCut.S.p.key === 'A min'), await ev(() => window.u2cCut.S.p.key));
await ev(() => window.u2cCut.applyTemplate('typebeat'));
await page.fill('#beatcard input[aria-label=Key]', 'F# maj'); await page.press('#beatcard input[aria-label=Key]', 'Enter');
ok('an edited key shows in the beat card and the titles', /F# maj/.test(await page.textContent('#beatcard .meta')) && (await P()).texts.some((t) => t.text.includes('F# maj')) && (await P()).key === 'F# maj');

// ---------------------------------------------------------------- timeline, monitor, properties
await fixture(); await page.keyboard.press('Escape');
const laneH = (l) => ev((l) => document.querySelector(`#lanes .lane[data-lane=${l}]`).offsetHeight, l);
const fill = await ev(() => { const m = document.querySelector('.tl-main'); return [document.querySelector('#tlLabels').scrollHeight, m.clientHeight]; });
ok('lanes use the timeline height, V1 and audio first', (await laneH('V1')) > 44 && (await laneH('A1')) > 44 && fill[0] > fill[1] * 0.85 && fill[0] <= fill[1] + 1, `V1 ${await laneH('V1')} A1 ${await laneH('A1')} ${fill}`);
const h1 = await laneH('V1'), rs = await page.locator('.lab[data-lane=V1] .rs').boundingBox();
await drag({ x: rs.x + 30, y: rs.y + 2 }, { x: rs.x + 30, y: rs.y + 32 });
ok('drag a lane edge', Math.abs((await laneH('V1')) - h1 - 30) <= 3, `${h1} -> ${await laneH('V1')}`);
await page.dblclick('.lab[data-lane=V1] .rs');
ok('double-click the edge resets the lane', Math.abs((await laneH('V1')) - h1) <= 1, `${await laneH('V1')}`);
ok('tools are icons, mute is a plain M', (await page.locator('.tools button svg').count()) === 4 && await ev(() => getComputedStyle(document.querySelector('[data-mute=beat]')).textDecorationLine === 'none'));
await click('V1', 2); await ev(() => window.u2cCut.seek(20));
await page.selectOption('#props select[aria-label=Layout]', 'card');
ok('more than four choices is a drop-down; a change brings the playhead into the clip', (await clips('V1'))[0].region === 'card' && await ev(() => window.u2cCut.S.playhead < 8));
await page.click('#props button[aria-label="Reset Motion"]');
ok('per-section reset', (await clips('V1'))[0].region === 'full');
await page.click('#props .fold:has-text("Motion")');
ok('sections fold', !(await page.isVisible('#props select[aria-label=Layout]')));
await page.click('#props .fold:has-text("Motion")');
await page.mouse.move(5, 5); await ev(() => window.u2cCut.draw()); await wait(300);
const vr = await page.locator('#view').boundingBox();
await edit('corner handle scales the clip', () => drag({ x: vr.x + 4, y: vr.y + 4 }, { x: vr.x - vr.width * 0.1, y: vr.y - vr.height * 0.1 }), (b, x) => x.clips[0].scale > 1.1);
await fixture(); await page.keyboard.press('Escape'); await page.keyboard.press('Home');
await ev(() => window.u2cCut.addTitle(0)); await wait(300);
const titleAt = () => ev(() => { const app = window.u2cCut, v = document.querySelector('#view'), r = v.getBoundingClientRect(), q = app.S.hits.find((h) => h.kind === 'text'), k = r.width / v.width; return { x: r.left + q.box[0] * k, y: r.top + q.box[1] * k, w: q.box[2] * k, h: q.box[3] * k }; });
let tb = await titleAt();
await page.mouse.dblclick(tb.x + tb.w / 2, tb.y + tb.h / 2);
ok('double-click a title in the picture edits it there', await page.isVisible('#frame textarea.inline'));
await page.keyboard.type('typed on screen'); await shot('08-inline.png');
ok('the picture does not draw the title being typed', await ev(() => !window.u2cCut.S.hits.some((h) => h.id === window.u2cCut.editing))); await page.keyboard.press('Enter');
ok('typed on the picture: saved', (await P()).texts.at(-1).text === 'typed on screen' && !(await page.isVisible('#frame textarea.inline')));
tb = await titleAt(); await shot('09-handles.png');
await edit('corner handle resizes a title', () => drag({ x: tb.x + tb.w - 1, y: tb.y + tb.h - 1 }, { x: tb.x + tb.w + 40, y: tb.y + tb.h + 20 }), (b, x) => x.texts.at(-1).size > b.texts.at(-1).size);
const s1 = (await P()).texts.at(-1).size;
await page.mouse.move(vr.x + vr.width / 2, vr.y + vr.height / 2); await page.mouse.wheel(0, -100); await wait(500);
ok('wheel resizes a title', (await P()).texts.at(-1).size > s1);
ok('new title styles, alignment and caption accent are offered', (await page.locator('#props select[aria-label=Style] option[value=editorial]').count()) === 1 && (await page.locator('#props .seg[aria-label=Align]').count()) === 1 && (await page.locator('#captions select[aria-label=Accent]').count()) === 1);

// ---------------------------------------------------------------- layout at 1280x720
await page.click('[data-tab=templates]'); await page.click('.tpl[data-id=typebeat]'); await page.click('[data-tab=project]');
await page.setViewportSize({ width: 1280, height: 720 }); await wait(600);
await ev(() => { window.u2cCut.S.sel.add(window.u2cCut.S.p.clips[0].id); window.u2cCut.changed(); window.u2cCut.seek(10); });
await wait(600); await shot('07-1280x720.png');
const lay = await ev(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, stage: r('#stage').height, view: r('#view').height, play: r('#play').bottom, top: r('#monitor').bottom, a1: r('#lanes .lane[data-lane=A1]').top, vh: innerHeight, help: r('#helpBtn').right }; });
ok('1280x720: no page scroll, picture and transport visible, timeline reachable', lay.sw <= 1280 && lay.sh <= 720 && lay.view > 220 && lay.play < lay.top && lay.a1 < lay.vh && lay.help <= 1280, JSON.stringify(lay));
await page.setViewportSize({ width: 1440, height: 900 }); await wait(500);

// ---------------------------------------------------------------- export
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f]));
const loudness = (f) => +/I:\s+(-?[\d.]+) LUFS/g[Symbol.matchAll](spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr).toArray().at(-1)[1];
/** Frames as 90x160 RGB. */
const frames = (f) => { const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'scale=90:160', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 30 }), N = 90 * 160 * 3; return Array.from({ length: raw.length / N }, (_, i) => raw.subarray(i * N, (i + 1) * N)); };
/** Colour of the left edge, where the moving patch never goes and no text sits. */
const edge = (fr) => { const s = [0, 0, 0]; let n = 0; for (let y = 4; y < 156; y += 2) for (let x = 1; x < 6; x++) { const i = (y * 90 + x) * 3; s[0] += fr[i]; s[1] += fr[i + 1]; s[2] += fr[i + 2]; n++; } return s.map((v) => v / n); };
const nearest = (c) => Object.entries(COLORS).map(([n, k]) => [n, Math.hypot(c[0] - k[0], c[1] - k[1], c[2] - k[2])]).sort((a, b) => a[1] - b[1])[0];
const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 3) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]); return s / a.length; };
const mono = (f, ss, t) => { const raw = execFileSync('ffmpeg', ['-v', 'error', ...(ss != null ? ['-ss', String(ss), '-t', String(t)] : []), '-i', f, '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4); };
/** Lag (s) of `out` against `ref`, from their amplitude envelopes (1 ms steps). */
function lag(out, ref) {
  const envl = (x) => Array.from({ length: Math.floor(x.length / 8) }, (_, i) => { let m = 0; for (let k = 0; k < 8; k++) m += Math.abs(x[i * 8 + k]); return m; });
  const a = envl(out), b = envl(ref), on = (e) => e.map((v, i) => Math.max(0, v - (e[i - 5] ?? v)));
  const A = on(a), B = on(b); let best = 0, bs = -1;
  for (let l = -150; l <= 150; l++) { let s = 0; for (let i = 150; i < Math.min(A.length, B.length) - 150; i++) s += A[i] * B[i - l]; if (s > bs) { bs = s; best = l; } }
  return best / 1000;
}
if (!process.env.NOEXPORT) {
  await page.click('[data-tab=props]'); await page.keyboard.press('Escape');
  await ev(() => window.u2cCut.setSection(3, 4));
  await ev(() => window.u2cCut.applyTemplate('cookup'));
  await fixture();
  // four cuts, one per bar, one of them off the bar line, in 4 bars
  await ev(() => window.u2cCut.edit((p) => { const [r, g, b, y] = p.clips; Object.assign(r, { at: 0, len: 4 }); Object.assign(g, { at: 4, len: 3 }); Object.assign(b, { at: 7, len: 5 }); Object.assign(y, { at: 12, len: 4 }); p.captions = []; p.texts = []; p.mute = {}; for (const c of p.clips) c.volume = 0; }));
  const want = await ev(() => ({ dur: window.u2cCut.dur(), spb: window.u2cCut.spb(), start: window.u2cCut.startSec(), clips: window.u2cCut.S.p.clips.map((c) => ({ at: c.at, len: c.len, name: window.u2cCut.mediaById(c.src).name })) }));
  let t0 = Date.now();
  const out = await dl(() => page.click('#export'));
  note(`exported ${path.basename(out)} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const info = probe(out), v = info.streams.find((s) => s.codec_type === 'video'), au = info.streams.find((s) => s.codec_type === 'audio');
  ok('export: 1080x1920 with audio', v.width === 1080 && v.height === 1920 && !!au, `${v.codec_name} ${v.width}x${v.height} ${au?.codec_name}`);
  ok('export: duration is the section', Math.abs(+info.format.duration - want.dur) < 0.1, `${(+info.format.duration).toFixed(3)} s, section ${want.dur.toFixed(3)} s`);
  const L = loudness(out); ok('export: about -14 LUFS', Math.abs(L + 14) < 1.2, L + ' LUFS');
  const fr = frames(out);
  ok('export: 30 fps frame count', Math.abs(fr.length - Math.round(want.dur * 30)) <= 1, `${fr.length} frames`);
  const seen = fr.map((f) => nearest(edge(f)));
  let off = [], black = 0;
  for (const c of want.clips.slice(1)) { const expect = c.at * want.spb * 30, got = seen.findIndex((s, i) => i > expect - 8 && s[0] === c.name); off.push(got - expect); }
  for (const f of fr) if (edge(f).reduce((x, y) => x + y) < 40) black++;
  ok('export: every cut lands on its beat within 1 frame', off.every((d) => Math.abs(d) <= 1), 'frames off: ' + off.map((d) => d.toFixed(2)).join(' '));
  ok('export: no black frames, right footage in every frame', !black && seen.every((s) => s[1] < 60), `black ${black}, worst colour distance ${Math.max(...seen.map((s) => s[1])).toFixed(0)}`);
  const still = []; for (let i = 1; i < want.clips[3].at * want.spb * 30 - 1; i++) if (diff(fr[i], fr[i - 1]) < 0.05) still.push(i);
  ok('export: video footage is not frozen', still.length < 8, `${still.length} repeated frames`);
  const l = lag(mono(out), mono(BEAT, want.start, want.dur));
  ok('export: audio starts on the same beat as the picture', Math.abs(l) <= 1 / 30, `audio offset ${(l * 1000).toFixed(0)} ms`);
  for (const i of [0, Math.round(4 * want.spb * 30), Math.round(12 * want.spb * 30) + 2]) ff('-i', out, '-vf', `select=eq(n\\,${i}),scale=270:480`, '-frames:v', '1', path.join(SHOTS, `export-frame-${i}.png`));

  // several templates + the four looks, through the dialog
  await ev(() => window.u2cCut.setSection(3, 2));
  await page.click('[data-tab=templates]'); await page.click('#exportAll');
  const want2 = ['splitcam', 'typebeat', 'photodump', 'look-player', 'look-exe', 'look-lab', 'look-scope'];
  for (const c of await page.locator('#dlg input').all()) { if (want2.includes(await c.getAttribute('value'))) await c.check(); else await c.uncheck(); }
  const got = []; page.on('download', async (d) => { const f = inWork(d.suggestedFilename()); got.push(d.saveAs(f).then(() => f)); });
  t0 = Date.now(); await page.click('#go');
  await page.waitForFunction(() => !document.querySelector('#dlg').open || /Close/.test(document.querySelector('#exCancel')?.textContent), null, { timeout: 1500000 });
  await wait(1500);
  const files = await Promise.all(got);
  note(`exported ${files.length} videos in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  ok('export several templates', files.length === want2.length, files.map((f) => path.basename(f)).join(' ') || await ev(() => window.u2cCut.lastError));
  const dur2 = await ev(() => window.u2cCut.dur());
  for (const f of files) {
    const i = probe(f), vs = i.streams.find((s) => s.codec_type === 'video'), x = frames(f), mid = x[x.length >> 1];
    const lum = mid.reduce((s, q) => s + q, 0) / mid.length, moved = Math.max(...[0.3, 0.6, 0.9].map((k) => diff(x[0], x[Math.floor(k * (x.length - 1))])));
    const name = path.basename(f).replace(/\.\w+$/, '');
    ok(`export ${name}: size, length, audio, picture`, vs.width === 1080 && vs.height === 1920 && Math.abs(+i.format.duration - dur2) < 0.1 && i.streams.some((s) => s.codec_type === 'audio') && lum > 4 && moved > 0.3, `mean ${lum.toFixed(0)}, change ${moved.toFixed(1)}, ${loudness(f)} LUFS`);
    ff('-i', f, '-vf', `select=eq(n\\,${x.length >> 1}),scale=270:480`, '-frames:v', '1', path.join(SHOTS, `export-${name}.png`));
  }
}

// ---------------------------------------------------------------- the studio still boots
errors.length && note('console: ' + errors.slice(0, 6).join(' | '));
ok('no console errors in Cut', !errors.length, errors.length || '');
const studio = await ctx.newPage(); const serr = []; studio.on('pageerror', (e) => serr.push(e.message));
await studio.goto(URL0); await studio.waitForFunction(() => document.documentElement.dataset.track === '1', null, { timeout: 180000 });
ok('U2C Studio boots and links to Cut', !serr.length && (await studio.locator('a[href="cut.html"]').count()) > 0, serr.join(' | '));

await browser.close(); server?.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed · shots in ${SHOTS} · files in ${WORK}`);
process.exit(results.every(Boolean) ? 0 : 1);
