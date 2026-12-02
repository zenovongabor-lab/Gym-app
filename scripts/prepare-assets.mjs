// Copies the ONNX runtime files and fetches the vocal-separation model into public/ (both are git-ignored).
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const ortSrc = path.join(root, 'node_modules/onnxruntime-web/dist');
const ortDst = path.join(root, 'public/ort');
fs.mkdirSync(ortDst, { recursive: true });
for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) {
  fs.copyFileSync(path.join(ortSrc, f), path.join(ortDst, f));
}

const MODEL_URL = 'https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx';
const modelDir = path.join(root, 'public/models/uvr');
const model = path.join(modelDir, 'UVR-MDX-NET-Voc_FT.onnx');
fs.mkdirSync(modelDir, { recursive: true });
if (!fs.existsSync(model) || fs.statSync(model).size < 60_000_000) {
  console.log('Downloading vocal-separation model (67 MB)…');
  const res = await fetch(MODEL_URL, { redirect: 'follow' });
  if (!res.ok) throw new Error(`model download failed: HTTP ${res.status}`);
  fs.writeFileSync(model, Buffer.from(await res.arrayBuffer()));
}
console.log('assets ready');
