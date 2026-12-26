/** Transcribe an AudioBuffer (or a [from, to] slice of it). Word times come back in the buffer's own seconds. */
let worker = null;
export async function transcribe(buffer, { from = 0, to = buffer.duration, model = 'onnx-community/whisper-base_timestamped', language = null, onStatus = () => {} } = {}) {
  const dur = Math.max(0.5, Math.min(to, buffer.duration) - from), oc = new OfflineAudioContext(1, Math.round(dur * 16000), 16000);
  const src = oc.createBufferSource(); src.buffer = buffer; src.connect(oc.destination); src.start(0, from, dur);
  const audio = (await oc.startRendering()).getChannelData(0).slice();
  worker = worker || new Worker(new URL('./lyrics.worker.js', import.meta.url), { type: 'module' });
  return new Promise((res, rej) => {
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.stage === 'download') onStatus(`Downloading the speech model (once): ${Math.round(d.p * 100)}%`);
      else if (d.stage === 'listening') onStatus('Listening…');
      else if (d.stage === 'done') res(d.words.map((w) => ({ w: w.w, s: w.s + from, e: w.e + from })));
      else rej(new Error(d.message));
    };
    worker.onerror = (e) => { worker = null; rej(new Error(e.message || 'the transcription worker could not start')); };
    worker.postMessage({ audio, model, language }, [audio.buffer]);
  });
}
