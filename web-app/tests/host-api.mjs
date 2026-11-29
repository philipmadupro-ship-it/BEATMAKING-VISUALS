// Host API test (Playwright, headless Chromium): the surface a host (the U2C Beatstore add-on, a plugin shell) relies on.
//   node tests/host-api.mjs            (serves web-app/ itself on a free port unless URL is set)
// Checks: u2cHost appears with the event 'u2c:ready' AFTER the demo beat loaded; loadBeat() replaces the demo with the
// host's beat and resolves true (false for a file that is not audio); setCover() fills slot 0; every export (here the
// cue sheet) arrives on 'u2c:export' and through onExport(), with its kind, and the normal download still happens.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const results = [];
const ok = (name, pass, info = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };

let URL0 = process.env.URL, server = null;
if (!URL0) {
  server = http.createServer((q, s) => {
    const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(s);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); URL0 = `http://127.0.0.1:${server.address().port}/`;
}

// A 4 s, 128 BPM click track as a WAV, built in the page so the test needs no audio file.
const makeWav = () => {
  const sr = 44100, n = sr * 4, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  const beat = Math.round(sr * 60 / 128);
  for (let i = 0; i < n; i++) { const t = (i % beat) / sr; v.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 18) * 28000), true); }
  return new Uint8Array(b);
};

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })).newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => { window.__events = []; window.addEventListener('u2c:ready', (e) => window.__events.push(['ready', e.detail.version, !!window.u2cHost, document.documentElement.dataset.track || ''])); window.addEventListener('u2c:export', (e) => window.__events.push(['export', e.detail.kind, e.detail.name])); });
await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.u2cHost, null, { timeout: 60000 });

const ready = await page.evaluate(() => window.__events.find((e) => e[0] === 'ready'));
ok('u2c:ready fires with the host API installed', !!ready && ready[1] === 1 && ready[2] === true);
ok('and only after the demo beat loaded (a host beat is never replaced by it)', ready?.[3] === '1');
ok('window.u2cHost.version is 1', (await page.evaluate(() => window.u2cHost.version)) === 1);

const wav = Array.from(makeWav());
const loaded = await page.evaluate(async (bytes) => window.u2cHost.loadBeat(new Blob([new Uint8Array(bytes)], { type: 'audio/wav' }), 'Host Beat.wav'), wav);
ok('loadBeat(blob, name) decodes and resolves true', loaded === true);
await page.waitForTimeout(1500);
const name = await page.evaluate(() => window.u2c.store?.session?.file?.name || null);
ok('the host beat replaced the demo (session file is the host beat)', name === 'Host Beat.wav', String(name));
const bad = await page.evaluate(async () => window.u2cHost.loadBeat(new Blob(['not audio at all'], { type: 'text/plain' }), 'nope.txt'));
ok('loadBeat resolves false for a file that is not audio', bad === false);

const png = await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 64, 64); return await new Promise((r) => c.toBlob(async (b) => r(Array.from(new Uint8Array(await b.arrayBuffer()))), 'image/png')); });
const coverOk = await page.evaluate(async (bytes) => window.u2cHost.setCover(new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'host-cover.png'), png);
ok('setCover(blob) resolves true', coverOk === true);
const slot0 = await page.evaluate(() => window.u2c.media.list()[0]);
ok('and cover slot 0 is now the host cover', !!slot0 && slot0.user === true, JSON.stringify(slot0));

await page.evaluate(() => { window.__sub = []; window.__off = window.u2cHost.onExport((d) => window.__sub.push(d.kind + ':' + d.name)); });
const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
await page.evaluate(() => document.querySelector('#cueSave')?.click());
const download = await dl;
await page.waitForTimeout(300);
const evs = await page.evaluate(() => window.__events.filter((e) => e[0] === 'export'));
ok("an export arrives on 'u2c:export' with its kind", evs.length >= 1 && evs[0][1] === 'cues' && /\.json$/.test(evs[0][2]), JSON.stringify(evs[0] || null));
ok('onExport() receives it too', (await page.evaluate(() => window.__sub.length)) >= 1);
ok('the normal download still happens', !!download && /\.json$/.test(download.suggestedFilename()), download ? download.suggestedFilename() : 'no download');
await page.evaluate(() => window.__off());
ok('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close(); server?.close();
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED` : `all ${results.length} passed`);
process.exit(failed ? 1 : 0);
