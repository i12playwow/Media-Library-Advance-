'use strict';

const fs = require('node:fs/promises');

/**
 * A video is portrait when its encoded video stream is taller than it is wide.
 * Streams with unknown or non-positive dimensions are deliberately NOT treated
 * as portrait — failing to prove orientation must never justify removing an
 * entry from the library.
 */
function isPortrait(width, height) {
  return Number.isFinite(width) && Number.isFinite(height)
    && width > 0 && height > 0 && height > width;
}

/**
 * Probe one file and report whether it is portrait. Probe failures are
 * returned as `portrait: false`; the caller must not remove anything on them.
 */
async function probeIsPortrait(filePath, probeVideoFile) {
  const probe = await probeVideoFile(filePath, 30000);
  if (!probe || probe.valid !== true) return { portrait: false, probe };
  return { portrait: isPortrait(probe.width, probe.height), probe };
}

/**
 * Find catalogued movies whose source file is portrait.
 *
 * This function is strictly read-only: it never deletes database rows and
 * never touches a file on disk. Missing files and unreadable files are
 * counted but never reported as portrait.
 *
 * @param {object} options
 * @param {object} options.database      DatabaseClient with listMovies()
 * @param {(path: string) => Promise<{valid: boolean, width?: number|null, height?: number|null, reason?: string}>} options.probeVideoFile
 * @param {boolean} [options.includeGentle=false]
 * @param {number}  [options.concurrency=4]
 * @param {(done: number, total: number) => void} [options.onProgress]
 */
async function findPortraitMovies({
  database,
  probeVideoFile,
  includeGentle = false,
  concurrency = 4,
  onProgress
}) {
  if (!database || typeof database.listMovies !== 'function') throw new Error('A database is required.');
  if (typeof probeVideoFile !== 'function') throw new Error('A video probe is required.');

  const movies = database.listMovies({ includeGentle, query: '', limit: 99999, offset: 0 });
  const result = { ids: [], total: movies.length, probed: 0, missing: 0, unreadable: 0 };
  let cursor = 0;
  let done = 0;

  const limit = Math.max(1, Math.min(16, Math.trunc(concurrency) || 4));
  async function worker() {
    for (;;) {
      const index = cursor++;
      if (index >= movies.length) return;
      const movie = movies[index];
      const sourcePath = movie && movie.sourcePath;
      if (typeof sourcePath !== 'string' || !sourcePath) { result.missing++; continue; }
      try {
        const stat = await fs.stat(sourcePath);
        if (!stat.isFile() || stat.size === 0) { result.missing++; continue; }
      } catch { result.missing++; continue; }

      try {
        const { portrait } = await probeIsPortrait(sourcePath, probeVideoFile);
        result.probed++;
        if (portrait) result.ids.push(movie.id);
      } catch { result.unreadable++; }

      done++;
      if (onProgress && (done % 25 === 0 || done === movies.length)) onProgress(done, movies.length);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  if (onProgress && movies.length > 0 && done < movies.length) onProgress(movies.length, movies.length);
  return result;
}

module.exports = { isPortrait, probeIsPortrait, findPortraitMovies };
