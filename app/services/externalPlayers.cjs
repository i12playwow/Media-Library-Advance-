"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const PLAYERS = {
  emby: {
    label: "Emby",
    executable: "EmbyServer.exe",
    url: "https://emby.media/download"
  },
  kodi: {
    label: "Kodi",
    executable: "kodi.exe",
    url: "https://kodi.tv/download"
  }
};

function existingFile(candidates) {
  return candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  }) || null;
}

function programCandidates(executable) {
  const roots = [
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    process.env.LocalAppData
  ].filter(Boolean);
  const candidates = [];
  for (const root of roots) {
    candidates.push(path.join(root, executable));
    try {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory()) candidates.push(path.join(root, entry.name, executable));
      }
    } catch {
      // A missing program directory is not an error.
    }
  }
  return candidates;
}

function findPlayer(playerId) {
  const player = PLAYERS[playerId];
  if (!player) return null;
  return existingFile(programCandidates(player.executable));
}

function openWithPlayer(playerId, filePath) {
  const player = PLAYERS[playerId];
  if (!player) return { ok: false, error: "Choose Emby or Kodi." };
  if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: "The video file is not available." };
  const executable = findPlayer(playerId);
  if (!executable) {
    return { ok: false, error: `${player.label} is not installed.`, url: player.url };
  }
  try {
    if (fs.statSync(executable).size === 0) return { ok: false, error: `${player.label} could not be launched.` };
  } catch {
    return { ok: false, error: `${player.label} could not be launched.` };
  }
  const child = spawn(executable, [filePath], { detached: true, stdio: "ignore", windowsHide: false });
  child.unref();
  return { ok: true, player: player.label };
}

module.exports = { PLAYERS, findPlayer, openWithPlayer };
