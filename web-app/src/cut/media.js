// Footage import: probe, thumbnail strip, and "liveliest moments" (frame difference) so templates start on action.
import { uid } from './model.js';

export const once = (el, ev, ms = 8000) => new Promise((res, rej) => {
  const t = setTimeout(() => { off(); rej(new Error(ev + ' timed out')); }, ms);
  const ok = () => { off(); res(); }, bad = () => { off(); rej(new Error('this browser cannot decode that file')); };
  const off = () => { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); };
  el.addEventListener(ev, ok); el.addEventListener('error', bad);
});
export function videoEl(url) { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url; return v; }
/** Seek and wait until the frame at t is decoded. */
export async function seek(v, t) {
  const want = Math.max(0, Math.min(t, (v.duration || 0) - 0.01));
  if (Math.abs(v.currentTime - want) < 1e-3 && v.readyState >= 2 && !v.seeking) return;
  const done = once(v, 'seeked', 4000).catch(() => {});
  v.currentTime = want; await done;
}
export const kindOf = (f) => (/^video\//.test(f.type) || /\.(mp4|mov|webm|mkv|m4v)$/i.test(f.name) ? 'video' : /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name) ? 'image' : /^audio\//.test(f.type) || /\.(mp3|wav|flac|m4a|aiff?|ogg)$/i.test(f.name) ? 'audio' : null);

/** Times of the most moving moments, best first, at least 1.5 s apart. scores: [{t, score}] */
export function rankMoments(scores, dur) {
  const out = [];
  for (const s of [...scores].sort((a, b) => b.score - a.score)) { if (out.every((t) => Math.abs(t - s.t) >= 1.5)) out.push(s.t); if (out.length >= 24) break; }
  if (!out.length) out.push(0);
  for (let t = 0; out.length < 8 && t < dur; t += 1.7) if (out.every((q) => Math.abs(q - t) >= 1)) out.push(t);
  return out;
}

export async function importMedia(file, onProgress = () => {}) {
  const kind = kindOf(file);
  if (!kind || kind === 'audio') throw new Error(`${file.name}: not a video or an image`);
  const url = URL.createObjectURL(file), item = { id: uid('m'), name: file.name, kind, blob: file, url, dur: 0, w: 0, h: 0, thumb: '', hot: [] };
  const c = document.createElement('canvas'); c.width = 160; c.height = 90;
  const g = c.getContext('2d');
  const cover = (src, w, h, W, H, gg) => { const s = Math.max(W / w, H / h); gg.drawImage(src, (W - w * s) / 2, (H - h * s) / 2, w * s, h * s); };
  if (kind === 'image') {
    const im = new Image(); im.src = url; await im.decode();
    Object.assign(item, { w: im.naturalWidth, h: im.naturalHeight });
    cover(im, item.w, item.h, 160, 90, g); item.thumb = c.toDataURL('image/jpeg', 0.7);
    return item;
  }
  const v = videoEl(url); await once(v, 'loadeddata', 20000);
  if (!isFinite(v.duration)) { v.currentTime = 1e7; await once(v, 'seeked').catch(() => {}); } // MediaRecorder files report Infinity until the end is visited
  Object.assign(item, { dur: v.duration, w: v.videoWidth, h: v.videoHeight });
  if (!item.w || !isFinite(item.dur)) throw new Error(`${file.name}: this browser cannot decode that video`);
  await seek(v, Math.min(1, item.dur / 4)); cover(v, item.w, item.h, 160, 90, g); item.thumb = c.toDataURL('image/jpeg', 0.7);
  const s = document.createElement('canvas'); s.width = 48; s.height = 27; const sg = s.getContext('2d', { willReadFrequently: true });
  const step = Math.max(0.5, item.dur / 90), scores = []; let prev = null;
  for (let t = 0; t < item.dur - 0.1; t += step) {
    await seek(v, t); sg.drawImage(v, 0, 0, 48, 27);
    const d = sg.getImageData(0, 0, 48, 27).data; let diff = 0;
    if (prev) for (let i = 0; i < d.length; i += 4) diff += Math.abs(d[i] - prev[i]) + Math.abs(d[i + 1] - prev[i + 1]) + Math.abs(d[i + 2] - prev[i + 2]);
    if (prev) scores.push({ t: Math.max(0, t - step / 2), score: diff }); prev = d; onProgress(t / item.dur);
  }
  item.hot = rankMoments(scores, item.dur);
  v.removeAttribute('src'); v.load();
  return item;
}
