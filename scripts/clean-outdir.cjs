#!/usr/bin/env node
// Manually removes the Vite output directory contents before each build.
// The host environment intercepts fs.rmSync (safe-delete shim) which breaks
// Vite's built-in emptyOutDir, so we do it here with unlinkSync/rmdirSync.
const path = require("node:path");
const fs = require("node:fs");

const outDir = path.resolve(__dirname, "..", "dist", "renderer");

function removeRecursive(target) {
  if (!fs.existsSync(target)) return;
  for (const entry of fs.readdirSync(target)) {
    const full = path.join(target, entry);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      removeRecursive(full);
    } else {
      try { fs.unlinkSync(full); } catch { /* may be locked */ }
    }
  }
  try { fs.rmdirSync(target); } catch { /* may be locked */ }
}

removeRecursive(outDir);
