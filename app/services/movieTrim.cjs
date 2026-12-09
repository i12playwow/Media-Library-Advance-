'use strict';
// Trims a movie file in place (cut a start offset and/or end offset) and
// re-encodes the remainder so the saved file is smaller. The existing
// `<stem>.poster.jpg` next to the video is intentionally left untouched:
// the trimmed output keeps the original file name, so the poster stays valid.
//
// Dependencies are injectable so the service can be tested without ffmpeg.
// In the built app both defaults resolve to the compiled ffmpegService.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { forFileSystem } = require('./longPath.cjs');

function run(binary, args, { cancelToken } = {}) {
  return new Promise((resolve, reject) => {
    const child = require('node:child_process').spawn(binary, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '', ended = false, failure;
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-8000); });
    const poll = setInterval(() => { if (cancelToken?.cancelled) { failure = 'Trim cancelled'; child.kill(); } }, 100);
    const done = error => { if (ended) return; ended = true; clearInterval(poll); error ? reject(error) : resolve(); };
    child.once('error', done);
    child.once('close', code => done(code === 0 && !failure ? null : new Error(failure || stderr || 'Trim failed')));
  });
}

function readTrimRequest({ sourcePath, startSeconds, endSeconds, crf }, duration) {
  if (typeof sourcePath !== 'string' || !sourcePath.trim()) throw new Error('Choose a video to trim.');
  const start = Number(startSeconds);
  const end = endSeconds == null ? duration : Number(endSeconds);
  const quality = Number(crf);
  if (!Number.isFinite(start) || start < 0) throw new Error('The trim start must be zero or a positive number of seconds.');
  if (!Number.isFinite(end) || end < 0) throw new Error('The trim end must be zero or a positive number of seconds.');
  if (!Number.isInteger(quality) || quality < 0 || quality > 51) throw new Error('Choose a valid output quality.');
  const boundedStart = Math.min(start, duration);
  const boundedEnd = Math.min(end, duration);
  if (boundedEnd - boundedStart < 1) throw new Error('Trim range is too short (must keep at least 1 second)');
  return { start: boundedStart, end: boundedEnd, crf: quality };
}

/**
 * Swap the verified temporary output into the original path. The original is
 * first given a hidden backup name in the same directory (a rename, so no
 * copy and no cross-volume risk). If the second rename fails, the backup is
 * renamed back — the old unlink-then-rename order could lose the video on a
 * locked file or a crash between the two steps.
 */
async function replaceSource(temporary, sourcePath, backupPath) {
  const source = forFileSystem(sourcePath);
  const temp = forFileSystem(temporary);
  const backup = forFileSystem(backupPath);
  try {
    await fs.rename(source, backup);
  } catch (error) {
    throw new Error(`Could not reserve the original video before replacing it: ${error.message}`);
  }
  try {
    await fs.rename(temp, source);
  } catch (error) {
    try {
      await fs.rename(backup, source);
    } catch {
      throw new Error(`Could not finish the trim; the original video is preserved at "${backupPath}". ${error.message}`);
    }
    throw error;
  }
  await fs.unlink(backup).catch(() => {});
}

/**
 * Trim `sourcePath` between `startSeconds` and `endSeconds` (null = keep to
 * the end). Re-encodes with libx264 at the requested CRF so the output is
 * smaller, verifies the result, then atomically replaces the original.
 * `probeVideoFile`, `resolveFfmpegPaths`, and `runProcess` can be injected
 * for tests; the defaults resolve lazily so tests never load TypeScript.
 */
async function trimMovieFile({
  sourcePath,
  startSeconds = 0,
  endSeconds = null,
  crf = 23,
  cancelToken,
  probeVideoFile,
  resolveFfmpegPaths,
  runProcess = run
} = {}) {
  const media = () => require('./ffmpegService');
  const probe = probeVideoFile || ((file) => media().probeVideoFile(file));
  const info = await probe(sourcePath);
  if (!info?.valid || !Number.isFinite(info.durationSeconds) || info.durationSeconds <= 0) throw new Error('Unreadable video');
  const { start, end, crf: quality } = readTrimRequest({ sourcePath, startSeconds, endSeconds, crf }, info.durationSeconds);
  const ext = path.extname(sourcePath) || '.mp4';
  const stamp = randomUUID();
  const temporary = path.join(path.dirname(sourcePath), `.mla-trimming-${stamp}${ext}`);
  const backup = path.join(path.dirname(sourcePath), `.mla-trim-backup-${stamp}${ext}`);
  const before = await fs.stat(forFileSystem(sourcePath));
  const args = ['-v', 'error', '-xerror', '-n', '-ss', String(start), '-i', sourcePath];
  if (endSeconds != null) args.push('-t', String(end - start));
  args.push('-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(quality), '-c:a', 'aac', '-movflags', '+faststart', temporary);
  const binary = resolveFfmpegPaths
    ? resolveFfmpegPaths().ffmpeg
    : media().resolveFfmpegPaths().ffmpeg;
  try {
    await runProcess(binary, args, { cancelToken });
    const output = await probe(temporary);
    if (!output?.valid || !(output.durationSeconds >= (end - start) - Math.max(1, (end - start) * 0.02))) {
      throw new Error('Trimmed video failed verification');
    }
    await replaceSource(temporary, sourcePath, backup);
    const after = await fs.stat(forFileSystem(sourcePath));
    return { ok: true, oldBytes: before.size, newBytes: after.size, durationSeconds: output.durationSeconds };
  } catch (error) {
    await fs.unlink(forFileSystem(temporary)).catch(() => {});
    throw error;
  }
}

module.exports = { trimMovieFile };
