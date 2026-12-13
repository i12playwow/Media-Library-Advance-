// Standalone asar verifier — no node_modules needed (parses asar header directly)
const fs = require('fs');
const path = require('path');
const src = path.join(process.env.LOCALAPPDATA, 'Programs', 'MediaLibrary Plus', 'resources', 'app.asar');
// --- minimal asar reader ---
const fd = fs.openSync(src, 'r');
const sizeBuf = Buffer.alloc(16);
fs.readSync(fd, sizeBuf, 0, 16, 0);
// bytes: 0-3 pickle sizes, 4-7 = header pickle size, 8-11 = header object size, 12-15 = json string size
const jsonSize = sizeBuf.readUInt32LE(12);
const headerBuf = Buffer.alloc(jsonSize);
fs.readSync(fd, headerBuf, 0, jsonSize, 16);
// payload starts after: 16-byte pickle preamble? No — asar layout:
//   [0..3]=4 (pickle hdr), [4..7]=header pickle size, [8..11]=header obj size, [12..15]=json size
//   json begins at byte 16; payload base = 16 + jsonSize (rounded to 4)
const payloadBase = 16 + jsonSize + ((4 - (jsonSize % 4)) % 4);
fs.closeSync(fd);
const header = JSON.parse(headerBuf.toString());
function find(node, rel) {
  let cur = node;
  for (const part of rel.split('/')) {
    if (!cur.files || !cur.files[part]) return null;
    cur = cur.files[part];
  }
  return cur;
}
function readFile(rel) {
  const entry = find(header, rel);
  if (!entry || entry.offset === undefined) return null;
  const buf = Buffer.alloc(entry.size);
  const f = fs.openSync(src, 'r');
  fs.readSync(f, buf, 0, entry.size, payloadBase + Number(entry.offset));
  fs.closeSync(f);
  return buf;
}
const html = readFile('dist/renderer/index.html').toString();
const refs = html.match(/index-[A-Za-z0-9_-]+\.(js|css)/g) || [];
console.log('index.html refs:', refs.join(', '));
const jsName = refs.find((r) => r.endsWith('.js'));
const cssName = refs.find((r) => r.endsWith('.css'));
if (!jsName || !cssName) { console.error('no asset refs found'); process.exit(1); }
const js = readFile(`dist/renderer/assets/${jsName}`).toString();
console.log('player-locked in js:', js.includes('player-locked'));
console.log('touchmove guard in js:', js.includes('touchmove'));
console.log('subtitle fallback loop in js:', /\.subtitles\)try\{/.test(js));
const css = readFile(`dist/renderer/assets/${cssName}`).toString();
console.log('player-locked in css:', css.includes('player-locked'));
console.log('prior browser fix intact:', readFile('dist/services/inAppBrowser.cjs').toString().includes('mouse-nav'));
console.log('prior UA-CH fix intact:', readFile('dist/services/webPagePreload.cjs').toString().includes('greaseBrand'));
console.log('native unpacked intact:', (() => {
  const exe = find(header, 'node_modules/ffmpeg-static/ffmpeg.exe');
  return Boolean(exe && exe.unpacked);
})());
