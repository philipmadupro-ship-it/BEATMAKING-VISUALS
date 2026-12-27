// Plain names for the film's words, so "player.now.title" reads "Player: now playing title". Pure.
import { G } from '../ui/quick.js';

const KNOWN = Object.fromEntries(G.flatMap((g) => g[2]).filter((c) => c.k === 'tag').map((c) => [c.path, c.label]));
const GROUP = { windows: 'Window name', voice: 'Voice', sfx: 'Sound', ground: 'Backdrop', social: 'Social', player: 'Player', result: 'Result card', intro: 'Intro', hud: 'Screen corners' };
const WORD = {
  title: 'title', producer: 'producer tag', experiment: 'experiment number', date: 'date', elephant: 'elephant', wave: 'waveform', spectro: 'spectrogram', eq: 'EQ', loud: 'loudness', gonio: 'stereo scope', now: 'now playing', stage: 'cover', meta: 'details',
  ats: 'line times', durs: 'line lengths', voice_id: 'voice id', voice_name: 'voice name', sub: 'small line', cta1: 'pop-up 1', cta2: 'pop-up 2', hooks: 'spare hook', hook: 'hook', caption: 'caption', outro: 'ending', nav: 'menu', vol: 'volume', mark: 'mark', tabs: 'tab',
  inserts: 'effect slot', detect: 'detection label', pill: 'badge', labels: 'label', tags: 'tags', status: 'status', subject: 'subject', measure: 'measure', credit: 'credit', cards: 'card', left: 'top left', right: 'top right', bottomLeft: 'bottom left', bottomRight: 'bottom right',
  matrix: 'grid row', vertical: 'side text', words: 'big word', notes: 'note', lines: 'line', number: 'number', style: 'style', info: 'info', body: 'text', logo: 'logo', spectrum: 'spectrum', scope: 'scope', surface: '3D surface',
};
export function plainName(path) {
  if (KNOWN[path]) return KNOWN[path];
  const [head, ...rest] = path.split('.');
  if (!rest.length) { const w = WORD[head] || head; return w[0].toUpperCase() + w.slice(1); }
  const words = rest.map((p) => (/^\d+$/.test(p) ? String(+p + 1) : WORD[p] || p)).join(' ');
  return `${GROUP[head] || head}: ${words}`;
}
