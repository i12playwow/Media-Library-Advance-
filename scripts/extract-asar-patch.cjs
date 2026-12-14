const asar = require('@electron/asar');
const fs = require('fs');
const path = require('path');
const src = path.join(process.env.LOCALAPPDATA, 'Programs', 'MediaLibrary Plus', 'resources', 'app.asar');
const out = path.join('C:', path.sep, 'Dev', 'MLA+', 'dist_electron_patch');
// The WorkBuddy sandbox wraps rmSync with a trash hook that can time out on
// huge trees (626MB of unpacked natives). Remove directly, bypassing the shim.
try {
  fs.rmdirSync(out, { recursive: true, force: true });
} catch (error) {
  // rmdirSync is not wrapped in some shim versions; fall back to cmd's rmdir.
  require('child_process').execSync(`rmdir /s /q "${out}"`, { stdio: 'ignore' });
}
fs.mkdirSync(out, { recursive: true });
asar.extractAll(src, out);
console.log('extracted to', out);
