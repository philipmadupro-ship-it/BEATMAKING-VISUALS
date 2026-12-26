// MPC: a small 4x4 pad sampler on the side of the studio. Dropped sounds (e.g. slices from Edison / Slicex) land on the next free pad.
// Pads play on click, on keys (1-4 / Q-R / A-F / Z-V, row by row, while the panel is open) and on MIDI notes 36-51 from the plugin's MIDI input.
// Each pad has a name, a colour and a pulse target (off / kick / snare / hat): a hit drives the visuals like a drum hit does. Pads are kept in IndexedDB.
import { addHit, live as liveState } from '../v8/livefx.js';
export const KEYS = ['1', '2', '3', '4', 'q', 'w', 'e', 'r', 'a', 's', 'd', 'f', 'z', 'x', 'c', 'v'];
export const TARGETS = ['off', 'kick', 'snare', 'hat'];
export const padForKey = (k) => KEYS.indexOf(String(k).toLowerCase());
export const padForNote = (n) => (n >= 36 && n < 52 ? n - 36 : ((n % 16) + 16) % 16);
export const nextFree = (pads) => pads.findIndex((p) => !p || !p.blob);
export const padColor = (i) => `hsl(${(i * 47 + 20) % 360} 70% 58%)`;
const hex = (c) => { const g = document.createElement('canvas').getContext('2d'); g.fillStyle = c; return g.fillStyle; };
const DB = 'u2c-mpc';
const open = () => new Promise((res, rej) => { try { const q = indexedDB.open(DB, 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); } catch (e) { rej(e); } });
async function kv(mode, fn) { const db = await open(); try { return await new Promise((res, rej) => { const t = db.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); } finally { db.close(); } }

export function createMpc(app) {
  const pads = Array.from({ length: 16 }, (_, i) => ({ name: '', color: '', target: 'off', blob: null })), bufs = new Map();
  let sel = 0, ctx = null, collapsed = true;   // starts as a small tab so it never covers the timeline
  const audio = () => { if (!ctx) ctx = (app.clock && app.clock.ctx) || new (window.AudioContext || window.webkitAudioContext)(); return ctx; };
  const save = async () => { try { await kv('readwrite', (s) => s.put(pads.map((p) => ({ name: p.name, color: p.color, target: p.target, blob: p.blob })), 'pads')); } catch (_) {} };
  async function buffer(i) { if (bufs.has(i)) return bufs.get(i); const p = pads[i]; if (!p.blob) return null; const ab = await p.blob.arrayBuffer(), b = await audio().decodeAudioData(ab); bufs.set(i, b); return b; }
  async function addSound(blob, name = 'sound', at = nextFree(pads)) {
    if (at < 0) at = sel;   // all pads full: replace the selected one
    pads[at] = { name: String(name).replace(/\.[a-z0-9]+$/i, '').slice(0, 14), color: pads[at].color || padColor(at), target: pads[at].target || 'off', blob }; bufs.delete(at); sel = at; render(); await save(); return at;
  }
  async function play(i, vel = 1) {
    const p = pads[i]; if (!p || !p.blob) return; flash(i);
    if (p.target !== 'off') { liveState().on = !(app.store && app.store.session.exporting); addHit({ [p.target]: Math.max(0.4, Math.min(1, vel)) }, performance.now()); if (app.studio && app.studio.markDirty) app.studio.markDirty(); }
    try { const c = audio(); if (c.state === 'suspended') await c.resume(); const b = await buffer(i); if (!b) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = Math.max(0.1, Math.min(1, vel)); s.connect(g); g.connect(c.destination); s.start(); } catch (_) {}
  }
  const midi = (m) => { if (m && m.on) play(padForNote(m.note), m.vel || 0.8); };
  // ---- UI
  const el = document.createElement('div'); el.id = 'u2cMpc';
  (document.getElementById('layers') || document.body).appendChild(el);   // docked at the foot of the left rail: it never covers the picture or the timeline
  const esc = (x) => String(x).replace(/[<>&"]/g, '');
  function render() {
    const p = pads[sel];
    el.innerHTML = `<button class="mpc-h" data-h aria-expanded="${!collapsed}"><b>Pads</b><span>${collapsed ? 'Drop sounds here' : 'Drop a sound on a pad'}</span><i aria-hidden="true"></i></button>` + (collapsed ? '' :
      `<div class="mpc-g" data-g>${pads.map((q, i) => `<button data-p="${i}" title="Key ${KEYS[i].toUpperCase()}" class="${i === sel ? 'on' : ''}${q.blob ? ' full' : ''}" style="--pc:${q.color || padColor(i)}"><kbd>${KEYS[i].toUpperCase()}</kbd><span>${esc(q.name)}</span></button>`).join('')}</div>
      <div class="mpc-e"><input class="inp" data-n value="${esc(p.name)}" placeholder="Pad name" aria-label="Pad name"><input type="color" data-c value="${hex(p.color || padColor(sel))}" aria-label="Pad colour"><select class="inp" data-x title="Pulse target" aria-label="Pulse target">${TARGETS.map((t) => `<option${t === p.target ? ' selected' : ''}>${t}</option>`).join('')}</select><button class="btn small" data-k title="Clear this pad">Clear</button></div>`);
  }
  function flash(i) { const b = el.querySelector(`[data-p="${i}"]`); if (b) { b.style.filter = 'brightness(2)'; setTimeout(() => { b.style.filter = ''; }, 90); } }
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-h]')) { collapsed = !collapsed; render(); return; }
    const b = e.target.closest('[data-p]'); if (b) { sel = +b.dataset.p; if (e.shiftKey || !pads[sel].blob) render(); else { render(); play(sel); } return; }
    if (e.target.closest('[data-k]')) { pads[sel] = { name: '', color: '', target: 'off', blob: null }; bufs.delete(sel); render(); save(); }
  });
  el.addEventListener('change', (e) => { const p = pads[sel];
    if (e.target.matches('[data-n]')) p.name = e.target.value.slice(0, 14); else if (e.target.matches('[data-c]')) p.color = e.target.value; else if (e.target.matches('[data-x]')) p.target = e.target.value; else return; render(); save(); });
  window.addEventListener('keydown', (e) => {
    if (collapsed || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return; const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    const i = padForKey(e.key); if (i >= 0) { e.preventDefault(); sel = i; play(i); } });
  render();
  (async () => { try { const s = await kv('readonly', (st) => st.get('pads')); if (Array.isArray(s)) s.slice(0, 16).forEach((q, i) => { if (q) pads[i] = { name: q.name || '', color: q.color || '', target: q.target || 'off', blob: q.blob || null }; }); render(); } catch (_) {} })();
  return { addSound, play, midi, pads, el, get selected() { return sel; }, setCollapsed(v) { collapsed = !!v; render(); } };
}
