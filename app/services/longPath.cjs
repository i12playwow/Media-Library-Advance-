"use strict";

// Windows still rejects paths past 260 characters unless they use the
// extended-length prefix, and even that form caps out near 32,767. Every file
// move, rename, and delete in the library goes through here so a deeply nested
// title stops failing with ENAMETOOLONG.
//
// The path stored in the database stays a normal path. Only the string handed
// to the filesystem is rewritten, so nothing user-visible changes.

const path = require("node:path");

const WINDOWS_LONG_PATH = 240;
const EXTENDED_PATH_LIMIT = 32000;

function isWindows() {
  return process.platform === "win32";
}

/** `D:\a\b` -> `\\?\D:\a\b`, and `\\server\share` -> `\\?\UNC\server\share`. */
function toExtendedLengthPath(input) {
  if (!isWindows() || typeof input !== "string" || !input) return input;
  const resolved = path.win32.resolve(input);
  if (resolved.startsWith("\\\\?\\")) return resolved;
  if (resolved.startsWith("\\\\")) return "\\\\?\\UNC\\" + resolved.slice(2);
  return "\\\\?\\" + resolved;
}

/** The form Node's fs accepts for this path, extended only when it needs it. */
function forFileSystem(input) {
  if (!isWindows() || typeof input !== "string") return input;
  return input.length >= WINDOWS_LONG_PATH ? toExtendedLengthPath(input) : input;
}

/**
 * A path guaranteed to fit. When the extended form would still overflow,
 * the file name is shortened in place and the caller is told the new path so
 * it can record it. `reserve` lets a batch avoid colliding with names it has
 * already claimed but not written yet.
 */
function fitPath(input, reserve) {
  const taken = (candidate) => Boolean(reserve && reserve.has(candidate.toLowerCase()));
  if (!isWindows() || typeof input !== "string") return { path: input, shortened: false };

  const extended = toExtendedLengthPath(input);
  if (extended.length <= EXTENDED_PATH_LIMIT) return { path: input, shortened: false };

  const directory = path.win32.dirname(input);
  const extension = path.win32.extname(input);
  const stem = path.win32.basename(input, extension);
  const prefix = toExtendedLengthPath(directory);
  const budget = EXTENDED_PATH_LIMIT - prefix.length - 1 - extension.length;
  if (budget < 8) {
    throw new Error("The destination folder path is too long to hold a file. Choose a folder closer to the drive root.");
  }

  const base = Array.from(stem).slice(0, budget).join("").trim() || "movie";
  let candidate = path.win32.join(directory, base + extension);
  let index = 1;
  while (taken(candidate)) {
    const suffix = " (" + index + ")";
    const room = Math.max(1, budget - suffix.length);
    candidate = path.win32.join(directory, Array.from(base).slice(0, room).join("").trim() + suffix + extension);
    index += 1;
  }
  reserve?.add(candidate.toLowerCase());
  return { path: candidate, shortened: true };
}

module.exports = { toExtendedLengthPath, forFileSystem, fitPath };
