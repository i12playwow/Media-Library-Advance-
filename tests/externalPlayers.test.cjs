"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const players = require("../app/services/externalPlayers.cjs");

test("Emby and Kodi report not installed when their programs are absent", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mla-players-"));
  const previous = {
    ProgramFiles: process.env.ProgramFiles,
    "ProgramFiles(x86)": process.env["ProgramFiles(x86)"],
    LocalAppData: process.env.LocalAppData
  };
  process.env.ProgramFiles = root;
  process.env["ProgramFiles(x86)"] = root;
  process.env.LocalAppData = root;
  const video = path.join(root, "movie.mp4");
  fs.writeFileSync(video, "");
  try {
    for (const playerId of ["emby", "kodi"]) {
      const result = players.openWithPlayer(playerId, video);
      assert.equal(result.ok, false);
      assert.match(result.error, /not installed/);
      assert.match(result.url, /^https:\/\//);
    }
    assert.equal(players.openWithPlayer("other", video).ok, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an empty player program is rejected before launch", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mla-kodi-"));
  const previous = process.env.ProgramFiles;
  process.env.ProgramFiles = root;
  process.env["ProgramFiles(x86)"] = root;
  process.env.LocalAppData = root;
  const executable = path.join(root, "Kodi", "kodi.exe");
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, "");
  const video = path.join(root, "movie.mp4");
  fs.writeFileSync(video, "");
  try {
    const result = players.openWithPlayer("kodi", video);
    assert.equal(result.ok, false);
    assert.match(result.error, /could not be launched/);
    assert.equal(players.findPlayer("kodi"), executable);
  } finally {
    process.env.ProgramFiles = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
