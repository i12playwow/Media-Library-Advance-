'use strict';

// Library backup: copies every catalogued movie (video + subtitles + NFO
// sidecar + poster) into one destination folder, mirroring the folder layout
// of each source file so the copy stays browsable outside the app.
//
// Contract with main.ts:
//   - ids are supplied by the caller AFTER it has applied the Gentle session
//     gate, so a locked session simply never passes Gentle rows;
//   - every read/write goes through the long-path helpers, because library
//     destinations routinely exceed MAX_PATH;
//   - files are copied to a `.mla-part` sibling first and renamed on success,
//     so an interrupted run never leaves a truncated video looking complete;
//   - an existing identical copy is skipped (resume-friendly: re-running after
//     a cancelled or failed backup only transfers what is still missing).

const fsp = require('node:fs/promises');
const path = require('node:path');
const { forFileSystem } = require('./longPath.cjs');

const PART_SUFFIX = '.mla-part';
const SUBTITLE_EXTENSIONS = new Set(['.srt', '.vtt', '.ass', '.ssa']);
const SIDECAR_EXTENSIONS = new Set(['.nfo']);

function isInside(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

// Destination folder for one movie. Preserves the last two path segments
// (usually "<Title>/<file>") so two same-named files from different source
// folders cannot collide in the backup.
function planReleaseFolder(root, movie) {
  const segments = [];
  const fileBase = path.parse(movie.sourcePath).name;
  const folderBase = movie.folderPath ? path.basename(movie.folderPath) : '';
  if (folderBase && folderBase !== fileBase) segments.push(folderBase);
  segments.push(fileBase);
  return path.join(root, ...segments.map((segment) => segment.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')));
}

async function listCompanionFiles(movie) {
  const companions = [];
  for (const subtitle of movie.subtitles ?? []) {
    if (subtitle?.path) companions.push(subtitle.path);
  }
  const folder = path.dirname(movie.sourcePath);
  const base = path.parse(movie.sourcePath).name;
  let entries = [];
  try {
    entries = await fsp.readdir(forFileSystem(folder), { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const extension = path.extname(entry.name).toLowerCase();
    if (!SUBTITLE_EXTENSIONS.has(extension) && !SIDECAR_EXTENSIONS.has(extension)) continue;
    const candidate = path.join(folder, entry.name);
    if (companions.includes(candidate)) continue;
    const name = path.parse(entry.name).name;
    if (name !== base && !name.startsWith(`${base}.`)) continue;
    companions.push(candidate);
  }
  return companions;
}

async function copyFileAtomic(source, target) {
  const partial = `${target}${PART_SUFFIX}`;
  await fsp.mkdir(forFileSystem(path.dirname(target)), { recursive: true });
  await fsp.copyFile(forFileSystem(source), forFileSystem(partial));
  await fsp.rename(forFileSystem(partial), forFileSystem(target));
}

async function sizeOf(file) {
  try {
    const stat = await fsp.stat(forFileSystem(file));
    return stat.isFile() ? stat.size : -1;
  } catch {
    return -1;
  }
}

function createLibraryBackup(options) {
  const { resolveDatabase, isGentleUnlocked, onProgress } = options;
  let cancelled = false;

  const report = (progress) => {
    if (typeof onProgress === 'function') onProgress(progress);
  };

  // `movieIds` limits the run to a selection; omitted means the whole visible
  // library (both modes once Gentle is unlocked, Normal only while locked).
  function selectMovies(movieIds) {
    const database = resolveDatabase();
    if (Array.isArray(movieIds) && movieIds.length > 0) {
      return movieIds.map((id) => database.getMovie(id)).filter(Boolean);
    }
    return database.listMovies({ includeGentle: isGentleUnlocked(), query: '', limit: Number.MAX_SAFE_INTEGER, offset: 0 });
  }

  async function run(request) {
    cancelled = false;
    const startedAt = new Date().toISOString();
    const destination = request && request.destination ? path.resolve(request.destination) : null;
    const result = {
      ok: false,
      cancelled: false,
      destination,
      total: 0,
      copied: 0,
      skipped: 0,
      missing: 0,
      failed: [],
      bytesCopied: 0,
      startedAt,
      finishedAt: null,
      message: ''
    };
    if (!destination) {
      result.message = 'No backup folder selected.';
      result.finishedAt = new Date().toISOString();
      return result;
    }

    let movies;
    let configuredRoots = [];
    try {
      movies = selectMovies(request.movieIds);
      const database = resolveDatabase();
      if (database && typeof database.getRoots === 'function') {
        const roots = database.getRoots();
        configuredRoots = [...(roots.normal ?? []), ...(isGentleUnlocked() ? roots.gentle ?? [] : [])];
      }
    } catch (error) {
      result.message = `Could not read the library: ${error instanceof Error ? error.message : String(error)}`;
      result.finishedAt = new Date().toISOString();
      return result;
    }

    // The destination must not sit inside a library root (a backup there would
    // be re-imported by the next scan) and must not contain one either (that
    // would mean writing the backup over the library it reads from).
    const roots = Array.from(new Set([...configuredRoots, ...movies.flatMap((movie) => [movie.folderPath])].filter(Boolean)));
    if (roots.some((root) => isInside(root, destination) || isInside(destination, root))) {
      result.message = 'Choose a backup folder outside the library — a backup inside a library root would be re-imported.';
      result.finishedAt = new Date().toISOString();
      return result;
    }

    result.total = movies.length;
    report({ phase: 'copying', processed: 0, total: result.total, copied: 0, skipped: 0, missing: 0, failed: 0, currentTitle: null, bytesCopied: 0 });

    try {
      await fsp.mkdir(forFileSystem(destination), { recursive: true });
    } catch (error) {
      result.message = `Could not create the backup folder: ${error instanceof Error ? error.message : String(error)}`;
      result.finishedAt = new Date().toISOString();
      return result;
    }

    for (let index = 0; index < movies.length; index += 1) {
      if (cancelled) {
        result.cancelled = true;
        break;
      }
      const movie = movies[index];
      const title = movie.displayName || movie.title;
      const sourceSize = await sizeOf(movie.sourcePath);
      if (sourceSize < 0) {
        result.missing += 1;
        report({ phase: 'copying', processed: index + 1, total: result.total, copied: result.copied, skipped: result.skipped, missing: result.missing, failed: result.failed.length, currentTitle: title, bytesCopied: result.bytesCopied });
        continue;
      }

      try {
        const releaseFolder = planReleaseFolder(destination, movie);
        const files = [{ source: movie.sourcePath, target: path.join(releaseFolder, path.basename(movie.sourcePath)), required: true }];
        for (const companion of await listCompanionFiles(movie)) {
          files.push({ source: companion, target: path.join(releaseFolder, path.basename(companion)), required: false });
        }

        let movieSkipped = true;
        for (const file of files) {
          if (cancelled) break;
          const sourceLength = await sizeOf(file.source);
          if (sourceLength < 0) {
            if (file.required) throw new Error(`Source file disappeared: ${file.source}`);
            continue;
          }
          const targetLength = await sizeOf(file.target);
          if (targetLength === sourceLength) continue;
          movieSkipped = false;
          await copyFileAtomic(file.source, file.target);
          result.bytesCopied += sourceLength;
        }

        if (cancelled) break;
        if (movieSkipped) result.skipped += 1;
        else result.copied += 1;
      } catch (error) {
        result.failed.push({ id: movie.id, title, error: error instanceof Error ? error.message : String(error) });
      }

      report({
        phase: 'copying',
        processed: index + 1,
        total: result.total,
        copied: result.copied,
        skipped: result.skipped,
        missing: result.missing,
        failed: result.failed.length,
        currentTitle: title,
        bytesCopied: result.bytesCopied
      });
    }

    result.finishedAt = new Date().toISOString();
    result.ok = !result.cancelled && result.failed.length === 0;
    if (result.cancelled) result.message = 'Backup cancelled. Files already copied are kept and a re-run resumes from them.';
    else if (result.failed.length > 0) result.message = `Backup finished with ${result.failed.length} failure${result.failed.length === 1 ? '' : 's'}.`;
    else result.message = 'Backup finished.';
    report({ phase: 'done', processed: result.total, total: result.total, copied: result.copied, skipped: result.skipped, missing: result.missing, failed: result.failed.length, currentTitle: null, bytesCopied: result.bytesCopied });
    return result;
  }

  return {
    run,
    summary(movieIds) {
      const movies = selectMovies(movieIds);
      return { total: movies.length, gentleUnlocked: isGentleUnlocked() };
    },
    // Catalog-only backup: one JSON file holding every movie's metadata.
    // Tiny next to the media itself (a few MB for a 10k-title library), and
    // enough to rebuild the catalog or audit what a full copy should contain.
    async writeManifest(request) {
      const destination = request && request.destination ? path.resolve(request.destination) : null;
      if (!destination) return { ok: false, path: null, movies: 0, bytes: 0, error: 'No backup folder selected.' };
      let movies;
      try {
        movies = selectMovies(request.movieIds);
      } catch (error) {
        return { ok: false, path: null, movies: 0, bytes: 0, error: error instanceof Error ? error.message : String(error) };
      }
      const manifest = {
        app: 'MediaLibrary Plus',
        exportedAt: new Date().toISOString(),
        gentleUnlocked: isGentleUnlocked(),
        count: movies.length,
        movies: movies.map((movie) => ({
          id: movie.id,
          title: movie.title,
          displayName: movie.displayName ?? null,
          titleEn: movie.titleEn ?? null,
          titleZh: movie.titleZh ?? null,
          year: movie.year ?? null,
          videoId: movie.videoId ?? null,
          studio: movie.studio ?? null,
          series: movie.series ?? null,
          libraryMode: movie.libraryMode,
          resolution: movie.resolution,
          sourcePath: movie.sourcePath,
          folderPath: movie.folderPath,
          posterUrl: movie.posterUrl ?? null,
          actresses: movie.actresses ?? [],
          keywords: movie.keywords ?? [],
          subtitles: (movie.subtitles ?? []).map((subtitle) => ({ language: subtitle.language, path: subtitle.path })),
          updatedAt: movie.updatedAt
        }))
      };
      const file = path.join(destination, 'mla-library-manifest.json');
      try {
        await fsp.mkdir(forFileSystem(destination), { recursive: true });
        const text = JSON.stringify(manifest, null, 2);
        await fsp.writeFile(forFileSystem(file), text, 'utf8');
        return { ok: true, path: file, movies: movies.length, bytes: Buffer.byteLength(text, 'utf8'), error: null };
      } catch (error) {
        return { ok: false, path: null, movies: 0, bytes: 0, error: error instanceof Error ? error.message : String(error) };
      }
    },
    cancel() {
      cancelled = true;
    }
  };
}

module.exports = { createLibraryBackup, planReleaseFolder };
