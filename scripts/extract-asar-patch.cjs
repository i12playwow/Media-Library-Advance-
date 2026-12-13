const asar = require('@electron/asar');
const fs = require('fs');
const path = require('path');
const src = path.join(process.env.LOCALAPPDATA, 'Programs', 'MediaLibrary Plus', 'resources', 'app.asar');
const out = path.join('C:', path.sep, 'Dev', 'MLA+', 'dist_electron_patch');
fs.rmSync(out, { recursive: true, force: true });
asar.extractAll(src, out);
console.log('extracted to', out);
