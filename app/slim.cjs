// After packaging: remove other systems' binaries, and the browser-only runtime the app never loads.
const fs = require('node:fs'), path = require('node:path');
exports.default = async ({ appOutDir, electronPlatformName: os, arch }) => {
  const app = path.join(appOutDir, 'resources/app'), cpu = { 0: 'ia32', 1: 'x64', 3: 'arm64' }[arch];
  const keepOnly = (dir, keep) => { const d = path.join(app, dir); if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n !== keep) fs.rmSync(path.join(d, n), { recursive: true, force: true }); };
  for (const d of ['node_modules/ffprobe-static/bin', 'vendor/kokoro/node_modules/onnxruntime-node/bin/napi-v3']) { keepOnly(d, os); keepOnly(path.join(d, os), cpu); }
  fs.rmSync(path.join(app, 'vendor/kokoro/node_modules/onnxruntime-web'), { recursive: true, force: true });
};
