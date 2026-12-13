// Launch detached (no stdio pipes — pipes kept parent attached; killing probe killed the app tree)
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'MediaLibrary Plus', 'MediaLibrary Plus.exe');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS; // WorkBuddy shim wraps fs -> Electron treats args as node options otherwise
const logFile = path.join(__dirname, '..', 'playback-log.txt');
const out = fs.openSync(logFile, 'a');
env.ELECTRON_ENABLE_LOGGING = '1';
const child = spawn(exe, [], { detached: true, stdio: ['ignore', out, out], env });
child.unref();
console.log('launched pid=' + child.pid + ' log=' + logFile);
