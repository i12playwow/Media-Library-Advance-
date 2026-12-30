import { lstat as defaultLstat, unlink as defaultUnlink } from "node:fs/promises";
import * as path from "node:path";
import { VIDEO_EXTENSIONS } from "../shared/contracts";
import { extractVideoId, extractVideoIdFromPath } from "../shared/videoId";

const MAX_DELETE_PATHS = 1000;
const MAX_PATH_LENGTH = 4096;

export interface DuplicateResolutionFailure {
  path: string;
  error: string;
}

export interface CatalogDuplicateGroup {
  key: string;
  videoId: string | null;
  keepId: string;
  keepPath: string;
  deletePaths: string[];
  /** Extra catalog rows pointing at keepPath; their files stay on disk. */
  samePathIds: string[];
}

interface CatalogDatabase extends DuplicateResolutionDatabase {
  listMovies(options: {
    includeGentle: boolean;
    query: string;
    limit: number;
    offset: number;
  }): Array<{
    id: string;
    sourcePath: string;
    videoId?: string | null;
    libraryMode: "normal" | "gentle";
  }>;
}

export interface DuplicateResolutionResult {
  deleted: number;
  blocked: number;
  failed: DuplicateResolutionFailure[];
}

interface DuplicateResolutionMovie {
  libraryMode: "normal" | "gentle";
  sourcePath: string;
  videoId?: string | null;
}

interface DuplicateResolutionDatabase {
  findMovieIdBySourcePath(sourcePath: string): string | null;
  getMovie(id: string): DuplicateResolutionMovie | null;
  deleteMovie(id: string): void;
  getRoots(): { normal: string[]; gentle: string[] };
  getOrganizationSettings?(): { normalLibraryPath: string; gentleLibraryPath: string };
}

export interface DuplicateResolutionOptions {
  database: DuplicateResolutionDatabase;
  keepPath: string;
  deletePaths: string[];
  /**
   * Main-process Gentle state. The renderer never supplies this: a deleted
   * duplicate must never be authorised by a flag the renderer itself chose.
   */
  isGentleUnlocked: () => boolean;
  /** Injectable for tests; production passes the real filesystem calls. */
  lstat?: typeof defaultLstat;
  removeFile?: typeof defaultUnlink;
}

function comparisonKey(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rootKey = comparisonKey(root);
  const candidateKey = comparisonKey(candidate);
  const relative = path.relative(rootKey, candidateKey);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function configuredRoots(database: DuplicateResolutionDatabase): {
  normal: string[];
  gentle: string[];
} {
  const roots = database.getRoots();
  const organization = database.getOrganizationSettings?.();
  const clean = (values: Array<string | undefined>): string[] =>
    values.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  return {
    normal: clean([...(roots.normal ?? []), organization?.normalLibraryPath]),
    gentle: clean([...(roots.gentle ?? []), organization?.gentleLibraryPath])
  };
}

function videoIdOf(filePath: string): string | null {
  return extractVideoIdFromPath(filePath);
}

/**
 * Stems that several unrelated files legitimately share, so a match on them
 * proves nothing about identity. `DVD-ID` and `Unknown Actress` are the
 * placeholders an earlier release wrote into real filenames; `Warmup Page`
 * and `Sample Movie` come from stream fragments and test fixtures.
 */
const PLACEHOLDER_STEMS =
  /^(?:dvd-?id(?: unknown actress)?|unknown actress|warmup page(?: \d+)?|sample(?: movie)?|preview|test-?video|world|without|untitled|video)$/;

/** Release noise that a copy legitimately gains or loses without changing identity. */
const QUALITY_TOKENS =
  / (?:copy|1080p|720p|480p|2160p|4k|uhd|hdr|hevc|h26[45]|x26[45]|aac|web-?dl|webrip|bluray|remux|uncensored|leak)(?= |$)/g;

/**
 * The filename stem reduced to the part that identifies the work, or null when
 * the stem carries no identifying information at all.
 */
function identityTitle(filePath: string): string | null {
  const stem = path.basename(filePath, path.extname(filePath));
  const normalized = stem
    .replace(/\(\s*\d+\s*\)/g, " ") // " (1)", " (2)" — duplicate markers
    .replace(/[._]+/g, " ")
    .toLowerCase()
    .replace(QUALITY_TOKENS, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return null;
  if (PLACEHOLDER_STEMS.test(normalized)) return null;
  if (/^\d+$/.test(normalized)) return null; // bare numeric / session id
  if (/^[0-9a-f]{16,}$/.test(normalized.replace(/\s+/g, ""))) return null; // hash
  return normalized;
}

/**
 * Refuses a deletion unless the candidate can be shown to be the same work as
 * the copy being kept.
 *
 * The code is the only identity proof trusted outright. The previous form of
 * this check was `keepId && candidateId && keepId !== candidateId`, which
 * skipped the guard entirely whenever either side had no code — so a file with
 * no code could be deleted as a "duplicate" of anything else under the library
 * roots. That is the case this function exists to close: when the code cannot
 * prove identity, fall back to the title, and only when both titles are
 * meaningful. Anything unprovable is refused, never allowed.
 */
function storedVideoId(movie: DuplicateResolutionMovie | null): string | null {
  const raw = movie?.videoId?.trim();
  if (!raw) return null;
  return extractVideoId(raw);
}

function assertSameWork(
  keepPath: string,
  candidate: string,
  keepVideoId: string | null,
  keepStoredVideoId: string | null,
  candidateStoredVideoId: string | null
): void {
  const candidateVideoId = videoIdOf(candidate);
  if (keepVideoId && candidateVideoId) {
    if (keepVideoId !== candidateVideoId) {
      throw new Error("This file is not a duplicate of the kept copy.");
    }
    return;
  }

  // Fall back to the catalog codes when filenames no longer carry one (for
  // example after a title-based rename). Both sides must still agree.
  const keepCode = keepVideoId ?? keepStoredVideoId;
  const candidateCode = candidateVideoId ?? candidateStoredVideoId;
  if (keepCode && candidateCode) {
    if (keepCode !== candidateCode) {
      throw new Error("This file is not a duplicate of the kept copy.");
    }
    return;
  }

  const keepTitle = identityTitle(keepPath);
  const candidateTitle = identityTitle(candidate);
  if (!keepTitle || !candidateTitle || keepTitle !== candidateTitle) {
    throw new Error("This file is not a duplicate of the kept copy.");
  }
}

/**
 * Deletes the duplicate copies the user chose to discard, keeping `keepPath`.
 *
 * Every candidate is validated before anything is unlinked:
 *  - the kept copy is never deleted, even if the renderer lists it;
 *  - only regular, non-symlinked, supported video files are touched;
 *  - a candidate must be catalogued in the library or live under a configured
 *    library root, so an arbitrary path cannot be named;
 *  - the candidate must be provably the same work as the kept copy: matching
 *    codes when both carry one, otherwise a matching non-placeholder title.
 *    A file whose identity cannot be established is refused, not deleted;
 *  - Gentle copies are blocked by the main process's lock, using the movie's
 *    stored mode (which survives a temporarily offline disk) or, for
 *    uncatalogued files, the Gentle roots.
 *
 * Deletions are counted only after the unlink resolves; per-path failures are
 * reported instead of being swallowed, so the caller can tell the user that a
 * file was not removed.
 */
export async function resolveDuplicateGroup({
  database,
  keepPath,
  deletePaths,
  isGentleUnlocked,
  lstat = defaultLstat,
  removeFile = defaultUnlink
}: DuplicateResolutionOptions): Promise<DuplicateResolutionResult> {
  if (typeof keepPath !== "string" || keepPath.trim().length === 0) {
    throw new Error("Choose which duplicate to keep.");
  }
  if (!Array.isArray(deletePaths)) {
    throw new Error("Choose the duplicate files to delete.");
  }
  if (deletePaths.length > MAX_DELETE_PATHS) {
    throw new Error("Too many duplicate files in one request.");
  }

  const keepKey = comparisonKey(keepPath);
  const keepVideoId = videoIdOf(keepPath);
  const keepMovieId =
    database.findMovieIdBySourcePath(keepPath) ??
    database.findMovieIdBySourcePath(path.resolve(keepPath));
  const keepStoredVideoId = storedVideoId(keepMovieId ? database.getMovie(keepMovieId) : null);
  const roots = configuredRoots(database);
  const result: DuplicateResolutionResult = { deleted: 0, blocked: 0, failed: [] };
  const seen = new Set<string>();

  for (const candidate of deletePaths) {
    if (typeof candidate !== "string" || candidate.trim().length === 0 || candidate.length > MAX_PATH_LENGTH) {
      result.failed.push({ path: typeof candidate === "string" ? candidate : "", error: "Invalid file path." });
      continue;
    }

    const key = comparisonKey(candidate);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    // Defence in depth: never unlink the copy the user chose to keep, even if
    // the renderer mistakenly (or maliciously) includes it in deletePaths.
    if (key === keepKey) {
      result.failed.push({ path: candidate, error: "The kept copy is never deleted." });
      continue;
    }

    try {
      const info = await lstat(candidate);
      if (!info.isFile() || info.isSymbolicLink()) {
        throw new Error("Only regular video files can be deleted.");
      }
      if (!VIDEO_EXTENSIONS.includes(path.extname(candidate).toLowerCase())) {
        throw new Error("Only supported video files can be deleted.");
      }

      const movieId =
        database.findMovieIdBySourcePath(candidate) ??
        database.findMovieIdBySourcePath(path.resolve(candidate));
      const movie = movieId ? database.getMovie(movieId) : null;

      if (movie) {
        if (movie.libraryMode === "gentle" && !isGentleUnlocked()) {
          result.blocked += 1;
          continue;
        }
      } else {
        if (roots.gentle.some((root) => isInsideRoot(root, candidate)) && !isGentleUnlocked()) {
          result.blocked += 1;
          continue;
        }
        if (![...roots.normal, ...roots.gentle].some((root) => isInsideRoot(root, candidate))) {
          throw new Error("This file is outside the configured library folders.");
        }
      }

      assertSameWork(
        keepPath,
        candidate,
        keepVideoId,
        keepStoredVideoId,
        storedVideoId(movie)
      );

      await removeFile(candidate);
      result.deleted += 1;

      if (movieId) {
        try {
          database.deleteMovie(movieId);
        } catch {
          // The file is gone, so the deletion is real. A stale row is hidden
          // by the library's missing-file filter and can be cleaned up later.
        }
      }
    } catch (error) {
      result.failed.push({
        path: candidate,
        error: error instanceof Error ? error.message : "The file could not be deleted."
      });
    }
  }

  return result;
}

/**
 * Finds duplicate rows already in the catalog, optionally limited to groups
 * containing one of `affectedIds` (the ids a batch relink/rename just changed).
 *
 * The same identity guard used by scan-time duplicates applies here: a video
 * code is trusted outright, otherwise both filename stems must be meaningful
 * and equal. Rows that merely share a path are reported in `samePathIds` so
 * the caller can remove the extra catalog row without unlinking the file that
 * the kept row still owns.
 */
export function findCatalogDuplicateGroups(
  database: CatalogDatabase,
  affectedIds: string[] = []
): CatalogDuplicateGroup[] {
  const affected = new Set(affectedIds.filter((id) => typeof id === "string" && id));
  const movies = database
    .listMovies({ includeGentle: true, query: "", limit: 99_999, offset: 0 })
    .filter((movie) => movie && typeof movie.id === "string" && typeof movie.sourcePath === "string" && movie.sourcePath);

  const buckets = new Map<string, typeof movies>();
  for (const movie of movies) {
    const code = extractVideoId(movie.videoId || "") ?? videoIdOf(movie.sourcePath);
    const title = code ? null : identityTitle(movie.sourcePath);
    const key = code ? `id:${code.toLowerCase()}` : title ? `title:${title}` : null;
    if (!key) continue;
    const bucket = buckets.get(key) ?? [];
    bucket.push(movie);
    buckets.set(key, bucket);
  }

  const groups: CatalogDuplicateGroup[] = [];
  for (const [key, bucket] of buckets) {
    if (bucket.length < 2) continue;
    if (affected.size && !bucket.some((movie) => affected.has(movie.id))) continue;

    const byPath = new Map<string, (typeof bucket)[number]>();
    const samePathIds: string[] = [];
    for (const movie of bucket) {
      const pathKey = comparisonKey(movie.sourcePath);
      const first = byPath.get(pathKey);
      if (first) samePathIds.push(movie.id);
      else byPath.set(pathKey, movie);
    }
    const unique = [...byPath.values()];
    if (unique.length < 2 && samePathIds.length === 0) continue;

    // When the batch touched one copy, keep an untouched one if possible.
    const preferred = unique.find((movie) => !affected.has(movie.id)) ?? unique[0];
    groups.push({
      key,
      videoId: extractVideoId(preferred.videoId || "") ?? videoIdOf(preferred.sourcePath),
      keepId: preferred.id,
      keepPath: preferred.sourcePath,
      deletePaths: unique.filter((movie) => movie !== preferred).map((movie) => movie.sourcePath),
      samePathIds: samePathIds.filter((id) => id !== preferred.id)
    });
  }
  return groups;
}
