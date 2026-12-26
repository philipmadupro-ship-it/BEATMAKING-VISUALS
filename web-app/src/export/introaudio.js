// The video's audio = `beat` (the clip) delayed by the orbit intro, plus the intro's sounds: UI clicks, keyboard taps, the lab room, the stove,
// and the voice take. One mix for the MP4 export and the Studio preview. `render()` draws frame 0 first so the film knows its click times.
import { VOICE_ATS } from '../v8/tags.js';
import { keyTaps, placeVoice, room, stove, sample } from './labaudio.js';
export async function introAudio(app, project, beat, { entry, pre: PRE, render }) {
  const ex = project.export; let audioOut = beat;
    if (PRE > 0 || (ex.clicks !== false && project.look === 'player')) {
      render(); const film = app.clip.film(entry, project.aspect), times = ex.clicks !== false && film && film.clickTimes ? film.clickTimes() : [];
      const src = beat, sr = src.sampleRate, n = src.length + Math.round(PRE * sr), outB = new AudioBuffer({ numberOfChannels: src.numberOfChannels, length: n, sampleRate: sr }), off0 = Math.round(PRE * sr);
      const click = (lv) => { const m = Math.round(0.012 * sr), o = new Float32Array(m); let prevN = 0, seed = 7; for (let i = 0; i < m; i++) { const tt = i / sr; seed = (seed * 16807) % 2147483647; const nz = (seed / 2147483647 - 0.5) * 2 * Math.exp(-tt / 0.0012), hp = nz - prevN; prevN = nz;
        o[i] = lv * (hp * 0.5 + Math.sin(2 * Math.PI * 3400 * tt) * Math.exp(-tt / 0.0025) * 0.6 + Math.sin(2 * Math.PI * 1200 * tt) * Math.exp(-tt / 0.004) * 0.3); } return o; };
      const press = click(1), rel = click(0.45), g = Math.pow(10, -16 / 20) / 1.4;
      for (let ch = 0; ch < src.numberOfChannels; ch++) { const d = outB.getChannelData(ch); d.set(src.getChannelData(ch), off0);
        for (const tc of times) for (const [dt, snd] of [[0, press], [0.055, rel]]) { const i0 = Math.round((tc + dt) * sr); for (let i = 0; i < snd.length && i0 + i < n; i++) if (i0 + i >= 0) d[i0 + i] += snd[i] * g; } }
      audioOut = outB;
      // v22.4 lab audio (parity with the native render): keyboard taps on the film's typing moments + the intro voice take from the Media bin
      if (ex.keys !== false && film && film.typeEvents) keyTaps(outB, film.typeEvents(), { gainDb: ex.keysDb ?? -10 });
      if (PRE > 0 && ex.labSfx !== false) {   // v24: your recorded lab sounds (Media → Lab sounds) when present, at the native render's levels; else the synth twins
        const my = (app.media && app.media.sfx) || {}, dec = async (id) => { try { return my[id] ? await app.clock.ctx.decodeAudioData(await my[id].blob.arrayBuffer()) : null; } catch (_) { return null; } };
        const [sStove, sAmb, sClink] = await Promise.all([dec('stove'), dec('labamb'), dec('clink')]);
        if (sAmb) sample(outB, sAmb, 0.6, { gainDb: -21, loop: true, dur: PRE - 0.2 }); else room(outB, PRE + 0.4, { gainDb: -14 });
        if ((app.cues.tags('').sfx || {}).stove !== false) { if (sStove) sample(outB, sStove, 0.05, { gainDb: -8 }); else stove(outB, 0.05, { gainDb: 0 }); }
        if (sClink) for (const [tc, db] of [[1.1, -28], [2.9, -26], [5.2, -27], [6.9, -29]]) sample(outB, sClink, tc, { gainDb: db }); }   // v22.5 room; v23 the stove lights the lab
      const vt = app.media && app.media.voice; if (PRE > 0 && vt && ex.voice !== false) { try { const take = await app.clock.ctx.decodeAudioData(await vt.blob.arrayBuffer()); { const vt2 = app.cues.tags('').voice || {}, sd = String(vt2.sub ?? '-8'); placeVoice(outB, take, ex.voiceAts || String(vt2.ats || VOICE_ATS).split(',').map(Number), { subDb: /^(off|none|false)$/i.test(sd) ? null : +sd }); } } catch (err) { console.warn('[u2c] voice take could not be decoded', err); } }
    }
  return audioOut;
}
