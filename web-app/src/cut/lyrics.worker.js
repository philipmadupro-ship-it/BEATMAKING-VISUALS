// Speech-to-text with word timestamps, on this computer. Whisper (ONNX) through transformers.js; the model is
// downloaded once from huggingface.co and cached by the browser. Audio never leaves the machine.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0/dist/transformers.min.js';
const cache = new Map();
self.onmessage = async (e) => {
  const { audio, model, language } = e.data;
  try {
    const { pipeline } = await import(LIB);
    let asr = cache.get(model);
    if (!asr) {
      // progress_total is the whole download; per-file 'progress' would jump back to 0 for every file
      const progress = (p) => { if (p.status === 'progress_total') self.postMessage({ stage: 'download', p: p.progress / 100 }); };
      const device = self.navigator.gpu && (await self.navigator.gpu.requestAdapter().catch(() => null)) ? 'webgpu' : 'wasm';
      asr = await pipeline('automatic-speech-recognition', model, { device, dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8', progress_callback: progress });
      cache.set(model, asr);
    }
    self.postMessage({ stage: 'listening' });
    const out = await asr(audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5, language: language || 'en', task: 'transcribe' }); // this library does not detect the language: it must be told
    const words = (out.chunks || []).map((c) => ({ w: c.text.trim(), s: c.timestamp[0], e: c.timestamp[1] ?? c.timestamp[0] + 0.3 })).filter((w) => w.w && !/^[\[(♪].*/.test(w.w));
    self.postMessage({ stage: 'done', words });
  } catch (err) {
    const msg = String(err && err.message || err);
    self.postMessage({ stage: 'error', message: /fetch|network|load/i.test(msg) ? `could not download the speech model (${msg}). Check your connection, or paste your lyrics instead.` : msg });
  }
};
