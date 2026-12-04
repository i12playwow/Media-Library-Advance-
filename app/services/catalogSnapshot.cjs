'use strict';

// Small library backup: one gzip'd JSON file that holds the whole catalog —
// every movie row, subtitles, actress photos/profiles and settings — without
// copying a single video byte.
//
// Why this exists next to `libraryBackup.cjs`:
//   - the full backup copies the media, so it needs as much free space as the
//     library itself (hundreds of GB to TBs);
//   - the catalog export is plain JSON, which is portable but large on disk;
//   - this snapshot is the middle ground: ~1-3 MB for a 10k-title library,
//     compressed, with a checksum, and restorable in one click.
//
// What is deliberately NOT stored, and why it is safe to drop:
//   - inline `data:` poster payloads. They were ~45 MB of the 134 MB database
//     and every one of them is re-generatable from its source (or by the
//     poster regeneration pass). The row keeps its source/URL metadata when
//     the URL is a real URL, so a refresh knows where to look.
//   - `scan_history`, `scan_import_fingerprints_v1`, `missing_sweep_history`
//     settings. They are ~11 MB of scan bookkeeping that the next scan
//     rebuilds, and restoring stale fingerprints can actively skip imports.
//
// The file is written atomically (`.mla-part` sibling, renamed on success) and
// carries a SHA-256 of the JSON payload so a truncated or edited backup is
// rejected at restore time instead of silently half-loading.

const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { forFileSystem } = require('./longPath.cjs');

const FORMAT = 'mla-plus-catalog-snapshot';
const FORMAT_VERSION = 1;
const FILE_PREFIX = 'mla-catalog-';
const FILE_SUFFIX = '.json.gz';
const PART_SUFFIX = '.mla-part';

function defaultFileName(now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  return `${FILE_PREFIX}${stamp}${FILE_SUFFIX}`;
}

/** Snapshot file names in a folder, newest first (name sorts by timestamp). */
async function listSnapshots(folder) {
  let entries = [];
  try {
    entries = await fsp.readdir(forFileSystem(folder), { withFileTypes: true });
  } catch {
    return [];
  }
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.startsWith(FILE_PREFIX) && entry.name.endsWith(FILE_SUFFIX))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  const result = [];
  for (const name of files) {
    const full = path.join(folder, name);
    try {
      const stat = await fsp.stat(forFileSystem(full));
      result.push({ name, path: full, bytes: stat.size, modifiedAt: stat.mtime.toISOString() });
    } catch {
      // A file that vanished between readdir and stat is simply skipped.
    }
  }
  return result;
}

function createCatalogSnapshot(options) {
  const { resolveDatabase, isGentleUnlocked, isMovieAllowed } = options;

  async function write(request) {
    const folder = request && request.destination ? path.resolve(request.destination) : null;
    if (!folder) return { ok: false, path: null, bytes: 0, movies: 0, error: 'No backup folder selected.' };

    let exported;
    try {
      exported = resolveDatabase().exportSnapshot();
    } catch (error) {
      return { ok: false, path: null, bytes: 0, movies: 0, error: error instanceof Error ? error.message : String(error) };
    }

    // A locked session must never write Gentle rows into a file, exactly like
    // the full backup. The gate is applied here on the exported rows so the
    // snapshot is correct even if a caller forgets to pre-filter.
    if (typeof isMovieAllowed === 'function') {
      const allowed = new Set();
      exported.movies = exported.movies.filter((movie) => {
        if (!isMovieAllowed(movie)) return false;
        allowed.add(movie.id);
        return true;
      });
      exported.subtitles = exported.subtitles.filter((subtitle) => allowed.has(subtitle.movie_id));
    }

    const document = {
      app: 'MediaLibrary Plus',
      format: FORMAT,
      formatVersion: FORMAT_VERSION,
      createdAt: new Date().toISOString(),
      gentleIncluded: isGentleUnlocked(),
      counts: {
        movies: exported.movies.length,
        subtitles: exported.subtitles.length,
        strippedPosters: exported.strippedPosters
      },
      data: {
        movies: exported.movies,
        subtitles: exported.subtitles,
        actressPhotos: exported.actressPhotos,
        actressGallery: exported.actressGallery,
        actressProfiles: exported.actressProfiles,
        settings: exported.settings
      }
    };

    // Checksum the body exactly as it will be re-serialized on read: the
    // checksum field is appended last, so removing it restores key order.
    const body = JSON.stringify(document);
    const sealed = { ...document, checksum: crypto.createHash('sha256').update(body).digest('hex') };

    let compressed;
    try {
      compressed = zlib.gzipSync(Buffer.from(JSON.stringify(sealed), 'utf8'), { level: 9 });
    } catch (error) {
      return { ok: false, path: null, bytes: 0, movies: 0, error: error instanceof Error ? error.message : String(error) };
    }

    const target = path.join(folder, request.fileName || defaultFileName());
    const partial = `${target}${PART_SUFFIX}`;
    try {
      await fsp.mkdir(forFileSystem(folder), { recursive: true });
      await fsp.writeFile(forFileSystem(partial), compressed);
      await fsp.rename(forFileSystem(partial), forFileSystem(target));
    } catch (error) {
      await fsp.rm(forFileSystem(partial), { force: true }).catch(() => {});
      return { ok: false, path: null, bytes: 0, movies: 0, error: error instanceof Error ? error.message : String(error) };
    }

    return {
      ok: true,
      path: target,
      bytes: compressed.length,
      movies: document.counts.movies,
      strippedPosters: document.counts.strippedPosters,
      error: null
    };
  }

  async function read(file) {
    if (!file) return { ok: false, error: 'No snapshot file selected.', document: null };
    let raw;
    try {
      raw = await fsp.readFile(forFileSystem(path.resolve(file)));
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), document: null };
    }

    let text;
    try {
      text = zlib.gunzipSync(raw).toString('utf8');
    } catch {
      return { ok: false, error: 'That file is not a readable catalog snapshot (it may be truncated).', document: null };
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: 'The snapshot is damaged: its JSON could not be parsed.', document: null };
    }

    if (!parsed || parsed.format !== FORMAT) {
      return { ok: false, error: 'That file was not written by this app as a catalog snapshot.', document: null };
    }
    if (typeof parsed.formatVersion !== 'number' || parsed.formatVersion > FORMAT_VERSION) {
      return {
        ok: false,
        error: `This snapshot is version ${String(parsed.formatVersion)}, newer than this app understands (${FORMAT_VERSION}).`,
        document: null
      };
    }

    // Verify the checksum over the payload without the checksum field, which
    // is exactly how write() computed it.
    const expected = parsed.checksum;
    const copy = { ...parsed };
    delete copy.checksum;
    const actual = crypto.createHash('sha256').update(Buffer.from(JSON.stringify(copy), 'utf8')).digest('hex');
    if (typeof expected !== 'string' || expected !== actual) {
      return { ok: false, error: 'The snapshot failed its checksum check — it is corrupted.', document: null };
    }

    return { ok: true, error: null, document: parsed };
  }

  async function inspect(file) {
    const result = await read(file);
    if (!result.ok) return { ok: false, error: result.error, summary: null };
    const counts = result.document.counts ?? {};
    return {
      ok: true,
      error: null,
      summary: {
        createdAt: result.document.createdAt ?? null,
        movies: Number(counts.movies ?? 0),
        subtitles: Number(counts.subtitles ?? 0),
        strippedPosters: Number(counts.strippedPosters ?? 0),
        gentleIncluded: Boolean(result.document.gentleIncluded)
      }
    };
  }

  /** Restore a snapshot into the live database.
   *
   *  The snapshot records whether Gentle rows were included when it was
   *  written. A locked-session snapshot holds Normal rows only, so restoring
   *  it must not delete the Gentle half of the catalog — that would turn
   *  "restore my backup" into silent data loss. */
  async function restore(request) {
    const readResult = await read(request && request.file);
    if (!readResult.ok) return { ok: false, movies: 0, subtitles: 0, error: readResult.error };

    const document = readResult.document;
    const replaceScope = document.gentleIncluded === true ? "all" : "normal";

    try {
      const counts = resolveDatabase().importSnapshot(document.data ?? {}, { replaceScope });
      return { ok: true, movies: counts.movies, subtitles: counts.subtitles, error: null, replaceScope };
    } catch (error) {
      return { ok: false, movies: 0, subtitles: 0, error: error instanceof Error ? error.message : String(error), replaceScope };
    }
  }

  return { write, read, inspect, restore, list: (folder) => listSnapshots(folder) };
}

module.exports = { createCatalogSnapshot, listSnapshots, defaultFileName, FORMAT_VERSION };
