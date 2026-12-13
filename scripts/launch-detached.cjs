// Launch detached (no stdio pipes — pipes kept parent attached; killing probe killed the app tree)
const { spawn } = require('child_process');
const path = require('path');
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'MediaLibrary Plus', 'MediaLibrary Plus.exe');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, [], { stdio: 'ignore', detached: true, env });
child.unref();
console.log('launched pid=' + child.pid);
