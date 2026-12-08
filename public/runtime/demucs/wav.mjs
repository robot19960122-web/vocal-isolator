// Encode aligned stereo PCM in a worker, without copying a second set of samples.
export function encodeWav(left, right, sampleRate) {
  if (left.length !== right.length) throw new Error('The output channels do not match.');
  const buffer = new ArrayBuffer(44 + left.length * 4);
  const header = new DataView(buffer);
  const tag = (offset, text) => {
    for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i));
  };
  tag(0, 'RIFF');
  header.setUint32(4, buffer.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 2, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 4, true);
  header.setUint16(32, 4, true);
  header.setUint16(34, 16, true);
  tag(36, 'data');
  header.setUint32(40, buffer.byteLength - 44, true);
  const pcm = sample => {
    if (!Number.isFinite(sample)) throw new Error('Separation returned an invalid audio sample.');
    return Math.round(Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767));
  };
  for (let i = 0; i < left.length; i++) {
    header.setInt16(44 + i * 4, pcm(left[i]), true);
    header.setInt16(46 + i * 4, pcm(right[i]), true);
  }
  return buffer;
}
