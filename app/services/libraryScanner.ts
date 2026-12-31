const { isJavMoviePath }: { isJavMoviePath: (file: string) => boolean } = require("./javScanFilter.cjs");
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseClient } from "../database/database";
import { probeVideoFile, runFfmpeg } from "./ffmpegService";
import {
  enrichMoviePoster,
  enrichActressPhotos,
  resolveOnlineMovieMetadata,
  type OnlineMovieMetadata
} from "./metadataService";
import {
  buildTargetSubtitlePath,
  buildTargetVideoPath,
  ensureLibraryTargetDirectory,
  readNfoMetadata,
  savePosterToFolder,
  writeMovieNfo
} from "./libraryLayout";
import { moveFile } from "./fileService";
const { fitPath } = require("./longPath.cjs") as {
  fitPath: (input: string) => { path: string; shortened: boolean };
};
import { fetchSubtitleCatResults } from "./subtitleCat";
import type {
  DuplicateFile,
  DuplicateGroup,
  MetadataSettings,
  OnlineSubtitleResult,
  LibraryMode,
  LibraryRoots,
  OrganizationSettings,
  ScanAutomationOptions,
  ScanMode,
  ScanProgress,
  ScanRejectedFile,
  ScanSummary,
  SubtitleLanguagePreference,
  SubtitleRecord
} from "../shared/contracts";
import {
  SUBTITLE_EXTENSIONS,
  VIDEO_EXTENSIONS
} from "../shared/contracts";
import { extractVideoId, extractVideoIdFromPath } from "../shared/videoId";

interface ParsedMetadata {
  title: string;
  year: number | null;
  videoId: string | null;
  resolution: string;
  keywords: string[];
}

interface ScanCandidate {
  mode: LibraryMode;
  root: string;
  videoFile: string;
  parsed: ParsedMetadata;
  fileSize: number;
}

interface SubtitleCandidate {
  language: string;
  path: string;
}

interface ProcessingResult {
  videoPath: string;
  folderPath: string;
  subtitles: SubtitleCandidate[];
  warnings: string[];
  subtitleSearchLog: string | null;
}

interface DownloadedSubtitleResult {
  subtitle: SubtitleCandidate;
  matchedQuery: string;
}

type ValidationResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      status: ScanRejectedFile["status"];
      reason: string;
    };

export const MIN_VIDEO_DURATION_SECONDS = 10 * 60;

export const DEFAULT_SCAN_OPTIONS: ScanAutomationOptions = {
  importOnlyCompleteVideos: true,
  importBetterQuality: true,
  autoResolveDuplicates: true,
  fileAction: "move-rename",
  scanAllSubfolders: true,
  resolveLongPath: true,
  autoConvertToMp4: false,
  autoMatchSubtitle: true,
  autoDownloadSubtitleFromSubtitleCat: true,
  preferredSubtitleLanguage: "zh-hans",
  addToNormalModeLibrary: true,
  addToGentleModeLibrary: false,
  javOnly: true,
  autoMetadataRename: true,
  skipPortraitVideos: true
};

export interface CancelToken {
  cancelled: boolean;
}

export function createCancelToken(): CancelToken {
  return { cancelled: false };
}

export async function scanLibraries(
  database: DatabaseClient,
  rootsToScan: LibraryRoots = database.getRoots(),
  options?: {
    mode?: ScanMode;
    onProgress?: (progress: ScanProgress) => void;
    scanOptions?: Partial<ScanAutomationOptions>;
    cancelToken?: CancelToken;
  }
): Promise<ScanSummary> {
  const mode = options?.mode ?? "all";
  const onProgress = options?.onProgress;
  const cancelToken = options?.cancelToken;
  const scanOptions = {
    ...DEFAULT_SCAN_OPTIONS,
    ...options?.scanOptions
  };
  // The "rename" action renames files in place but does not move them, convert
  // them, resolve duplicates, or download subtitles — it only applies the
  // filename template to the current folder.
  if (scanOptions.fileAction === "rename") Object.assign(scanOptions, {
    autoConvertToMp4: false,
    autoResolveDuplicates: false, importBetterQuality: false, autoDownloadSubtitleFromSubtitleCat: false
  });
  const metadataSettings = database.getMetadataSettings();
  const organizationSettings = database.getOrganizationSettings();
  const importHistory = require("./scanImportHistory.cjs").createScanImportHistory(database, cancelToken);
  let skippedAlreadyScanned = 0;
  let imported = 0;
  let skipped = 0;
  let processedFiles = 0;
  const errors: string[] = [];
  const subtitleSearchLogs: string[] = [];
  const invalidFiles: ScanRejectedFile[] = [];
  const importedCandidateFiles = new Set<string>();
  const candidates: ScanCandidate[] = [];
  const discoveredPaths = new Set<string>();

  onProgress?.({
    stage: "preparing",
    mode,
    currentRoot: null,
    currentFile: null,
    processedFiles: 0,
    totalFiles: 0,
    imported: 0,
    skipped: 0,
    message: "Preparing media scan..."
  });

  for (const libraryMode of ["normal", "gentle"] as const) {
    for (const root of rootsToScan[libraryMode]) {
      onProgress?.({
        stage: "discovering",
        mode,
        currentRoot: root,
        currentFile: null,
        processedFiles: 0,
        totalFiles: 0,
        imported,
        skipped,
        message: `Finding media files in ${root}`
      });

      try {
        const videoFiles = await walkForVideos(root, scanOptions.scanAllSubfolders, (warning) => {
          errors.push(`${libraryMode}:${warning}`);
        });
        // Overlap independent disk reads with a bounded batch, and avoid
        // checking the same video again when saved roots overlap.
        for (let offset = 0; offset < videoFiles.length; offset += 16) {
          if (cancelToken?.cancelled) break;
          const batch = videoFiles.slice(offset, offset + 16).filter((videoFile) => {
            if (scanOptions.fileAction !== "rename" && scanOptions.javOnly !== false && !isJavMoviePath(videoFile)) { skipped++; return false; }
            const resolved = path.resolve(videoFile);
            const key = process.platform === "win32" ? resolved.toLowerCase() : resolved;
            if (discoveredPaths.has(key)) return false;
            discoveredPaths.add(key);
            return true;
          });
          const checks = await Promise.all(batch.map(async (file: string) => { if (scanOptions.fileAction !== "rename" && await importHistory.shouldSkip(file)) { skipped++; skippedAlreadyScanned++; return false; } return true; }));
          const eligibleBatch = batch.filter((_, index) => checks[index]);
          candidates.push(...await Promise.all(eligibleBatch.map(async (videoFile) => ({
            mode: libraryMode,
            root,
            videoFile,
            parsed: parseMetadata(path.basename(videoFile, path.extname(videoFile)), videoFile),
            fileSize: await getFileSize(videoFile)
          }))));
        }
      } catch (error) {
        skipped += 1;
        errors.push(`${libraryMode}:${root} - ${formatError(error)}`);
      }
    }
  }

  const totalFiles = candidates.length;
  if (totalFiles === 0) {
    importHistory.flush();
    onProgress?.({
      stage: "completed",
      mode,
      currentRoot: null,
      currentFile: null,
      processedFiles: 0,
      totalFiles: 0,
      imported,
      skipped,
      message: skippedAlreadyScanned ? `No new or changed movies to import. ${skippedAlreadyScanned} previously scanned movies skipped.` : "No media files were found in the selected folders."
    });

    return {
      discovered: 0,
      skippedAlreadyScanned,
      imported,
      skipped,
      errors,
      subtitleSearchLogs,
      invalidFiles,
      duplicateGroups: [],
      scannedRoots: rootsToScan,
      cancelled: false
    };
  }

  // Grouping for duplicate reporting is independent of "Prefer better quality".
  // When that option is off, every candidate is still imported, but duplicate
  // groups are still reported so they can be auto-resolved or reviewed.
  const groupedCandidates = scanOptions.fileAction === "rename" ? candidates.map(candidate => [candidate]) : buildProcessingGroups(candidates);
  const processingGroups = scanOptions.importBetterQuality || scanOptions.fileAction === "rename"
    ? groupedCandidates
    : candidates.map((candidate) => [candidate]);

  // Collect groups that have more than one file (duplicates) for user review
  const duplicateGroups: DuplicateGroup[] = groupedCandidates
    .filter((group) => group.length > 1)
    .map((group) => ({
      key: group[0].parsed.videoId
        ? `id:${normalizeForKey(group[0].parsed.videoId)}`
        : `title:${normalizeForKey(group[0].parsed.title)}`,
      videoId: group[0].parsed.videoId,
      title: group[0].parsed.title,
      files: group.map((c, i): DuplicateFile => ({
        path: c.videoFile,
        resolution: c.parsed.resolution,
        fileSize: c.fileSize,
        autoSelected: i === 0
      }))
    }));

  // Diagnostic: log duplicate groups and file details for verification
  if (duplicateGroups.length > 0) {
    for (const dg of duplicateGroups) {
      // eslint-disable-next-line no-console
      console.log(`[scanner] DuplicateGroup key=${dg.key} videoId=${dg.videoId} title=${dg.title}`);
      for (const f of dg.files) {
        // eslint-disable-next-line no-console
        console.log(`[scanner]  - ${f.path} size=${f.fileSize} res=${f.resolution} auto=${f.autoSelected}`);
      }
    }
  }

  // ── Bounded-concurrency processing pipeline ──────────────────────────
  // Groups run in parallel so the network-bound phases (online metadata,
  // subtitle search, poster download) overlap across movies instead of
  // running strictly one movie at a time. Each duplicate group still imports
  // only its best candidate, and candidates inside a group stay sequential.
  // The filesystem-mutating phase stays serialized via an async lock:
  // ensureUniquePath()'s exists-check is not atomic across concurrent tasks,
  // and two different groups can derive the same destination folder.
  const SCAN_CONCURRENCY = 4;
  let mutationChain: Promise<unknown> = Promise.resolve();
  function withMutationLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = mutationChain.then(fn, fn);
    mutationChain = run.catch(() => undefined);
    return run;
  }

  // Processes one candidate end-to-end. Returns true when the candidate was
  // imported, so the caller can skip the group's lower-quality duplicates.
  async function processCandidate(candidate: ScanCandidate): Promise<boolean> {
    // The complete-video check already probes dimensions. When that check is
    // turned off, still probe for orientation so the portrait filter works
    // independently of it.
    if (!scanOptions.importOnlyCompleteVideos) {
      try {
        const probe = await probeVideoFile(candidate.videoFile);
        if (probe.valid && scanOptions.skipPortraitVideos !== false && require("./portraitVideo.cjs").isPortrait(probe.width, probe.height)) {
          const reason = `Portrait video (${probe.width}x${probe.height}) — skipped`;
          skipped += 1;
          invalidFiles.push({ path: candidate.videoFile, reason, status: "portrait" });
          errors.push(`${candidate.mode}:${candidate.videoFile} - ${reason}`);
          processedFiles += 1;
          return false;
        }
        if (probe.valid && typeof probe.durationSeconds === "number" && probe.durationSeconds < MIN_VIDEO_DURATION_SECONDS) {
          const reason = `Video is shorter than 10 minutes (${Math.round(probe.durationSeconds || 0)}s) — skipped`;
          skipped += 1;
          invalidFiles.push({ path: candidate.videoFile, reason, status: "short" });
          errors.push(`${candidate.mode}:${candidate.videoFile} - ${reason}`);
          processedFiles += 1;
          return false;
        }
      } catch { /* an unreadable probe must never reject a video */ }
    }
    if (scanOptions.importOnlyCompleteVideos) {
      const validation = await validateCandidateBeforeImport(candidate.videoFile, scanOptions.skipPortraitVideos !== false);
      if (!validation.ok) {
        skipped += 1;
        invalidFiles.push({
          path: candidate.videoFile,
          reason: validation.reason,
          status: validation.status
        });
        errors.push(
          `${candidate.mode}:${candidate.videoFile} - ${validation.reason}`
        );
        processedFiles += 1;
        return false;
      }
    }

    try {
      if (scanOptions.fileAction === "rename") {
        const result = await withMutationLock(() => require("./renameOnlyScan.cjs").renameScanCandidate(database, candidate, {
          organizationSettings, resolveLongPath: scanOptions.resolveLongPath, buildTargetVideoPath, readNfoMetadata,
          findMatchingSubtitles: findMatchingSubtitleCandidates
        }) as Promise<{ id: string; path: string } | false>);
        if (result) { await importHistory.record(result.path, result.id); imported++; }
        else skipped++;
        processedFiles++;
        return Boolean(result);
      }
      // Online metadata, .nfo sidecar and subtitle search are independent of
      // each other, so they run concurrently — the subtitle search used to be
      // serialized behind the whole metadata scrape chain.
      const [onlineMetadata, nfoData, subtitles] = await Promise.all([
        resolveOnlineImportMetadata(
          candidate.mode,
          candidate.parsed.videoId,
          candidate.parsed.title,
          candidate.parsed.year,
          candidate.videoFile,
          metadataSettings
        ),
        // Read .nfo sidecar for metadata (actresses, title, etc.)
        readNfoMetadata(candidate.videoFile),
        scanOptions.autoMatchSubtitle
          ? findMatchingSubtitleCandidates(candidate.videoFile)
          : Promise.resolve([])
      ]);

      // Merge actress info: online > nfo > empty
      const resolvedVideoId = onlineMetadata?.videoId ?? candidate.parsed.videoId;
      const actresses = onlineMetadata?.actresses?.length
        ? onlineMetadata.actresses
        : nfoData.actresses?.length
          ? nfoData.actresses
          : [];

      // Fetch actress profile photos in background (best-effort)
      if (actresses.length > 0) {
        void enrichActressPhotos(database, actresses);
      }

      // When autoMetadataRename is on and we got online metadata with a title,
      // use that title for file/folder naming instead of the raw filename parse.
      // NFO title is used as a secondary fallback (local metadata).
      const metadataTitle = onlineMetadata?.resolvedTitle?.trim() || null;
      const nfoTitle = nfoData.title?.trim() || null;
      const useMetadataRename = scanOptions.autoMetadataRename !== false && scanOptions.fileAction === "move-rename";
      const resolvedTitle = useMetadataRename
        ? (metadataTitle || nfoTitle || candidate.parsed.title)
        : candidate.parsed.title;

      // Studio/series come from the NFO sidecar when present; the online
      // provider's maker name is the fallback so the tile field is not empty
      // for movies without a sidecar.
      const resolvedStudio = nfoData.studio?.trim() || onlineMetadata?.modelName?.trim() || null;
      const resolvedSeries = nfoData.series?.trim() || null;

      const processed = await withMutationLock(() =>
        applyProcessingOptions({
          libraryMode: candidate.mode,
          root: candidate.root,
          videoPath: candidate.videoFile,
          title: resolvedTitle,
          year: candidate.parsed.year ?? nfoData.year ?? null,
          videoId: resolvedVideoId ?? "",
          actresses,
          modelName: onlineMetadata?.modelName ?? nfoData.studio ?? null,
          subtitles,
          organizationSettings,
          scanOptions
        })
      );

        for (const warning of processed.warnings) {
          errors.push(`${candidate.mode}:${processed.videoPath} - ${warning}`);
        }
        if (processed.subtitleSearchLog) {
          subtitleSearchLogs.push(`${candidate.parsed.title} - ${processed.subtitleSearchLog}`);
        }

        const existingId = database.findMovieIdBySourcePath(processed.videoPath);
        const movieId = existingId ?? database.createMovieId(processed.videoPath);
        const subtitleRecords: SubtitleRecord[] = processed.subtitles.map((subtitle) => ({
          id: database.createSubtitleId(movieId, subtitle.path),
          language: subtitle.language,
          path: subtitle.path
        }));

        database.upsertMovie({
          id: movieId,
          title: resolvedTitle,
          year: candidate.parsed.year,
          videoId: resolvedVideoId,
          sourcePath: processed.videoPath,
          folderPath: processed.folderPath,
          libraryMode: candidate.mode,
          resolution: candidate.parsed.resolution,
          posterUrl: onlineMetadata?.posterUrl ?? null,
          posterSource: onlineMetadata?.posterUrl ? onlineMetadata.source : "none",
          actresses,
          keywords: candidate.parsed.keywords,
          studio: resolvedStudio,
          series: resolvedSeries
        });
        database.replaceSubtitles(movieId, subtitleRecords);
                await importHistory.record(processed.videoPath, movieId);
                if (processed.videoPath !== candidate.videoFile) await importHistory.record(candidate.videoFile, movieId, processed.videoPath);
        imported += 1;

        try {
          await enrichMoviePoster(database, movieId, metadataSettings, {
            onProgress,
            progress: {
              stage: "processing",
              mode,
              currentRoot: candidate.root,
              currentFile: processed.videoPath,
              processedFiles,
              totalFiles,
              imported,
              skipped,
              message: `Fetching web poster for ${candidate.parsed.title}`
            }
          });
        } catch (error) {
          errors.push(`${candidate.mode}:${processed.videoPath} - ${formatError(error)}`);
        }

        // Save poster image file into the movie folder
        try {
          const posterMovie = database.getMovie(movieId);
          if ((scanOptions.fileAction === "move-rename" || scanOptions.fileAction === "move") && posterMovie?.posterUrl?.startsWith("http")) {
            await savePosterToFolder(processed.folderPath, posterMovie.posterUrl);
          }
        } catch {
          // Best-effort — ignore poster save failures
        }
        return true;
      } catch (error) {
        skipped += 1;
        errors.push(`${candidate.mode}:${candidate.videoFile} - ${formatError(error)}`);
        return false;
      } finally {
        processedFiles += 1;
      }
  }

  let nextGroupIndex = 0;
  async function processGroupsWorker(): Promise<void> {
    while (!cancelToken?.cancelled) {
      const index = nextGroupIndex;
      nextGroupIndex += 1;
      const group = processingGroups[index];
      if (!group) return;

      let importedFromGroup = false;
      for (const candidate of group) {
        if (cancelToken?.cancelled) break;
        onProgress?.({
          stage: "processing",
          mode,
          currentRoot: candidate.root,
          currentFile: candidate.videoFile,
          processedFiles,
          totalFiles,
          imported,
          skipped,
          message: `Processing ${processedFiles + 1} of ${totalFiles}`
        });

        if (importedFromGroup) {
          skipped += 1;
          errors.push(
            `${candidate.mode}:${candidate.videoFile} - Skipped lower-quality duplicate.`
          );
          processedFiles += 1;
          continue;
        }

        const wasImported = await processCandidate(candidate);
        if (wasImported) {
          importedCandidateFiles.add(candidate.videoFile);
          importedFromGroup = scanOptions.importBetterQuality;
        }
      }
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(SCAN_CONCURRENCY, processingGroups.length) },
      () => processGroupsWorker()
    )
  );

  // The best candidate can fail validation (short, portrait, corrupt) and a
  // lower-ranked copy can be imported instead. Keep the copy that was actually
  // imported selected so auto-resolve never deletes it.
  for (let index = duplicateGroups.length - 1; index >= 0; index -= 1) {
    const group = duplicateGroups[index];
    const keepIndex = group.files.findIndex((file) => importedCandidateFiles.has(file.path));
    if (keepIndex === -1) {
      duplicateGroups.splice(index, 1);
      continue;
    }
    if (keepIndex > 0) {
      const [keep] = group.files.splice(keepIndex, 1);
      group.files.unshift(keep);
    }
    group.files = group.files.map((file, position) => ({ ...file, autoSelected: position === 0 }));
  }

  const wasCancelled = Boolean(cancelToken?.cancelled);

  onProgress?.({
    stage: wasCancelled ? "cancelled" : "completed",
    mode,
    currentRoot: null,
    currentFile: null,
    processedFiles,
    totalFiles,
    imported,
    skipped,
    message: wasCancelled
      ? `Scan stopped after ${processedFiles} files. Imported ${imported}.`
      : `Processed ${processedFiles} files.`
  });

  importHistory.flush();
  return {
    discovered: totalFiles,
    skippedAlreadyScanned,
    imported,
    skipped,
    errors,
    subtitleSearchLogs,
    invalidFiles,
    duplicateGroups,
    scannedRoots: rootsToScan,
    cancelled: wasCancelled
  };
}

async function walkForVideos(
  root: string,
  recursive: boolean,
  onWarning?: (warning: string) => void
): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(root, {
      withFileTypes: true
    });
  } catch (error) {
    onWarning?.(`${root} - ${formatError(error)}`);
    return [];
  }
  const videoFiles: string[] = [];
  const childDirectories: string[] = [];

  for (const entry of entries) {
    const resolved = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (recursive) childDirectories.push(resolved);
      continue;
    }

    if (VIDEO_EXTENSIONS.includes(path.extname(entry.name).toLowerCase())) {
      videoFiles.push(resolved);
    }
  }

  // Sibling folders are independent reads. Keep the fan-out small so a large
  // library does not open hundreds of directory handles at once.
  const WALK_CONCURRENCY = 8;
  for (let offset = 0; offset < childDirectories.length; offset += WALK_CONCURRENCY) {
    const nested = await Promise.all(
      childDirectories.slice(offset, offset + WALK_CONCURRENCY).map((directory) => walkForVideos(directory, true, onWarning))
    );
    for (const files of nested) videoFiles.push(...files);
  }

  return videoFiles;
}

async function findMatchingSubtitleCandidates(
  videoPath: string
): Promise<SubtitleCandidate[]> {
  const directory = path.dirname(videoPath);
  const basename = path
    .basename(videoPath, path.extname(videoPath))
    .toLowerCase();
  const entries = await fs.readdir(directory, {
    withFileTypes: true
  });

  return entries
    .filter((entry) => entry.isFile())
    .filter((entry) =>
      SUBTITLE_EXTENSIONS.includes(path.extname(entry.name).toLowerCase())
    )
    .filter((entry) => {
      const subBasename = path.basename(entry.name, path.extname(entry.name)).toLowerCase();
      // Match if subtitle name starts with video name (exact/extended subtitles)
      // OR video name starts with subtitle name (short subtitle like "IPX-787.srt" for "IPX-787 Full Title.mp4")
      return subBasename.startsWith(basename) || basename.startsWith(subBasename);
    })
    .map((entry) => ({
      language: extractSubtitleLanguage(entry.name),
      path: path.join(directory, entry.name)
    }));
}

async function applyProcessingOptions(params: {
  libraryMode: LibraryMode;
  root: string;
  videoPath: string;
  title: string;
  year: number | null;
  videoId: string | null;
  actresses: string[];
  modelName: string | null;
  subtitles: SubtitleCandidate[];
  organizationSettings: OrganizationSettings;
  scanOptions: ScanAutomationOptions;
}): Promise<ProcessingResult> {
  const warnings: string[] = [];
  let currentVideoPath = params.videoPath;
  let currentFolderPath = path.dirname(currentVideoPath);
  let currentSubtitles = [...params.subtitles];
  let subtitleSearchLog: string | null = null;
  const originalVideoDirectory = path.dirname(params.videoPath);
  const workspaceRoot =
    params.libraryMode === "gentle"
      ? params.organizationSettings.gentleLibraryPath
      : params.organizationSettings.normalLibraryPath;
  const targetRoot = (workspaceRoot ?? "").trim() || params.root;
  // Organized placement (move into structured library folders) happens for
  // both "move" and "move-rename" actions. The difference is whether the
  // video file is also renamed using the filename template:
  //   - "move"        → move to library folder, keep original filename
  //   - "move-rename" → move to library folder, rename using template
  // In-place and rename-only actions skip this block entirely.
  const needsOrganizedPlacement = params.scanOptions.fileAction === "move" || params.scanOptions.fileAction === "move-rename";
  const needsTemplateRename = params.scanOptions.fileAction === "move-rename";

  if (
    params.scanOptions.autoConvertToMp4 &&
    path.extname(currentVideoPath).toLowerCase() !== ".mp4"
  ) {
    const convertDirectory = needsOrganizedPlacement
      ? await ensureLibraryTargetDirectory(targetRoot, {
          libraryMode: params.libraryMode,
          title: params.title,
          year: params.year,
          videoId: params.videoId,
          actresses: params.actresses,
          modelName: params.modelName,
          resolveLongPath: params.scanOptions.resolveLongPath,
          organizationSettings: params.organizationSettings
        })
      : currentFolderPath;

    const targetMp4Path = await ensureUniquePath(
      needsTemplateRename
        ? buildTargetVideoPath(convertDirectory, {
            libraryMode: params.libraryMode,
            title: params.title,
            year: params.year,
            videoId: params.videoId ?? "",
            actresses: params.actresses,
            modelName: params.modelName,
            resolveLongPath: params.scanOptions.resolveLongPath,
            organizationSettings: params.organizationSettings
          }, ".mp4")
        : path.join(convertDirectory, path.basename(currentVideoPath, path.extname(currentVideoPath)) + ".mp4")
    );

    try {
      await convertVideoToMp4(currentVideoPath, targetMp4Path);
      currentVideoPath = targetMp4Path;
      currentFolderPath = path.dirname(currentVideoPath);
    } catch (error) {
      throw new Error(`MP4 conversion failed; video was not imported: ${formatError(error)}`);
    }
  }

  if (needsOrganizedPlacement) {
    try {
      const targetDirectory = await ensureLibraryTargetDirectory(targetRoot, {
        libraryMode: params.libraryMode,
        title: params.title,
        year: params.year,
        videoId: params.videoId ?? "",
        actresses: params.actresses,
        modelName: params.modelName,
        resolveLongPath: params.scanOptions.resolveLongPath,
        organizationSettings: params.organizationSettings
      });
      const targetVideoPath = fitPath(await ensureUniquePath(
        needsTemplateRename
          ? buildTargetVideoPath(targetDirectory, {
              libraryMode: params.libraryMode,
              title: params.title,
              year: params.year,
              videoId: params.videoId,
              actresses: params.actresses,
              modelName: params.modelName,
              resolveLongPath: params.scanOptions.resolveLongPath,
              organizationSettings: params.organizationSettings
            }, path.extname(currentVideoPath))
          : path.join(targetDirectory, path.basename(currentVideoPath))
      )).path;

      if (path.resolve(targetVideoPath) !== path.resolve(currentVideoPath)) {
        await moveFile(currentVideoPath, targetVideoPath);
      }
      currentVideoPath = targetVideoPath;
      currentFolderPath = targetDirectory;
    } catch (error) {
      warnings.push(`Move/Rename failed: ${formatError(error)}`);
    }
  }

  if (currentSubtitles.length > 0 && needsOrganizedPlacement) {
    const movedSubtitles: SubtitleCandidate[] = [];

    for (const subtitle of currentSubtitles) {
      try {
        const extension = path.extname(subtitle.path);
        const targetSubtitlePath = fitPath(await ensureUniquePath(
          needsTemplateRename
            ? buildTargetSubtitlePath({
                directory: currentFolderPath,
                title: params.title,
                year: params.year,
                videoId: params.videoId,
                actresses: params.actresses,
                modelName: params.modelName,
                language: subtitle.language,
                extension,
                subtitleCount: currentSubtitles.length,
                resolveLongPath: params.scanOptions.resolveLongPath,
                organizationSettings: params.organizationSettings
              })
            : path.join(currentFolderPath, path.basename(subtitle.path))
        )).path;

        if (path.resolve(targetSubtitlePath) !== path.resolve(subtitle.path)) {
          await moveFile(subtitle.path, targetSubtitlePath);
        }

        movedSubtitles.push({
          ...subtitle,
          path: targetSubtitlePath
        });
      } catch (error) {
        warnings.push(`Subtitle move failed: ${formatError(error)}`);
        movedSubtitles.push(subtitle);
      }
    }

    currentSubtitles = movedSubtitles;
  }

  // Fetch from SubtitleCat when no local subtitle was matched. Runs in both
  // placement modes: organized scans name the file from the library template,
  // in-place scans name it after the video file so the next rescan's
  // auto-match finds it instead of downloading again.
  // Works with or without a video ID — the title is used as a fallback query.
  if (
    params.scanOptions.autoDownloadSubtitleFromSubtitleCat &&
    (params.videoId || params.title.trim().length >= 3) &&
    currentSubtitles.length === 0
  ) {
    try {
      const downloadedSubtitle = await downloadBestSubtitleFromSubtitleCat({
        directory: currentFolderPath,
        title: params.title,
        year: params.year,
        videoId: params.videoId ?? "",
        actresses: params.actresses,
        modelName: params.modelName,
        preferredLanguage: params.scanOptions.preferredSubtitleLanguage,
        resolveLongPath: params.scanOptions.resolveLongPath,
        organizationSettings: params.organizationSettings,
        inPlaceVideoPath: needsOrganizedPlacement ? null : currentVideoPath
      });
      if (downloadedSubtitle && downloadedSubtitle.subtitle) {
        currentSubtitles.push(downloadedSubtitle.subtitle);
        subtitleSearchLog = downloadedSubtitle.matchedQuery === params.videoId
          ? `SubtitleCat matched using video ID "${downloadedSubtitle.matchedQuery}".`
          : `SubtitleCat matched using fallback query "${downloadedSubtitle.matchedQuery}".`;
      }
    } catch (e) {
      // Ignore subtitle download errors
    }
  }

  // Write .nfo sidecar only for organized placements — in-place scans must
  // not drop template-named sidecar files into untouched source folders.
  if (needsOrganizedPlacement) {
    try {
      await writeMovieNfo({
      directory: currentFolderPath,
      libraryMode: params.libraryMode,
      title: params.title,
      year: params.year,
      videoId: params.videoId,
      actresses: params.actresses,
      modelName: params.modelName,
      sourcePath: currentVideoPath,
        organizationSettings: params.organizationSettings
      });
    } catch (error) {
      warnings.push(`NFO write failed: ${formatError(error)}`);
    }
  }

  if (needsOrganizedPlacement) {
    await cleanupDirectory(originalVideoDirectory);
    for (const subtitle of params.subtitles) {
      await cleanupDirectory(path.dirname(subtitle.path));
    }
  }

  return {
    videoPath: currentVideoPath,
    folderPath: currentFolderPath,
    subtitles: currentSubtitles,
    warnings,
    subtitleSearchLog
  };
}

async function convertVideoToMp4(sourcePath: string, targetPath: string): Promise<void> {
 await require("./videoImport.cjs").convertVideoToMp4(sourcePath, targetPath);
}

async function downloadBestSubtitleFromSubtitleCat(params: {
  directory: string;
  title: string;
  year: number | null;
  videoId: string;
  actresses: string[];
  modelName: string | null;
  preferredLanguage: SubtitleLanguagePreference;
  resolveLongPath: boolean;
  organizationSettings: OrganizationSettings;
  /** When set, the subtitle is written next to this video and named after it
   *  (the in-place, no-move scan mode) instead of being placed by the
   *  organization template. */
  inPlaceVideoPath: string | null;
}): Promise<DownloadedSubtitleResult | null> {
  const searchQueries = buildSubtitleSearchQueries(params.videoId, params.title);
  const { query: matchedQuery, results } = await fetchSubtitleCatResultsForQueries(searchQueries);
  if (!matchedQuery || results.length === 0) {
    return null;
  }

  const preferred =
    results.find((result) => matchesPreferredSubtitleLanguage(result, params.preferredLanguage)) ??
    results.find((result) => matchesPreferredSubtitleLanguage(result, "en")) ??
    results[0];
  const content = await downloadSubtitleContent(preferred.downloadUrl);
  if (!content) {
    return null;
  }

  const targetSubtitlePath = params.inPlaceVideoPath
    ? await ensureUniquePath(
        path.join(
          path.dirname(params.inPlaceVideoPath),
          `${path.basename(
            params.inPlaceVideoPath,
            path.extname(params.inPlaceVideoPath)
          )}.srt`
        )
      )
    : await ensureUniquePath(
        buildTargetSubtitlePath({
          directory: params.directory,
          title: params.title,
          year: params.year,
          videoId: params.videoId,
          actresses: params.actresses,
          modelName: params.modelName,
          language: preferred.languageCode || "und",
          extension: ".srt",
          subtitleCount: 1,
          resolveLongPath: params.resolveLongPath,
          organizationSettings: params.organizationSettings
        })
      );

  await fs.writeFile(targetSubtitlePath, content, "utf8");

  return {
    subtitle: {
      language: (preferred.languageCode || "und").toUpperCase(),
      path: targetSubtitlePath
    },
    matchedQuery
  };
}

async function fetchSubtitleCatResultsForQueries(
  queries: string[]
): Promise<{ query: string | null; results: OnlineSubtitleResult[] }> {
  for (const query of queries) {
    const results = await fetchSubtitleCatResults(query);
    if (results.length > 0) {
      return { query, results };
    }
  }

  return { query: null, results: [] };
}

function buildSubtitleSearchQueries(videoId: string, title: string): string[] {
  const cleanedTitle = title
    .replace(/[._]+/g, " ")
    .replace(/\b(19\d{2}|20\d{2})\b/g, " ")
    .replace(/\b(2160p|1080p|720p|480p|4k|bluray|webrip|x264|x265|aac|h264)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return Array.from(
    new Set(
      [videoId, cleanedTitle, title]
        .map((value) => value.trim())
        .filter((value) => value.length >= 3)
    )
  );
}

// SubtitleCat scraping lives in ./subtitleCat (shared with main.ts's manual
// player search). The scanner previously kept its own copy of the old
// `/sub/*.srt` direct-link parser here, which found nothing after SubtitleCat
// moved to per-subtitle detail pages — errors were swallowed, so the
// auto-download just silently did nothing.

async function downloadSubtitleContent(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
      }
    });
    if (!response.ok) {
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}

function matchesPreferredSubtitleLanguage(
  result: OnlineSubtitleResult,
  preferredLanguage: SubtitleLanguagePreference
): boolean {
  const language = result.language.toLowerCase();
  const code = result.languageCode.toLowerCase();

  if (preferredLanguage === "zh-hans") {
    return code === "zh" || language.includes("simplified") || language.includes("chinese simplified");
  }

  if (preferredLanguage === "zh-hant") {
    return code === "zh" || language.includes("traditional") || language.includes("chinese traditional");
  }

  if (preferredLanguage === "zh") {
    return code === "zh" || language.includes("chinese");
  }

  return code === preferredLanguage || language.includes(expandLanguageLabel(preferredLanguage));
}

function expandLanguageLabel(preferredLanguage: SubtitleLanguagePreference): string {
  switch (preferredLanguage) {
    case "en":
      return "english";
    case "ja":
      return "japanese";
    case "ko":
      return "korean";
    case "fr":
      return "french";
    case "es":
      return "spanish";
    case "de":
      return "german";
    case "pt":
      return "portuguese";
    case "th":
      return "thai";
    case "vi":
      return "vietnamese";
    case "id":
      return "indonesian";
    case "ar":
      return "arabic";
    case "ru":
      return "russian";
    case "it":
      return "italian";
    case "zh-hans":
      return "simplified";
    case "zh-hant":
      return "traditional";
    case "zh":
      return "chinese";
    default:
      return preferredLanguage;
  }
}

function buildProcessingGroups(
  candidates: ScanCandidate[]
): ScanCandidate[][] {
  const groupedCandidates = new Map<string, ScanCandidate[]>();

  for (const candidate of candidates) {
    const key = candidate.parsed.videoId
      ? `id:${normalizeForKey(candidate.parsed.videoId)}`
      : `${normalizeForKey(candidate.parsed.title)}:${candidate.parsed.year ?? "unknown"}`;
    const current = groupedCandidates.get(key) ?? [];
    current.push(candidate);
    groupedCandidates.set(key, current);
  }

  return Array.from(groupedCandidates.values()).map((group) =>
    [...group].sort((left, right) => compareCandidateQuality(right, left))
  );
}

function compareCandidateQuality(left: ScanCandidate, right: ScanCandidate): number {
  // Primary preference: larger file size
  const sizeDiff = left.fileSize - right.fileSize;
  if (sizeDiff !== 0) return sizeDiff;

  // Secondary preference: prefer base name (no A/B suffix) over suffixed variants
  const leftStem = path.basename(left.videoFile, path.extname(left.videoFile));
  const rightStem = path.basename(right.videoFile, path.extname(right.videoFile));
  const leftSuffixMatch = leftStem.match(/[- _]([A-Za-z])$/);
  const rightSuffixMatch = rightStem.match(/[- _]([A-Za-z])$/);
  const leftSuffix = leftSuffixMatch ? leftSuffixMatch[1].toUpperCase() : null;
  const rightSuffix = rightSuffixMatch ? rightSuffixMatch[1].toUpperCase() : null;

  if (leftSuffix && !rightSuffix) return -1; // right is base -> prefer right
  if (!leftSuffix && rightSuffix) return 1;  // left is base -> prefer left

  // If both have single-letter suffixes, prefer A over B
  if (leftSuffix && rightSuffix && leftSuffix !== rightSuffix) {
    if (leftSuffix === "A" && rightSuffix === "B") return 1;
    if (leftSuffix === "B" && rightSuffix === "A") return -1;
  }

  // Fallback to resolution score
  const leftResolution = resolutionScore(left.parsed.resolution);
  const rightResolution = resolutionScore(right.parsed.resolution);
  if (leftResolution !== rightResolution) return leftResolution - rightResolution;

  return 0;
}

function resolutionScore(resolution: string): number {
  switch (resolution.toUpperCase()) {
    case "4K":
    case "2160P":
      return 4;
    case "1080P":
      return 3;
    case "720P":
      return 2;
    case "480P":
      return 1;
    default:
      return 0;
  }
}

function normalizeForKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

async function validateCandidateBeforeImport(filePath: string, skipPortrait = false): Promise<ValidationResult> {
 return require("./videoImport.cjs").validateCompleteVideo(filePath, {
   skipPortrait,
   minDurationSeconds: MIN_VIDEO_DURATION_SECONDS
 });
}

async function ensureFileIsStable(filePath: string): Promise<ValidationResult> {
  try {
    const firstStats = await fs.stat(filePath);
    if (firstStats.size <= 0) {
      return {
        ok: false,
        status: "invalid",
        reason: "File is empty."
      };
    }

    await delay(1000);

    const secondStats = await fs.stat(filePath);
    if (secondStats.size <= 0) {
      return {
        ok: false,
        status: "invalid",
        reason: "File became empty during validation."
      };
    }

    if (
      firstStats.size !== secondStats.size ||
      Math.trunc(firstStats.mtimeMs) !== Math.trunc(secondStats.mtimeMs)
    ) {
      return {
        ok: false,
        status: "incomplete",
        reason: "File is still changing on disk and looks like an unfinished download."
      };
    }
  } catch (error) {
    return {
      ok: false,
      status: "invalid",
      reason: `File could not be read during validation: ${formatError(error)}`
    };
  }

  return {
    ok: true
  };
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function getFileSize(filePath: string): Promise<number> {
  try {
    const stats = await fs.stat(filePath);
    return stats.size;
  } catch {
    return 0;
  }
}

export function extractSubtitleLanguage(filename: string): string {
  const stem = path.basename(filename, path.extname(filename));
  const segments = stem.split(".");
  const candidate = segments[segments.length - 1];

  if (candidate.length >= 2 && candidate.length <= 5) {
    return candidate.toUpperCase();
  }

  return "UND";
}

const GENERIC_FILENAME = /^(?:movie|video|film|main|feature)(?:[\s._-]*\d+)?$/i;
const RELEASE_FOLDER_TAG = /\b(?:2160p|1080p|720p|480p|4k|bluray|bdrip|brrip|webrip|web[- ]?dl|hdtv|dvdrip|hdrip|x264|x265|h264|h265|hevc|avc|remux|xvid|divx|multi|vostfr|subfrench|truefrench|french|german|spanish|italian|portuguese|dutch|swedish|danish|norwegian|finnish|polish|russian|european)\b/i;

/** True for `Title (2001)` / `Title.2001.1080p.BluRay` folder names. */
function isReleaseFolderName(name: string): boolean {
  return (
    (/\b(19\d{2}|20\d{2})\b/.test(name) && RELEASE_FOLDER_TAG.test(name)) ||
    /^.*?[\s._-]*[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]/.test(name)
  );
}

function parseMetadata(stem: string, filePath?: string): ParsedMetadata {
  // A generic filename (`movie.mkv`) inside a release-named folder takes its
  // title and year from the folder.
  const folderName = filePath ? path.basename(path.dirname(filePath)) : "";
  const sourceStem =
    GENERIC_FILENAME.test(stem.trim()) && folderName && isReleaseFolderName(folderName)
      ? folderName
      : stem;
  const normalized = sourceStem.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
  const withoutDuplicateMarkers = normalized
    .replace(/\((?:\d+)\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Mainstream / European release names carry a year plus quality/language
  // tags and a release-group suffix (`Movie.2011.1080p.BluRay.x264-GROUP`).
  // Remove the group suffix before the title is built so it is not searched.
  const isReleaseName =
    /\b(19\d{2}|20\d{2})\b/.test(withoutDuplicateMarkers) &&
    /\b(?:2160p|1080p|720p|480p|4k|bluray|bdrip|brrip|webrip|web[- ]?dl|hdtv|dvdrip|hdrip|x264|x265|h264|h265|hevc|avc|remux|xvid|divx|multi|vostfr|subfrench|truefrench|french|german|spanish|italian|portuguese|dutch|swedish|danish|norwegian|finnish|polish|russian|european)\b/i.test(withoutDuplicateMarkers);
  // Do not treat a quality tag at the end (`WEB-DL`, `1080p`) as a group name.
  const releaseTokenPattern =
    /^(?:2160p|1080p|720p|480p|4k|bluray|bdrip|brrip|webrip|web[- ]?dl|web|hdtv|dvdrip|hdrip|x264|x265|h264|h265|hevc|avc|remux|xvid|divx|aac|ac3|eac3|dts|dts-hd|ddp|truehd|atmos|hdr10?|10bit|multi|dual|dl|subbed|dubbed|vostfr|subfrench|truefrench|french|german|spanish|italian|portuguese|dutch|swedish|danish|norwegian|finnish|polish|russian|european|proper|repack|extended|unrated)$/i;
  const withoutReleaseGroup = isReleaseName
    ? withoutDuplicateMarkers.replace(/[- ]([A-Za-z0-9]{2,20})$/, (match, token) =>
        releaseTokenPattern.test(token) ? match : ""
      )
    : withoutDuplicateMarkers;
  // Prefer the filename, then walk up the path: libraries frequently store an
  // opaque filename (`001011`) inside a folder that carries the real code
  // (`snos-382-uncensored-leak`), and ignoring the folder leaves the movie
  // unidentifiable even though its code is right there.
  const videoId =
    extractVideoId(withoutDuplicateMarkers) ??
    (filePath ? extractVideoIdFromPath(filePath) : null);
  const yearMatches = Array.from(normalized.matchAll(/\b(19\d{2}|20\d{2})\b/g));
  // Release names put the release year after the title. If the title itself
  // has a year (`Blade Runner 2049 2017 1080p`), the last year is the release year.
  const yearMatch = isReleaseName
    ? yearMatches[yearMatches.length - 1]
    : yearMatches[0];
  const resolutionMatch = normalized.match(/\b(2160p|1080p|720p|480p|4k)\b/i);

  let title = (isReleaseName
    ? withoutReleaseGroup.replace(/\b(19\d{2}|20\d{2})\b(?=(?:(?!\b(?:19\d{2}|20\d{2})\b)[\s\S])*$)/, "")
    : withoutReleaseGroup.replace(/\b(19\d{2}|20\d{2})\b/, "")
  )
    .replace(
      /\b(2160p|1080p|720p|480p|4k|bluray|bdrip|brrip|webrip|web[- ]?dl|web|hdtv|dvdrip|hdrip|x264|x265|h264|h265|hevc|avc|remux|xvid|divx|aac|ac3|eac3|dts|dts-hd|ddp|truehd|atmos|hdr10?|10bit|multi|dual|dl|subbed|dubbed|vostfr|truefrench|subfrench|french|german|spanish|italian|portuguese|dutch|swedish|danish|norwegian|finnish|polish|russian|european|proper|repack|extended|unrated)\b/gi,
      ""
    )
    .replace(/\b\d{5,8}(?=\s+[A-Z]{2,10}[- ]?\d{2,6}\b)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  if (videoId) {
    title = title
      .replace(new RegExp(`\\b${videoId.replace(/-/g, "[- ]?")}\\b`, "i"), " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const cleanedTitle = title || normalized;
  const keywords = Array.from(
    new Set(
      [videoId, ...cleanedTitle.split(" ")]
        .filter((token): token is string => Boolean(token))
        .map((token) => token.trim())
        .filter((token) => token.length > 2)
    )
  )
    .slice(0, 8);

  return {
    title: title || videoId || cleanedTitle,
    year: yearMatch ? Number(yearMatch[1]) : null,
    videoId,
    resolution: resolutionMatch ? resolutionMatch[1].toUpperCase() : "Unknown",
    keywords
  };
}

async function resolveOnlineImportMetadata(
  mode: LibraryMode,
  videoId: string | null,
  title: string,
  year: number | null,
  sourcePath: string,
  metadataSettings: MetadataSettings
): Promise<OnlineMovieMetadata | null> {
  // Mainstream / European movies have no release code; use their parsed title
  // (and year) for the IMDb / TMDB lookup instead of skipping metadata.
  if (!videoId && !title.trim()) {
    return null;
  }
  try {
    return await resolveOnlineMovieMetadata(
      {
        title,
        year,
        videoId,
        sourcePath
      },
      metadataSettings,
      {
        progress: {
          stage: "processing",
          mode,
          currentRoot: null,
          currentFile: sourcePath,
          processedFiles: 0,
          totalFiles: 0,
          imported: 0,
          skipped: 0,
          message: "Resolving metadata"
        }
      }
    );
  } catch {
    return null;
  }
}

/**
 * Register existing local video files into the library without moving or copying them.
 * Files stay exactly where they are on disk — only their path is recorded in the DB.
 */
export async function registerLocalFiles(
  database: DatabaseClient,
  filePaths: string[],
  mode: LibraryMode = "normal",
  skipPortraitVideos = true
): Promise<{ added: number; skipped: number }> {
  let added = 0;
  let skipped = 0;

  for (const filePath of filePaths) {
    const ext = path.extname(filePath).toLowerCase();
    if (!VIDEO_EXTENSIONS.includes(ext as (typeof VIDEO_EXTENSIONS)[number])) {
      skipped++;
      continue;
    }

    if (database.findMovieIdBySourcePath(filePath)) {
      skipped++;
      continue;
    }

    const stem = path.basename(filePath, ext);
    const parsed = parseMetadata(stem, filePath);

    let resolution = parsed.resolution;
    try {
      const probe = await probeVideoFile(filePath);
      if (probe.valid && probe.height) {
        if (probe.height >= 2160) resolution = "2160P";
        else if (probe.height >= 1080) resolution = "1080P";
        else if (probe.height >= 720) resolution = "720P";
        else if (probe.height >= 480) resolution = "480P";
      }
      if (
        skipPortraitVideos && probe.valid &&
        require("./portraitVideo.cjs").isPortrait(probe.width, probe.height)
      ) {
        skipped++;
        continue;
      }
    } catch { /* use filename-derived resolution if probe unavailable */ }

    database.upsertMovie({
      id: database.createMovieId(filePath),
      title: parsed.title || stem,
      year: parsed.year,
      videoId: parsed.videoId,
      sourcePath: filePath,
      folderPath: path.dirname(filePath),
      libraryMode: mode,
      resolution,
      posterUrl: null,
      posterSource: "none",
      actresses: [],
      keywords: parsed.keywords,
    });
    added++;
  }

  return { added, skipped };
}

async function ensureUniquePath(initialPath: string): Promise<string> {
  const extension = path.extname(initialPath);
  const stem = path.basename(initialPath, extension);
  const directory = path.dirname(initialPath);
  let candidate = initialPath;
  let index = 1;

  while (await exists(candidate)) {
    candidate = path.join(directory, `${stem} (${index})${extension}`);
    index += 1;
  }

  return candidate;
}

/** Robust file move for Windows + cross-device scenarios.
 *  Handles: EXDEV (cross-drive), EPERM/EACCES (read-only attr / ACL),
 *  EBUSY (file locked — retries up to 5× with 300 ms back-off). */
// Use robust moveFile from fileService (handles long-path, locks, EXDEV, etc.)

/** Explorer droppings that make an otherwise empty folder non-removable. */
const JUNK_DIR_ENTRIES = new Set(["Thumbs.db", "desktop.ini", ".DS_Store"]);

/**
 * Removes a source folder that a move has left empty.
 *
 * `fs.rmdir` refuses a non-empty directory, so a file written into the folder
 * after the move — by Explorer, a download, or another app — turns this into a
 * no-op instead of being swept away with it. The previous
 * `fs.rm(dir, { recursive: true, force: true })` deleted the whole subtree, so
 * anything that appeared between the emptiness check and the removal was lost.
 *
 * Junk is cleared by name first: those entries are the only reason an otherwise
 * empty folder survives, and they are recreated by Explorer at will.
 */
export async function cleanupDirectory(directory: string): Promise<void> {
  if (!(await exists(directory))) {
    return;
  }

  try {
    await fs.rmdir(directory);
    return;
  } catch {
    // Fall through: the folder is not empty, or it is momentarily locked.
  }

  let entries: string[];
  try {
    entries = await fs.readdir(directory);
  } catch {
    return;
  }

  // Anything that is not known junk keeps the folder alive, untouched.
  if (entries.length === 0 || entries.some((entry) => !JUNK_DIR_ENTRIES.has(entry))) {
    return;
  }

  for (const entry of entries) {
    await fs.unlink(path.join(directory, entry)).catch(() => undefined);
  }
  await fs.rmdir(directory).catch(() => undefined);
}

async function exists(candidate: string): Promise<boolean> {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    const hint =
      code === "EPERM" || code === "EACCES"
        ? " (permission denied — file may be in use or read-only)"
        : code === "ENOENT"
        ? " (source file not found)"
        : code === "ENOSPC"
        ? " (disk full)"
        : code
        ? ` [${code}]`
        : "";
    return `${error.message}${hint}`;
  }
  return "Unknown scanner error";
}
