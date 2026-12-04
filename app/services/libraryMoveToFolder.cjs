"use strict";

// Moves selected movies (video + registered subtitles) into a folder the user
// picks in a dialog — the "Move to folder" drop zone of the library drag
// panel. Library rows are updated with updateMovieLocation; a failure rolls
// the already-moved files back so disk and database stay consistent.

const path = require("path");
const fsp = require("fs/promises");
const { constants: fsConstants } = require("fs");
const { forFileSystem, fitPath } = require("./longPath.cjs");

async function uniqueTarget(dir, fileName) {
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext);
  let candidate = path.join(dir, fileName);
  let n = 1;
  for (;;) {
    try {
      await fsp.lstat(candidate);
      candidate = path.join(dir, `${stem} (${n})${ext}`);
      n++;
    } catch {
      return candidate;
    }
  }
}

async function moveFile(source, target) {
  const from = forFileSystem(source);
  const to = forFileSystem(target);
  try {
    await fsp.rename(from, to);
  } catch (error) {
    if (error.code !== "EXDEV") throw error;
    // Cross-drive move: copy then unlink. COPYFILE_EXCL keeps a file that
    // appeared at the target after uniqueTarget() was computed instead of
    // silently overwriting it; the caller's rollback then leaves the source
    // in place and reports the movie as failed.
    await fsp.copyFile(from, to, fsConstants.COPYFILE_EXCL);
    await fsp.unlink(from);
  }
}

function createLibraryMoveToFolder({ database, dialog, getWindow, isUnlocked, isScanning }) {
  let busy = false;

  async function run(event, ids) {
    const window = getWindow();
    if (!window || event.sender !== window.webContents) throw new Error("Use the main library window to move movies.");
    if (!Array.isArray(ids) || ids.length === 0 || ids.some(id => typeof id !== "string")) throw new Error("Invalid movie selection.");
    if (busy || isScanning()) throw new Error("Wait for the current scan or library move to finish.");

    const selection = [...new Set(ids)];
    const result = { moved: [], failed: [], skipped: 0, cancelled: false, targetFolder: "" };
    busy = true;
    try {
      const picked = await dialog.showOpenDialog(window, {
        title: "Choose destination folder",
        properties: ["openDirectory", "createDirectory"],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        result.cancelled = true;
        return result;
      }
      const targetRoot = picked.filePaths[0];
      result.targetFolder = targetRoot;

      for (const id of selection) {
        try {
          const movie = database.getMovie(id);
          if (!movie) throw new Error("Movie no longer exists in the library.");
          if (movie.libraryMode === "gentle" && !isUnlocked()) throw new Error("Unlock Gentle mode before moving this movie.");
          if (path.dirname(movie.sourcePath) === targetRoot) {
            result.skipped++;
            continue;
          }

          const targetVideo = fitPath(await uniqueTarget(targetRoot, path.basename(movie.sourcePath))).path;
          await moveFile(movie.sourcePath, targetVideo);
          const movedSubtitles = [];
          try {
            for (const subtitle of movie.subtitles) {
              const targetSubtitle = fitPath(await uniqueTarget(targetRoot, path.basename(subtitle.path))).path;
              await moveFile(subtitle.path, targetSubtitle);
              database.db.prepare("UPDATE subtitles SET path = ? WHERE id = ?").run(targetSubtitle, subtitle.id);
              movedSubtitles.push({ from: subtitle.path, to: targetSubtitle });
            }
            database.updateMovieLocation(id, {
              sourcePath: targetVideo,
              folderPath: targetRoot,
              libraryMode: movie.libraryMode,
            });
          } catch (error) {
            // Roll files back so the library stays consistent with disk.
            for (const moved of movedSubtitles) {
              await fsp.rename(moved.to, moved.from).catch(() => {});
            }
            for (const subtitle of movie.subtitles.slice(0, movedSubtitles.length)) {
              database.db.prepare("UPDATE subtitles SET path = ? WHERE id = ?").run(subtitle.path, subtitle.id);
            }
            await fsp.rename(targetVideo, movie.sourcePath).catch(() => {});
            throw error;
          }
          result.moved.push(id);
        } catch (error) {
          result.failed.push({ id, error: error instanceof Error ? error.message : String(error) });
        }
      }

      if (result.failed.length) {
        const messages = [...new Set(result.failed.map(item => item.error))];
        await dialog.showMessageBox(window, {
          type: "warning",
          title: "Move to folder results",
          message: `${result.moved.length} moved, ${result.skipped} already there, ${result.failed.length} failed.`,
          detail: messages.slice(0, 8).join("\n"),
        });
      }
      return result;
    } finally {
      busy = false;
    }
  }

  return { run, isBusy: () => busy };
}

module.exports = { createLibraryMoveToFolder };
