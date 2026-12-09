"use strict";

const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { trimMovieFile } = require("../app/services/movieTrim.cjs");

function tempDir() {
  const diagnostics = path.resolve(__dirname, "../diagnostics");
  fs.mkdirSync(diagnostics, { recursive: true });
  return fs.mkdtempSync(path.join(diagnostics, "mla-trim-unit-"));
}

function fixture(dir, bytes = "original video bytes") {
  const source = path.join(dir, "Movie.mp4");
  const poster = path.join(dir, "Movie.poster.jpg");
  fs.writeFileSync(source, bytes);
  fs.writeFileSync(poster, "poster bytes");
  return { source, poster };
}

function deps({ duration = 100, outputDuration = 40, onRun } = {}) {
  const calls = [];
  return {
    calls,
    probeVideoFile: async (file) => ({
      valid: true,
      durationSeconds: path.basename(file).startsWith(".mla-trimming-") ? outputDuration : duration
    }),
    resolveFfmpegPaths: () => ({ ffmpeg: "ffmpeg-stub", ffprobe: "ffprobe-stub" }),
    runProcess: async (binary, args, options) => {
      calls.push({ binary, args, options });
      fs.writeFileSync(args[args.length - 1], "trimmed video bytes");
      if (onRun) await onRun();
    }
  };
}

describe("movieTrim.trimMovieFile", () => {
  let dir;
  beforeEach(() => { dir = tempDir(); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("cuts the requested range, verifies the output, and keeps the poster", async () => {
    const { source, poster } = fixture(dir);
    const stub = deps({ outputDuration: 40 });

    const result = await trimMovieFile({
      sourcePath: source,
      startSeconds: 10,
      endSeconds: 50,
      crf: 20,
      ...stub
    });

    assert.deepEqual(result, { ok: true, oldBytes: 20, newBytes: 19, durationSeconds: 40 });
    assert.equal(fs.readFileSync(source, "utf8"), "trimmed video bytes");
    assert.equal(fs.readFileSync(poster, "utf8"), "poster bytes");
    const args = stub.calls[0].args;
    assert.ok(args.includes("-ss") && args.includes("10"));
    assert.ok(args.includes("-t") && args.includes("40"));
    assert.ok(args.includes("libx264") && args.includes("20"));
    assert.ok(args.some(arg => typeof arg === "string" && arg.includes("+faststart")));
    assert.deepEqual(fs.readdirSync(dir).sort(), ["Movie.mp4", "Movie.poster.jpg"]);
  });

  it("keeps to the end when no end offset is given", async () => {
    const { source } = fixture(dir);
    const stub = deps({ outputDuration: 99 });
    await trimMovieFile({ sourcePath: source, startSeconds: 10, endSeconds: null, ...stub });
    assert.equal(stub.calls[0].args.includes("-t"), false);
  });

  it("refuses a short or invalid range before touching ffmpeg", async () => {
    const { source } = fixture(dir);
    for (const options of [
      { startSeconds: 99, endSeconds: 99.5 },
      { startSeconds: Number.NaN },
      { endSeconds: Number.NaN },
      { startSeconds: -1 },
      { crf: 52 },
      { crf: 23.5 }
    ]) {
      const stub = deps();
      await assert.rejects(() => trimMovieFile({ sourcePath: source, ...options, ...stub }));
      assert.equal(stub.calls.length, 0);
      assert.equal(fs.readFileSync(source, "utf8"), "original video bytes");
    }
  });

  it("rejects an unreadable source and an unverified output", async () => {
    const { source } = fixture(dir);
    const badSource = deps({ duration: 0 });
    await assert.rejects(() => trimMovieFile({ sourcePath: source, ...badSource }), /Unreadable video/);
    assert.equal(badSource.calls.length, 0);

    const badOutput = deps({ outputDuration: 2 });
    await assert.rejects(() => trimMovieFile({ sourcePath: source, ...badOutput }), /failed verification/);
    assert.equal(fs.readFileSync(source, "utf8"), "original video bytes");
    assert.deepEqual(fs.readdirSync(dir).sort(), ["Movie.mp4", "Movie.poster.jpg"]);
  });

  it("restores the original when the replacement rename fails", async () => {
    const { source } = fixture(dir, "ORIGINAL");
    const stub = deps({ outputDuration: 99 });
    const rename = fsp.rename;
    let calls = 0;
    fsp.rename = async (from, to) => {
      calls += 1;
      // 1: source -> backup (must succeed). 2: temp -> source (forced failure).
      if (calls === 2 && String(to).endsWith("Movie.mp4")) throw Object.assign(new Error("locked"), { code: "EPERM" });
      return rename(from, to);
    };
    try {
      await assert.rejects(() => trimMovieFile({ sourcePath: source, ...stub }), /locked/);
      assert.equal(fs.readFileSync(source, "utf8"), "ORIGINAL");
      assert.deepEqual(fs.readdirSync(dir).sort(), ["Movie.mp4", "Movie.poster.jpg"]);
      assert.equal(calls, 3, "backup, failed replace, restore");
    } finally {
      fsp.rename = rename;
    }
  });

  it("names the preserved backup when the restore also fails", async () => {
    const { source } = fixture(dir, "ORIGINAL");
    const stub = deps({ outputDuration: 99 });
    const rename = fsp.rename;
    let calls = 0;
    fsp.rename = async (from, to) => {
      calls += 1;
      if (calls >= 2) throw new Error("locked");
      return rename(from, to);
    };
    try {
      await assert.rejects(
        () => trimMovieFile({ sourcePath: source, ...stub }),
        /original video is preserved at ".*\.mla-trim-backup-.*\.mp4"/
      );
      assert.equal(calls, 3);
      assert.equal(fs.readdirSync(dir).filter(name => name.includes(".mla-trim-backup-")).length, 1);
    } finally {
      fsp.rename = rename;
    }
  });

  it("leaves the original alone when encoding is cancelled", async () => {
    const { source } = fixture(dir, "ORIGINAL");
    const stub = deps({ onRun: async () => { throw new Error("Trim cancelled"); } });
    await assert.rejects(() => trimMovieFile({ sourcePath: source, ...stub }), /Trim cancelled/);
    assert.equal(fs.readFileSync(source, "utf8"), "ORIGINAL");
    assert.deepEqual(fs.readdirSync(dir).sort(), ["Movie.mp4", "Movie.poster.jpg"]);
  });
});
