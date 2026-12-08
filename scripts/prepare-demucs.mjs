import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const out = 'dist/runtime/demucs';
const cache = '.cache/demucs-assets';
const upstream = 'https://github.com/sevagh/free-music-demixer.git';
const git = promisify(execFile);
const runtime = '47f5bc8d3702f48ff7425c68c16f656af7fd5a90';
const weights = '5a8fc8ed3864617fbf16ca5abaf9e8c0a1d1763b';
const partSize = 20 * 1024 * 1024;

const assets = [
  ['demucs_free.js', runtime, 'web/demucs_free.js', '758a4aba932b06eb5c3a81697abe3605b511ae51298d878b697849fc6ad7cd04'],
  ['demucs_free.wasm', runtime, 'web/demucs_free.wasm', '7a273398b3c3804d9ffaa10ec8c3baefe724afeb1d21aba44f2b887c3d7829e6'],
  ['LICENSE', runtime, 'LICENSE', '834c2210810b08a8c105eae93611a4c63d470e56d655a31263e07d0fb65d0829'],
  ['model.bin', weights, 'docs/assets/models/ggml-model-htdemucs-4s-f16.bin', '72b17c42d308982ddb5069bc3bf48b81a5aac4cb6516e4366c0fa7cef6df0064'],
];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function loadAssets() {
  const cached = await Promise.all(assets.map(async ([name, , , sha256]) => {
    const bytes = await readFile(join(cache, name)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    return bytes && digest(bytes) === sha256 ? bytes : undefined;
  }));
  const missing = assets.filter((_, index) => !cached[index]);
  if (!missing.length) return cached;

  // Fetch pinned Git objects: the raw-file endpoint is unreliable for large weights.
  const repo = await mkdtemp(join(tmpdir(), 'vocal-isolator-demucs-'));
  try {
    await git('git', ['init', '--bare', '--quiet', repo]);
    await git('git', ['-C', repo, 'fetch', '--no-tags', '--depth=1', upstream,
      ...new Set(missing.map(([, revision]) => revision))], { timeout: 180_000 });
    for (const [index, [name, revision, path, sha256]] of assets.entries()) {
      if (cached[index]) continue;
      const { stdout: bytes } = await git('git', ['-C', repo, 'cat-file', 'blob', `${revision}:${path}`],
        { encoding: 'buffer', maxBuffer: 100 * 1024 * 1024 });
      if (digest(bytes) !== sha256) throw new Error(`Demucs ${name}: SHA-256 mismatch`);
      await writeFile(join(cache, name), bytes);
      cached[index] = bytes;
    }
    return cached;
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
}

await Promise.all([mkdir(cache, { recursive: true }), mkdir(out, { recursive: true })]);
const [glue, wasm, license, model] = await loadAssets();
const parts = [];
for (let offset = 0; offset < model.length; offset += partSize) {
  const bytes = model.subarray(offset, offset + partSize);
  const name = `model-${parts.length}.bin`;
  await writeFile(join(out, name), bytes);
  parts.push({ name, offset, size: bytes.length });
}
await Promise.all([
  writeFile(join(out, 'demucs_free.mjs'), Buffer.concat([glue, Buffer.from('\nexport default libdemucs;\n')])),
  writeFile(join(out, 'demucs_free.wasm'), wasm),
  writeFile(join(out, 'LICENSE.txt'), license),
  writeFile(join(out, 'model.json'), JSON.stringify({ size: model.length, parts })),
]);
