"use strict";

const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createMovieRenamer } = require("../app/services/movieRename.cjs");

function tempDir() {
  const diagnostics = path.resolve(__dirname, "../diagnostics");
  fs.mkdirSync(diagnostics, { recursive: true });
  return fs.mkdtempSync(path.join(diagnostics, "mla-rename-unit-"));
}

function video(dir, name) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, "video");
  return file;
}

describe("autoRenameFromJavDatabase", () => {
  let dir;
  beforeEach(() => { dir = tempDir(); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function setup(movies, lookup, overrides = {}) {
    const store = new Map(movies.map((movie) => [movie.id, { ...movie }]));
    const database = {
      getMovie: (id) => store.get(id) ?? null,
      updateMovieLocation: (id, location) => {
        const movie = store.get(id);
        store.set(id, { ...movie, ...location });
      }
    };
    const renamer = createMovieRenamer({
      database,
      dialog: {},
      getWindow: () => ({ webContents: "main" }),
      isUnlocked: () => false,
      canRename: () => true,
      lookupJavDatabase: lookup,
      ...overrides
    });
    return { store, renamer };
  }

  it("renames a file in place to CODE - Title from the JAVDatabase page title", async () => {
    const source = video(dir, "clip.mp4");
    const { store, renamer } = setup(
      [{ id: "m1", sourcePath: source, folderPath: dir, libraryMode: "normal", videoId: "ABC-123" }],
      async (code) => ({ pageTitle: `${code} The Real Title | JAV Database` })
    );

    const event = { sender: "main" };
    const { results } = await renamer.autoRenameFromJavDatabase(event, ["m1"]);

    assert.deepEqual(results, [{ id: "m1", status: "renamed", fileName: "ABC-123 - The Real Title.mp4" }]);
    const renamed = "ABC-123 - The Real Title.mp4";
    assert.equal(fs.existsSync(path.join(dir, renamed)), true);
    assert.equal(fs.existsSync(source), false);
    const stored = store.get("m1").sourcePath;
    assert.equal(path.basename(stored), renamed);
    // The temp dir can surface as a Windows 8.3 short name while the rename
    // stores the long form, so compare the folder by identity, not string.
    const [storedStat, dirStat] = [fs.statSync(path.dirname(stored)), fs.statSync(dir)];
    assert.equal(storedStat.ino, dirStat.ino);
  });

  it("applies a single metadata rename without a save dialog and reports an unchanged repeat", async () => {
    const source = video(dir, "manual-name.mp4");
    const { store, renamer } = setup(
      [{ id: "m1", sourcePath: source, folderPath: dir, libraryMode: "normal", videoId: "ABC-123" }],
      async (code) => ({ pageTitle: `${code} The Real Title | JAV Database` }),
      { dialog: { showSaveDialog: async () => { throw new Error("Metadata rename must not open a save dialog"); } } }
    );

    assert.deepEqual(await renamer.rename({ sender: "main" }, "m1", "javdatabase"), {
      changed: true, fileName: "ABC-123 - The Real Title.mp4"
    });
    assert.equal(fs.readFileSync(store.get("m1").sourcePath, "utf8"), "video");
    assert.equal(fs.existsSync(source), false);
    assert.deepEqual(await renamer.rename({ sender: "main" }, "m1", "javdatabase"), { changed: false });
  });

  it("rejects a mismatched metadata code without changing the file or catalog", async () => {
    const source = video(dir, "original.mp4");
    const { store, renamer } = setup(
      [{ id: "m1", sourcePath: source, folderPath: dir, libraryMode: "normal", videoId: "ABC-123" }],
      async () => ({ pageTitle: "OTHER-999 Different Title | JAV Database" })
    );

    await assert.rejects(renamer.rename({ sender: "main" }, "m1", "javdatabase"), /did not return a matching title/);
    assert.equal(store.get("m1").sourcePath, source);
    assert.equal(fs.readFileSync(source, "utf8"), "video");
    assert.equal(renamer.isBusy(), false);
  });

  it("protects an existing destination when applying a single metadata rename", async () => {
    const source = video(dir, "original.mp4");
    const occupied = video(dir, "ABC-123 - The Real Title.mp4");
    fs.writeFileSync(occupied, "existing destination");
    const { store, renamer } = setup(
      [{ id: "m1", sourcePath: source, folderPath: dir, libraryMode: "normal", videoId: "ABC-123" }],
      async (code) => ({ pageTitle: `${code} The Real Title | JAV Database` })
    );

    await assert.rejects(renamer.rename({ sender: "main" }, "m1", "javdatabase"), /already exists/);
    assert.equal(store.get("m1").sourcePath, source);
    assert.equal(fs.readFileSync(source, "utf8"), "video");
    assert.equal(fs.readFileSync(occupied, "utf8"), "existing destination");
  });

  it("keeps going when one title has no movie code", async () => {
    const source = video(dir, "plain.mp4");
    const { renamer } = setup(
      [{ id: "m1", sourcePath: source, folderPath: dir, libraryMode: "normal", videoId: null }],
      async () => { throw new Error("lookup should not run"); }
    );

    const { results } = await renamer.autoRenameFromJavDatabase({ sender: "main" }, ["m1"]);

    assert.equal(results[0].status, "failed");
    assert.match(results[0].message, /No movie code/);
    assert.equal(fs.existsSync(source), true);
  });

  it("reports unchanged when the file already carries the metadata name", async () => {
    const source = video(dir, "ABC-123 - The Real Title.mp4");
    const { renamer } = setup(
      [{ id: "m1", sourcePath: source, folderPath: dir, libraryMode: "normal", videoId: "ABC-123" }],
      async (code) => ({ pageTitle: `${code} The Real Title - JAV Database` })
    );

    const { results } = await renamer.autoRenameFromJavDatabase({ sender: "main" }, ["m1"]);

    assert.deepEqual(results, [{ id: "m1", status: "unchanged" }]);
    assert.equal(fs.existsSync(source), true);
  });

  it("skips gentle titles while Gentle mode is locked and still renames the rest", async () => {
    const normal = video(dir, "normal.mp4");
    const gentle = video(dir, "gentle.mp4");
    const { renamer } = setup(
      [
        { id: "n", sourcePath: normal, folderPath: dir, libraryMode: "normal", videoId: "ABC-123" },
        { id: "g", sourcePath: gentle, folderPath: dir, libraryMode: "gentle", videoId: "ABC-123" }
      ],
      async (code) => ({ pageTitle: `${code} Title | JAV Database` })
    );

    const { results } = await renamer.autoRenameFromJavDatabase({ sender: "main" }, ["g", "n"]);

    assert.equal(results[0].status, "skipped");
    assert.equal(results[1].status, "renamed");
    assert.equal(fs.existsSync(gentle), true);
  });

  it("refuses to run outside the main window", async () => {
    const { renamer } = setup([], async () => ({}));
    await assert.rejects(
      () => renamer.autoRenameFromJavDatabase({ sender: "other" }, ["m1"]),
      /main library window/
    );
  });
});
