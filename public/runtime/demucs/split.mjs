import { encodeWav } from './wav.mjs';

const asset = (name) => new URL(name, import.meta.url).href;
const progress = (value, stage) => self.postMessage({ progress: value, stage });

async function fetchAsset(name) {
  const response = await fetch(asset(name));
  if (!response.ok) throw new Error(`Could not load ${name}: HTTP ${response.status}`);
  return response;
}

async function initialize() {
  const [{ default: createDemucs }, manifest, wasmBinary] = await Promise.all([
    import(asset('demucs_free.mjs')),
    fetchAsset('model.json').then(response => response.json()),
    fetchAsset('demucs_free.wasm').then(response => response.arrayBuffer()),
  ]);
  const module = await createDemucs({ locateFile: asset, wasmBinary });
  const pointer = module._malloc(manifest.size);
  if (!pointer) throw new Error('Not enough memory for the model');
  try {
    let loaded = 0;
    await Promise.all(manifest.parts.map(async ({ name, offset, size }) => {
      const part = new Uint8Array(await (await fetchAsset(name)).arrayBuffer());
      if (part.length !== size || offset + size > manifest.size) throw new Error('Incomplete model');
      module.HEAPU8.set(part, pointer + offset);
      loaded += size;
      progress(2 + (loaded / manifest.size) * 24, 'Loading the separation model');
    }));
    module._modelInit(pointer, manifest.size);
  } finally {
    module._free(pointer);
  }
  return module;
}

function separate(module, left, right, rate) {
  // The native engine windows with weighted overlap inside modelDemixSegment.
  // Bound each call's memory and crossfade across calls on longer inputs.
  const length = left.length;
  const block = Math.min(length, rate * 24);
  const overlap = Math.min(rate, Math.floor(block / 4));
  const step = block - overlap;
  const outputs = Array.from({ length: 4 }, () => new Float32Array(length));
  const pointers = [];
  try {
    for (let i = 0; i < 10; i++) {
      const pointer = module._malloc(block * Float32Array.BYTES_PER_ELEMENT);
      if (!pointer) throw new Error('Not enough memory for separation');
      pointers.push(pointer);
    }
    for (let offset = 0; offset < length; offset += step) {
      const count = Math.min(block, length - offset);
      const end = offset + count;
      const [inputL, inputR, ...stems] = pointers;
      module.HEAPF32.set(left.subarray(offset, end), inputL / 4);
      module.HEAPF32.set(right.subarray(offset, end), inputR / 4);
      module._modelDemixSegment(inputL, inputR, count, ...stems, 0, 0, 0, 0, 0, 0, false);
      const heap = module.HEAPF32;
      const [drumsL, drumsR, bassL, bassR, otherL, otherR, vocalsL, vocalsR] = stems.map(pointer => pointer / 4);
      for (let i = 0; i < count; i++) {
        const blend = offset && i < overlap ? (i + 1) / (overlap + 1) : 1;
        const at = offset + i;
        outputs[0][at] = outputs[0][at] * (1 - blend) + heap[vocalsL + i] * blend;
        outputs[1][at] = outputs[1][at] * (1 - blend) + heap[vocalsR + i] * blend;
        outputs[2][at] = outputs[2][at] * (1 - blend) + (heap[drumsL + i] + heap[bassL + i] + heap[otherL + i]) * blend;
        outputs[3][at] = outputs[3][at] * (1 - blend) + (heap[drumsR + i] + heap[bassR + i] + heap[otherR + i]) * blend;
      }
      progress(28 + (end / length) * 66, 'Separating vocals and instrumental');
      if (end === length) break;
    }
  } finally {
    for (const pointer of pointers) module._free(pointer);
  }
  return outputs;
}

self.addEventListener('message', async ({ data: { left, right, rate } }) => {
  let stage = 'load';
  try {
    const module = await initialize();
    stage = 'split';
    progress(28, 'Separating vocals and instrumental');
    const [vocalsL, vocalsR, instrumentalL, instrumentalR] = separate(module, left, right, rate);
    progress(96, 'Preparing WAV downloads');
    const vocals = encodeWav(vocalsL, vocalsR, rate);
    const instrumental = encodeWav(instrumentalL, instrumentalR, rate);
    self.postMessage({ vocals, instrumental }, [vocals, instrumental]);
  } catch {
    self.postMessage({ error: stage === 'load'
      ? 'The separation model could not load. Check your connection and try again.'
      : 'This device could not finish the split. Try a shorter audio file.' });
  }
}, { once: true });
