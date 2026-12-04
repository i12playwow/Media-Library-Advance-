import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseClient } from "../database/database";
import {
  assertPathWithinRoot,
  buildTargetNfoPath,
  buildTargetSubtitlePath,
  buildTargetVideoPath,
  ensureLibraryTargetDirectory,
  writeMovieNfo
} from "./libraryLayout";
import type {
  LibraryMode,
  MovieRecord,
  SubtitleRecord
} from "../shared/contracts";
import { extractVideoId, extractVideoIdFromPath } from "../shared/videoId";
const { forFileSystem, fitPath } = require("./longPath.cjs") as {
  forFileSystem: (input: string) => string;
  fitPath: (input: string) => { path: string; shortened: boolean };
};

function normalizeRootList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return typeof value === "string" && value.trim() ? [value.trim()] : [];
  }

  return value.filter((root): root is string => typeof root === "string" && root.trim().length > 0);
}

export async function moveMovieToMode(
  database: DatabaseClient,
  movieId: string,
  targetMode: LibraryMode
): Promise<MovieRecord> {
  const movie = database.getMovie(movieId);
  if (!movie) {
    throw new Error("Movie not found.");
  }

  const roots = database.getRoots();
  const organizationSettings = database.getOrganizationSettings();
  const storageFolder = targetMode === "gentle" ? organizationSettings.gentleLibraryPath : organizationSettings.normalLibraryPath;
  const targetRoot = storageFolder?.trim() || normalizeRootList(roots[targetMode])[0];
  if (!targetRoot) {
    throw new Error(
      `Choose a storage folder for the ${targetMode} library in Settings before moving files.`
    );
  }

  const resolvedVideoId =
    movie.videoId ??
    extractVideoIdFromPath(movie.sourcePath);
  const actresses = movie.actresses;
  const targetDirectory = await ensureLibraryTargetDirectory(targetRoot, {
    libraryMode: targetMode,
    title: movie.title,
    year: movie.year,
    videoId: resolvedVideoId,
    actresses,
    modelName: null,
    resolveLongPath: true,
    organizationSettings
  });

  const targetVideoPath = fitPath(await ensureUniquePath(
    buildTargetVideoPath(targetDirectory, {
      libraryMode: targetMode,
      title: movie.title,
      year: movie.year,
      videoId: resolvedVideoId,
      actresses,
      modelName: null,
      resolveLongPath: true,
      organizationSettings
    }, path.extname(movie.sourcePath))
  )).path;
  assertPathWithinRoot(targetRoot, targetVideoPath);

  const targetNfoPath = assertPathWithinRoot(
    targetRoot,
    buildTargetNfoPath(targetDirectory, {
      libraryMode: targetMode,
      title: movie.title,
      year: movie.year,
      videoId: resolvedVideoId,
      actresses,
      modelName: null,
      resolveLongPath: true,
      organizationSettings
    })
  );
  const reservedPaths = new Set<string>();
  const movedFiles: Array<{ sourcePath: string; targetPath: string }> = [];
  const targetSubtitles: SubtitleRecord[] = [];

  for (const subtitle of movie.subtitles) {
    const targetSubtitlePath = fitPath(await ensureUniquePath(
      buildTargetSubtitlePath({
        directory: targetDirectory,
        title: movie.title,
        year: movie.year,
        videoId: resolvedVideoId,
        actresses,
        modelName: null,
        language: subtitle.language,
        extension: path.extname(subtitle.path),
        subtitleCount: movie.subtitles.length,
        resolveLongPath: true,
        organizationSettings
      }),
      reservedPaths
    )).path;
    assertPathWithinRoot(targetRoot, targetSubtitlePath);
    targetSubtitles.push({
      ...subtitle,
      path: targetSubtitlePath
    });
  }

  let previousNfo: Buffer | null = null;
  try {
    previousNfo = await fs.readFile(targetNfoPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  try {
    try {
      await moveFile(movie.sourcePath, targetVideoPath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const hint =
        code === "EPERM" || code === "EACCES"
          ? " — file may be read-only or open in another app"
          : code === "ENOSPC"
          ? " — destination disk is full"
          : code
          ? ` [${code}]`
          : "";
      throw new Error(`Cannot move "${path.basename(movie.sourcePath)}"${hint}`, {
        cause: error
      });
    }
    movedFiles.push({ sourcePath: movie.sourcePath, targetPath: targetVideoPath });
    for (let index = 0; index < movie.subtitles.length; index += 1) {
      const subtitle = movie.subtitles[index];
      const targetSubtitle = targetSubtitles[index];
      await moveFile(subtitle.path, targetSubtitle.path);
      movedFiles.push({ sourcePath: subtitle.path, targetPath: targetSubtitle.path });
    }

    await writeMovieNfo({
      directory: targetDirectory,
      libraryMode: targetMode,
      title: movie.title,
      year: movie.year,
      videoId: resolvedVideoId,
      actresses,
      modelName: null,
      sourcePath: targetVideoPath,
      organizationSettings
    });

    database.updateMovieAndSubtitles({
      id: movie.id,
      title: movie.title,
      year: movie.year,
      videoId: resolvedVideoId,
      sourcePath: targetVideoPath,
      folderPath: targetDirectory,
      libraryMode: targetMode,
      resolution: movie.resolution,
      posterUrl: movie.posterUrl,
      posterSource: movie.posterSource,
      actresses,
      keywords: movie.keywords
    }, targetSubtitles);
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const moved of movedFiles.reverse()) {
      try {
        await moveFile(moved.targetPath, moved.sourcePath);
      } catch (rollbackError) {
        rollbackErrors.push(`${moved.targetPath}: ${getErrorMessage(rollbackError)}`);
      }
    }

    try {
      if (previousNfo) {
        await fs.writeFile(targetNfoPath, previousNfo);
      } else {
        await fs.rm(targetNfoPath, { force: true });
      }
    } catch (rollbackError) {
      rollbackErrors.push(`${targetNfoPath}: ${getErrorMessage(rollbackError)}`);
    }

    if (rollbackErrors.length > 0) {
      throw new Error(
        `Move failed (${getErrorMessage(error)}) and rollback was incomplete: ${rollbackErrors.join("; ")}`,
        { cause: error }
      );
    }
    throw error;
  }

  await cleanupDirectory(path.dirname(movie.sourcePath)).catch(() => undefined);

  return database.getMovie(movie.id) ?? {
    ...movie,
    sourcePath: targetVideoPath,
    folderPath: targetDirectory,
    libraryMode: targetMode,
    videoId: resolvedVideoId,
    subtitles: targetSubtitles
  };
}

async function ensureUniquePath(
  initialPath: string,
  reservedPaths = new Set<string>()
): Promise<string> {
  const extension = path.extname(initialPath);
  const stem = path.basename(initialPath, extension);
  const directory = path.dirname(initialPath);
  const normalize = (candidate: string) =>
    process.platform === "win32" ? candidate.toLowerCase() : candidate;
  let candidate = initialPath;
  let index = 1;

  while (await exists(candidate) || reservedPaths.has(normalize(candidate))) {
    candidate = path.join(directory, `${stem} (${index})${extension}`);
    index += 1;
  }

  reservedPaths.add(normalize(candidate));
  return candidate;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Refuses a move whose destination is already occupied by a different file.
 *
 * `fs.rename` replaces an existing target silently — on Windows and POSIX
 * alike — so a destination computed before something else appeared there would
 * be destroyed without a word. Every current caller passes a path it has
 * already uniquified, so this changes nothing today; it exists so a future
 * caller cannot inherit the silent overwrite.
 *
 * Renaming onto the same entry is allowed: a case-only rename on Windows, or a
 * second path to the same file, has nothing to lose.
 */
async function assertMoveTargetFree(sourcePath: string, targetPath: string): Promise<void> {
  const sameEntry =
    process.platform === "win32"
      ? sourcePath.toLowerCase() === targetPath.toLowerCase()
      : sourcePath === targetPath;
  if (sameEntry) return;

  let source;
  try {
    source = await fs.lstat(forFileSystem(sourcePath));
  } catch {
    return; // Missing source: let rename report the real error.
  }

  let target;
  try {
    target = await fs.lstat(forFileSystem(targetPath));
  } catch {
    return; // Nothing there — the normal case.
  }

  if (target.dev === source.dev && target.ino === source.ino) return; // Same file, other path.

  throw Object.assign(new Error(`A file already exists at "${targetPath}".`), { code: "EEXIST" });
}

/** Robust file move for Windows + cross-device scenarios.
 *  Handles: EXDEV (cross-drive), EPERM/EACCES (read-only attr / ACL),
 *  EBUSY (file locked — retries up to 5× with 300 ms back-off). */
export async function moveFile(sourcePath: string, targetPath: string): Promise<void> {
  const RETRIES = 5;
  const RETRY_DELAY_MS = 300;
  await assertMoveTargetFree(sourcePath, targetPath);
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
      try {
      // Extended paths on Windows so a deep folder does not fail the move.
      const src = forFileSystem(sourcePath);
      const dst = forFileSystem(targetPath);
      await fs.rename(src, dst);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;

      if ((code === "EBUSY" || code === "EPERM") && attempt < RETRIES) {
        await new Promise<void>((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
        continue;
      }

      if (code === "EXDEV" || code === "EPERM" || code === "EACCES") {
        const src = forFileSystem(sourcePath);
        const dst = forFileSystem(targetPath);
        await fs.copyFile(src, dst, fsConstants.COPYFILE_EXCL);
        await fs.chmod(src, 0o666).catch(() => undefined);
        try {
          await fs.unlink(src);
        } catch (unlinkError) {
          try {
            await fs.unlink(dst);
          } catch (cleanupError) {
            throw new Error(
              `Copied file remains at "${targetPath}" because the source could not be removed (${getErrorMessage(unlinkError)}) and the copy could not be cleaned up (${getErrorMessage(cleanupError)}).`,
              { cause: unlinkError }
            );
          }
          throw unlinkError;
        }
        return;
      }

      throw error;
    }
  }
}

async function cleanupDirectory(directory: string): Promise<void> {
  // Let the filesystem verify emptiness at deletion time. Another process may
  // have written into the source folder while the movie was moving.
  await fs.rmdir(directory);
}

async function exists(candidate: string): Promise<boolean> {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}
