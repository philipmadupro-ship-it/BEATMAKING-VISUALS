// "Live" setup card, shown on the first plugin open: how the visuals are presented, how they move, and what the screen does before the DAW plays.
//   presentation: sphere (covers on the orbit sphere) | flow (cover cards) | hero (hero card only, no intro) | daw (the DAW window, full)
//   motion: camera moves on / off, follow the host beats
//   start: 'blank' (black until the DAW plays, then it starts) | 'preview' (loops the intro without the DAW)
// pure: planFor(choice) -> {props: {path: value}, follow, blank, preview}; the card applies it through app.actions.setProp.
export const PRESENTATIONS = [['reader', 'Reader (still page, readings only)'], ['sphere', 'Animated: sphere orbit'], ['flow', 'Animated: flow'], ['hero', 'Animated: hero card only'], ['daw', 'Animated: DAW window full']];
const WIN_READER = { session: true, spectrum: true, loud: true, now: true, stage: false, stereo: false, spectro: false, inserts: false };   // waveform, spectrum, levels, key / BPM / bar
/** Motion off (Reader) and back on (Animated): the cue props that move things. */
export const MOTION = {
  off: { 'intro.on': false, 'camera.dip': 0, 'live.kick.on': false, 'live.snare.on': false, 'live.hat.on': false, 'live.send.on': false, 'logo.glow': 0, 'logo.bloom': 0, 'logo.runner': false, 'hero.ride': false, 'cover.pulse': 0,
    'ground.pattern': 'none', 'ground.data': false, 'ground.scan': false, 'ground.akira': false, 'ground.drift': false, 'ground.pool': false, 'stepgrid.on': false, 'scan.on': false, 'video.on': false },
  on: { 'camera.dip': 1, 'live.kick.on': true, 'live.snare.on': true, 'live.hat.on': true, 'live.send.on': true, 'logo.glow': 1, 'logo.bloom': 1, 'logo.runner': true, 'hero.ride': true, 'cover.pulse': 1, 'ground.pattern': 'auto', 'ground.data': true, 'ground.scan': true, 'scan.on': true },
};
export function planFor(c = {}) {
  const pres = c.presentation || 'reader', reader = pres === 'reader', props = {};
  if (reader) { Object.assign(props, MOTION.off); for (const [w, v] of Object.entries(WIN_READER)) props[`win.${w}.visible`] = v; }
  else {
    Object.assign(props, MOTION.on); for (const w of Object.keys(WIN_READER)) props[`win.${w}.visible`] = true;
    props['intro.style'] = pres === 'flow' ? 'flow' : 'sphere'; props['intro.on'] = pres === 'sphere' || pres === 'flow';
    props['video.on'] = pres === 'daw'; if (pres === 'daw') props['video.target'] = 'full'; if (pres === 'hero') props['video.target'] = 'hero';
    props['camera.dip'] = c.camera === false ? 0 : 1;
  }
  return { props, follow: c.follow !== false, blank: c.start === 'blank', preview: c.start === 'preview', pres, reader };
}
export function showCard(app, onApply, saved = {}) {
  const el = document.createElement('div'); el.id = 'u2cLiveCard';
  const opt = (name, list, cur) => list.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}"${v === cur ? ' checked' : ''}> ${l}</label>`).join('');
  el.innerHTML = `<form class="lc"><h2>Live setup</h2><p>How U2C Studio looks while you work in the DAW. Change it any time in the panel.</p>
    <fieldset><legend>Presentation</legend>${opt('presentation', PRESENTATIONS, saved.presentation || 'reader')}</fieldset>
    <fieldset><legend>Motion</legend><label><input type="checkbox" name="camera"${saved.camera === false ? '' : ' checked'}> Camera moves between windows</label><label><input type="checkbox" name="follow"${saved.follow === false ? '' : ' checked'}> Follow the DAW beats</label></fieldset>
    <fieldset><legend>Start</legend>${opt('start', [['blank', 'Blank: black until the DAW plays, then it starts'], ['preview', 'Preview now: loop the intro without the DAW']], saved.start || 'blank')}</fieldset>
    <div class="lc-f"><button class="btn" type="button" data-skip>Skip</button><button class="btn primary" type="submit">Start</button></div></form>`;
  document.body.appendChild(el);
  const done = (c) => { el.remove(); onApply(c); };
  el.querySelector('[data-skip]').onclick = () => done(null);
  el.querySelector('form').onsubmit = (e) => { e.preventDefault(); const f = e.target;
    done({ presentation: f.presentation.value, camera: f.camera.checked, follow: f.follow.checked, start: f.start.value }); };
  return el;
}
