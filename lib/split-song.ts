import type { CapabilityResult, CapabilityRunner } from './capability-runtime';

type Reply = { progress: number; stage: string } | { vocals: ArrayBuffer; instrumental: ArrayBuffer } | { error: string };
const rate = 44100;

export const splitSong: CapabilityRunner = async ({ song }, { signal, onProgress }) => {
  if (!(song instanceof File)) return { status: 'empty', message: 'Choose an MP3 or WAV.' };
  let decoded: AudioBuffer;
  try {
    const context = new AudioContext({ sampleRate: rate });
    try {
      decoded = await context.decodeAudioData(await song.arrayBuffer());
    } finally {
      await context.close();
    }
  } catch {
    return { status: 'error', message: 'This file could not be read. Choose a playable MP3 or WAV.' };
  }
  signal?.throwIfAborted();
  if (!decoded.length) return { status: 'error', message: 'This file does not contain any audio.' };
  const left = decoded.getChannelData(0).slice();
  const right = decoded.getChannelData(decoded.numberOfChannels > 1 ? 1 : 0).slice();
  onProgress?.(1, 'Loading the separation model');
  return new Promise<CapabilityResult>((resolve) => {
    const worker = new Worker('/runtime/demucs/split.mjs', { type: 'module' });
    function finish(result: CapabilityResult) {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      resolve(result);
    }
    function abort() { finish({ status: 'error', message: 'Separation stopped.' }); }
    function workerFailed() {
      finish({ status: 'error', message: 'Separation could not start on this device. Try again in an up-to-date browser.' });
    }
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = workerFailed;
    worker.onmessageerror = workerFailed;
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ('error' in data) finish({ status: 'error', message: data.error });
      else if ('progress' in data) onProgress?.(data.progress, data.stage);
      else if (data.vocals instanceof ArrayBuffer && data.vocals.byteLength > 44 &&
               data.instrumental instanceof ArrayBuffer && data.instrumental.byteLength > 44) finish({ status: 'success', files: {
        vocals: new Blob([data.vocals], { type: 'audio/wav' }),
        instrumental: new Blob([data.instrumental], { type: 'audio/wav' }),
      } });
    };
    try { worker.postMessage({ left, right, rate }, [left.buffer, right.buffer]); }
    catch { workerFailed(); }
  });
};
