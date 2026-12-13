const asar = require('@electron/asar');
const path = require('path');
const srcDir = path.join('C:', path.sep, 'Dev', 'MLA+', 'dist_electron_patch');
const fwd = srcDir.split(path.sep).join('/');
const dest = process.argv[2] || path.join(process.env.LOCALAPPDATA, 'Programs', 'MediaLibrary Plus', 'resources', 'app.asar');
// NOTE: this @electron/asar version matches the unpack glob against the ABSOLUTE file path
// (glob returns fwd-slash absolute paths; minimatch is full-match because patterns contain '/').
// So the unpack patterns must be absolute too.
const unpack = '{' + [
  'node_modules/ffmpeg-static/**',
  'node_modules/ffprobe-static/**',
  'node_modules/onnxruntime-node/**',
  'node_modules/sharp/**'
].map(rel => fwd + '/' + rel).join(',') + '}';
(async () => {
  await asar.createPackageWithOptions(srcDir, dest, { unpack });
  console.log('packed', dest);
})().catch((err) => { console.error(err); process.exit(1); });
