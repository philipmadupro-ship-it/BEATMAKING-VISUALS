// One small stroke icon set for Cut (transport, track eyes, close, reset). 16 px grid, currentColor.
const P = {
  start: '<path d="M4 3v10"/><path d="M12.5 3.5 6 8l6.5 4.5z" fill="currentColor"/>',
  end: '<path d="M12 3v10"/><path d="M3.5 3.5 10 8l-6.5 4.5z" fill="currentColor"/>',
  back: '<path d="M10.5 4 5 8l5.500 4z" fill="currentColor"/>',
  fwd: '<path d="M5.500 4 11 8l-5.500 4z" fill="currentColor"/>',
  play: '<path d="M5 3.2 12.800 8 5 12.800z" fill="currentColor"/>',
  pause: '<path d="M5 3.500v9M11 3.500v9" stroke-width="2.2"/>',
  eye: '<path d="M1.5 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8z"/><circle cx="8" cy="8" r="2"/>',
  eyeOff: '<path d="M1.5 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8zM2.500 13.500l11-11"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  reset: '<path d="M3.5 6.500A5 5 0 1 1 3 9M3 3v3.500h3.500"/>',
  prev: '<path d="M10 3.500 5.500 8l4.500 4.500"/>',
  next: '<path d="M6 3.500 10.500 8 6 12.500"/>',
};
export const icon = (name) => `<svg class="ic" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;
