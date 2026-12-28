// The sounds the web export adds under the beat for the U2C Player: UI clicks, keyboard taps and the lab intro sounds.
// Used by the studio export (ui/exporter.js) and by U2C Cut. Returns a new buffer with PRE silent seconds in front.
import { keyTaps, placeVoice, bloop, room, stove, sample } from './labaudio.js';

export async function mixUiSounds(beat, { PRE, ex, look, film, media = null, ac, tags }) {
  const au = { buffer: beat };
      const times = ex.clicks !== false && film && film.clickTimes ? film.clickTimes() : [];
      const src = au.buffer, sr = src.sampleRate, n = src.length + Math.round(PRE * sr), outB = new AudioBuffer({ numberOfChannels: src.numberOfChannels, length: n, sampleRate: sr }), off0 = Math.round(PRE * sr);
      const click = (lv) => { const m = Math.round(0.012 * sr), o = new Float32Array(m); let prevN = 0, seed = 7; for (let i = 0; i < m; i++) { const tt = i / sr; seed = (seed * 16807) % 2147483647; const nz = (seed / 2147483647 - 0.5) * 2 * Math.exp(-tt / 0.0012), hp = nz - prevN; prevN = nz;
        o[i] = lv * (hp * 0.5 + Math.sin(2 * Math.PI * 3400 * tt) * Math.exp(-tt / 0.0025) * 0.6 + Math.sin(2 * Math.PI * 1200 * tt) * Math.exp(-tt / 0.004) * 0.3); } return o; };
      const press = click(1), rel = click(0.45), g = Math.pow(10, -16 / 20) / 1.4;
      for (let ch = 0; ch < src.numberOfChannels; ch++) { const d = outB.getChannelData(ch); d.set(src.getChannelData(ch), off0);
        for (const tc of times) for (const [dt, snd] of [[0, press], [0.055, rel]]) { const i0 = Math.round((tc + dt) * sr); for (let i = 0; i < snd.length && i0 + i < n; i++) if (i0 + i >= 0) d[i0 + i] += snd[i] * g; } }
      // v22.4 lab audio (parity with the native render): keyboard taps on the film's typing moments + the intro voice take from the Media bin
      if (ex.keys !== false && film && film.typeEvents) keyTaps(outB, film.typeEvents(), { gainDb: ex.keysDb ?? -10 });
      if (PRE > 0 && ex.labSfx !== false) {   // v24: your recorded lab sounds (Media → Lab sounds) when present, at the native render's levels; else the synth twins
        const my = (media && media.sfx) || {}, dec = async (id) => { try { return my[id] ? await ac.decodeAudioData(await my[id].blob.arrayBuffer()) : null; } catch (_) { return null; } };
        const [sStove, sAmb, sClink] = await Promise.all([dec('stove'), dec('labamb'), dec('clink')]);
        if (sAmb) sample(outB, sAmb, 0.6, { gainDb: -21, loop: true, dur: PRE - 0.2 }); else room(outB, PRE + 0.4, { gainDb: -14 });
        if ((tags('').sfx || {}).stove !== false) { if (sStove) sample(outB, sStove, 0.05, { gainDb: -8 }); else stove(outB, 0.05, { gainDb: 0 }); }
        if (sClink) for (const [tc, db] of [[1.1, -28], [2.9, -26], [5.2, -27], [6.9, -29]]) sample(outB, sClink, tc, { gainDb: db }); }   // v22.5 room; v23 the stove lights the lab
      const vt = media && media.voice; if (PRE > 0 && vt && ex.voice !== false) { try { const take = await ac.decodeAudioData(await vt.blob.arrayBuffer()); { const vt2 = tags('').voice || {}, sd = String(vt2.sub ?? '-8'); placeVoice(outB, take, ex.voiceAts || String(vt2.ats || VOICE_ATS).split(',').map(Number), { subDb: /^(off|none|false)$/i.test(sd) ? null : +sd }); } } catch (err) { console.warn('[u2c] voice take could not be decoded', err); } }
  return outB;
}
