export type LibraryMode = "normal" | "gentle";
export type ScanMode = LibraryMode | "all";

/** What the scanner should do with a video file on disk after importing it.
 *
 *  `"inplace"`     — Leave the file exactly where it is. No rename, no move,
 *                    no NFO sidecar, no poster file. The DB just records the
 *                    path as-is.
 *  `"rename"`      — Rename the video (and matching sidecars) in its current
 *                    folder using the configured filename template. The file
 *                    is NOT moved to a different directory.
 *  `"move"`        — Move the file into the library folder structure (using
 *                    the configured path templates) but keep its original
 *                    filename. NFO and poster sidecars are written.
 *  `"move-rename"` — Move the file into the library folder structure AND
 *                    rename it using the configured filename template. This
 *                    is the full "organized placement" mode: templates for
 *                    both directory and filename, NFO + poster written.
 */
export type ScanFileAction = "inplace" | "rename" | "move" | "move-rename";

export type AppPage =
  | "home"
  | "library"
  | "search"
  | "generation"
  | "actresses"
  | "player"
  | "settings";

export interface SubtitleRecord {
  id: string;
  language: string;
  path: string;
}

export type SubtitleGenerationLanguage = "auto" | "ja" | "zh";
export type SubtitleGenerationModel = "small" | "medium" | "large-v3";
export type SubtitleGenerationOutputMode = "library-default" | "output-srt" | "custom-directory";

export interface SubtitleGenerationOptions {
  language: SubtitleGenerationLanguage;
  model: SubtitleGenerationModel;
  outputMode: SubtitleGenerationOutputMode;
  outputDirectory?: string | null;
  outputFileName?: string | null;
  /** When true, attempt CUDA acceleration for the FWXXL transcriber. Falls back to CPU silently when no NVIDIA GPU is present. */
  gpu?: boolean;
}

export interface SubtitleGenerationResult {
  ok: boolean;
  message: string;
  subtitlePath: string | null;
  detectedLanguage: string | null;
  setupRequired: boolean;
}

export interface SubtitleGenerationPreview {
  outputPath: string | null;
  message: string | null;
}

export interface SubtitleModelAvailability {
  model: SubtitleGenerationModel;
  available: boolean;
  modelPath: string | null;
  message: string | null;
}

/** Result of checking for the self-contained Faster-Whisper-XXL engine. */
export interface SubgenRuntimeStatus {
  available: boolean;
  binaryPath: string;
  message: string | null;
}

export interface SubtitleModelDownloadProgress {
  model: SubtitleGenerationModel;
  stage: "starting" | "downloading" | "completed" | "error";
  fileName: string | null;
  filesCompleted: number;
  totalFiles: number;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  message: string;
}

export interface SubtitleModelDownloadResult {
  ok: boolean;
  model: SubtitleGenerationModel;
  available: boolean;
  modelPath: string | null;
  message: string;
  setupRequired: boolean;
}

// --- Local .srt translation (M2M100 via transformers.js, fully offline) ---
export const SUBTITLE_TRANSLATION_LANGUAGES = [
  "zh", "en", "ja", "ko", "es", "fr", "de", "ru", "pt", "it"
] as const;
export type SubtitleTranslationLanguage = (typeof SUBTITLE_TRANSLATION_LANGUAGES)[number];

export const SUBTITLE_TRANSLATION_LANGUAGE_LABELS: Record<SubtitleTranslationLanguage, string> = {
  zh: "Chinese",
  en: "English",
  ja: "Japanese",
  ko: "Korean",
  es: "Spanish",
  fr: "French",
  de: "German",
  ru: "Russian",
  pt: "Portuguese",
  it: "Italian"
};

export type SubtitleTranslationProvider = "local" | "google";
export interface SubtitleTranslationSettings {
  provider: SubtitleTranslationProvider;
  hasGoogleApiKey: boolean;
}
export interface SubtitleTranslationSettingsInput {
  provider: SubtitleTranslationProvider;
  googleApiKey?: string;
  clearGoogleApiKey?: boolean;
}
export interface SubtitleTranslationOptions {
  targetLanguage: SubtitleTranslationLanguage;
  provider?: SubtitleTranslationProvider;
}

export interface SubtitleTranslationResult {
  ok: boolean;
  message: string;
  subtitlePath: string | null;
  sourceLanguage: string | null;
}

export interface SubtitleTranslationModelStatus {
  available: boolean;
  modelPath: string | null;
  message: string | null;
}

export interface SubtitleTranslationModelDownloadResult {
  ok: boolean;
  available: boolean;
  modelPath: string | null;
  message: string;
}

export interface SubtitleTranslationModelDownloadProgress {
  stage: "starting" | "downloading" | "completed" | "error";
  fileName: string | null;
  filesCompleted: number;
  totalFiles: number;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  message: string;
}

export interface SubtitleTranslationProgress {
  movieId: string;
  cueIndex: number;
  totalCues: number;
  percent: number;
}

export interface MovieModeCounts {
  /** Total titles matching the current filter; vanished files excluded. */
  total: number;
  normal: number;
  gentle: number;
}

export interface OnlineSubtitleResult {
  id: string;
  title: string;
  language: string;
  languageCode: string;
  downloadUrl: string;
  downloads: number;
}

export interface PlayerSettings {
  defaultVolume: number;
  subtitleFontSize: number;
  subtitleColor: string;
  autoPlayNext: boolean;
  rememberPosition: boolean;
  seekDuration: number;
  videoFilterPreset: "none" | "vivid" | "warm" | "cool" | "mono" | "sepia";
  videoFilterStrength: number;
}

export interface PlaybackCheckpoint {
  movieId: string;
  positionSeconds: number;
  updatedAt: string;
}

export interface MovieRecord {
  id: string;
  title: string;
  displayName: string | null;
  /** Optional English title; shown when the title-language preference is `en`. */
  titleEn: string | null;
  /** Optional Chinese title; shown when the title-language preference is `zh`. */
  titleZh: string | null;
  year: number | null;
  videoId: string | null;
  sourcePath: string;
  folderPath: string;
  libraryMode: LibraryMode;
  resolution: string;
  posterUrl: string | null;
  posterSource: PosterSource;
  actresses: string[];
  keywords: string[];
  /** Maker/label from the embedded NFO sidecar, when one was present. */
  studio?: string | null;
  /** Series name from the embedded NFO sidecar, when one was present. */
  series?: string | null;
  subtitles: SubtitleRecord[];
  updatedAt: string;
  sourceMissing?: boolean;
}

// Health snapshot of the search index, shown on the Settings screen.
export interface FtsHealth {
  available: boolean;
  movieCount: number;
  ftsCount: number;
  lastSweepAt: string | null;
  lastRebuildAt: string | null;
  recentSweeps: Array<{ at: string; durationMs: number; changedRows: number }>;
}

// Result of relinking a missing movie to its new video file.
export interface RelinkMissingResult {
  ok: boolean;
  sourcePath: string | null;
  error: string | null;
}

export interface BatchRelinkResult {
  attempted: string[];
  relinked: string[];
  error: string | null;
}

export interface DuplicateAutoResolveResult {
  groups: number;
  deleted: number;
  blocked: number;
  failed: Array<{ path: string; error: string }>;
}

// Streaming progress for "back up all movies" (backup:progress pushes).
export interface BackupProgress {
  phase: "copying" | "done";
  processed: number;
  total: number;
  copied: number;
  skipped: number;
  missing: number;
  failed: number;
  currentTitle: string | null;
  bytesCopied: number;
}

// Outcome of one backup run. `ok` is false for a cancelled run, a refused
// destination, or any per-movie failure — the counts say which.
export interface BackupResult {
  ok: boolean;
  cancelled: boolean;
  destination: string | null;
  total: number;
  copied: number;
  skipped: number;
  missing: number;
  failed: Array<{ id: string; title: string; error: string }>;
  bytesCopied: number;
  startedAt: string;
  finishedAt: string | null;
  message: string;
}

export interface BackupSummary {
  total: number;
  gentleUnlocked: boolean;
}

// ── Catalog snapshot (the small backup) ────────────────────────────────────
//
// A snapshot is one gzip'd JSON file holding the catalog — movies, subtitles,
// actress data and settings — with the re-generatable payloads (inline poster
// images, scan bookkeeping) dropped. It is ~1-3 MB for a 10k-title library
// instead of the library's own size, and it is what "restore" consumes.

export interface CatalogSnapshotWriteResult {
  ok: boolean;
  path: string | null;
  bytes: number;
  movies: number;
  strippedPosters: number;
  error: string | null;
}

export interface CatalogSnapshotSummary {
  createdAt: string | null;
  movies: number;
  subtitles: number;
  strippedPosters: number;
  gentleIncluded: boolean;
}

export interface CatalogSnapshotInspectResult {
  ok: boolean;
  error: string | null;
  summary: CatalogSnapshotSummary | null;
}

export interface CatalogSnapshotRestoreResult {
  ok: boolean;
  movies: number;
  subtitles: number;
  error: string | null;
  // Which half of the catalog the restore replaced: "all" when the snapshot
  // was taken with Gentle unlocked, "normal" when it only held Normal rows
  // (restoring that must leave the Gentle half untouched).
  replaceScope?: "all" | "normal";
}

export interface CatalogSnapshotFile {
  name: string;
  path: string;
  bytes: number;
  modifiedAt: string;
}

// Outcome of the catalog-only export (backup:exportManifest) — a single JSON
// file listing every movie, without copying any media.
export interface BackupManifestResult {
  ok: boolean;
  path: string | null;
  movies: number;
  bytes: number;
  error: string | null;
}

export type PosterSource =
  | "none"
  | "local"
  | "web"
  | "javdatabase"
  | "javbus"
  | "javdb"
  | "javmenu"
  | "avwiki"
  | "javmodel"
  | "theporndb"
  | "imdb"
  | "tmdb";

// The specific web sources behind a poster, persisted in poster_source so
// the UI can attribute each cover to the site that served it.
export type MetadataSourceKind =
  | "javdatabase"
  | "javbus"
  | "javdb"
  | "javmenu"
  | "avwiki"
  | "javmodel"
  | "theporndb"
  | "imdb"
  | "tmdb";

export interface LibraryRoots {
  normal: string[];
  gentle: string[];
}

export interface SubtitleScanResult {
  total: number;
  matched: number;
  skipped: number;
  unmatched: number;
}

export interface ConvertVideoResult {
  ok: boolean;
  url?: string;
  error?: string;
}

// Result of trimming a movie file in place (start/end cut + re-encode).
export interface TrimMovieResult {
  ok: boolean;
  /** Size of the original file before trimming, in bytes. */
  oldBytes: number;
  /** Size of the trimmed file, in bytes. */
  newBytes: number;
  /** Duration of the trimmed output, in seconds. */
  durationSeconds: number;
}

export type MediaProcessingJobKind = "convert-mp4" | "generate-subtitle";
export type MediaProcessingJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface MediaProcessingJob {
  id: string;
  movieId: string;
  movieTitle: string;
  kind: MediaProcessingJobKind;
  status: MediaProcessingJobStatus;
  progress: number;
  message: string;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaProcessingQueueState {
  jobs: MediaProcessingJob[];
  running: boolean;
  /** When true the queue holds queued jobs but does not start them. The
   *  operator must press Resume in the Generation Centre to clear this. */
  paused: boolean;
}

/** What a subtitle job should do when the queue reaches it. The Sub-Gen page
 *  sends this so the Generation Center runs the exact settings the operator
 *  picked (language, model, output destination) instead of the defaults. */
export interface SubtitleQueueOptions {
  language: SubtitleGenerationLanguage;
  model: SubtitleGenerationModel;
  outputMode: SubtitleGenerationOutputMode;
  outputDirectory?: string | null;
  outputFileName?: string | null;
  gpu?: boolean;
}

export interface MediaJobEnqueueResult {
  queue: MediaProcessingQueueState;
  /** Newly created job id — null when an identical job was already pending. */
  jobId: string | null;
}

export type MovieLabelMode = "display-name" | "title" | "filename";

/** Which language a movie title renders in. `original` keeps the metadata
 *  title as-is; `en`/`zh` prefer the bilingual column, falling back. */
export type TitleLanguage = "original" | "en" | "zh";

/** Interface language for the app chrome. */
export type UiLanguage = "en" | "zh";

/** Which metadata lines a library card shows. See shared/movieLabels.ts for
 *  the catalogue; `title` is always present so a card is never blank. */
import type { MovieLabelField } from "./movieLabels";
export type { MovieLabelField } from "./movieLabels";

export interface AppShellState {
  version: string;
  platform: string;
  gentleUnlocked: boolean;
  themeMode: "dark" | "light";
  titleLanguage: TitleLanguage;
  uiLanguage: UiLanguage;
  displayName: string;
  movieLabelMode: MovieLabelMode;
  /** Ordered list of metadata lines shown on library cards. */
  movieLabelFields: MovieLabelField[];
  roots: LibraryRoots;
  subtitleDirs: string[];
  starterPinHint: string;
  metadataSettings: MetadataSettings;
  organizationSettings: OrganizationSettings;
  scanHistory: ScanHistoryEntry[];
}

export interface ScanRejectedFile {
  path: string;
  reason: string;
  status: "incomplete" | "corrupt" | "invalid" | "portrait" | "short";
}

export interface DuplicateFile {
  path: string;
  resolution: string;
  fileSize: number;
  autoSelected: boolean;
}

export interface DuplicateGroup {
  key: string;
  videoId: string | null;
  title: string;
  files: DuplicateFile[];
}

export interface PosterBackfillSummary {
  requested: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export interface ScanSummary {
  skippedAlreadyScanned?: number;
  discovered: number;
  imported: number;
  skipped: number;
  errors: string[];
  subtitleSearchLogs: string[];
  invalidFiles: ScanRejectedFile[];
  duplicateGroups: DuplicateGroup[];
  scannedRoots: LibraryRoots;
  cancelled: boolean;
}

export interface ScanHistoryEntry {
  createdAt: string;
  summary: ScanSummary;
}

export type ScanStage =
  | "idle"
  | "preparing"
  | "discovering"
  | "processing"
  | "completed"
  | "cancelled"
  | "error";

export interface ScanProgress {
  stage: ScanStage;
  mode: ScanMode;
  currentRoot: string | null;
  currentFile: string | null;
  processedFiles: number;
  totalFiles: number;
  imported: number;
  skipped: number;
  message: string;
}

export interface MetadataSettings {
  tmdbReadAccessToken: string;
  theporndbApiKey: string;
  language: string;
  region: string;
  autoFetchWebPosters: boolean;
  tmdbNonCommercialUse: boolean;
  sourceProfile: MetadataSourceProfile;
}

export type MetadataSourceProfile =
  | "auto"
  | "adult-first"
  | "mainstream-first"
  | "local-only";

export interface OrganizationSettings {
  normalPathTemplate: string;
  gentlePathTemplate: string;
  fileNameTemplate: string;
  normalLibraryPath: string;
  gentleLibraryPath: string;
}

export type SubtitleLanguagePreference =
  | "en"
  | "ja"
  | "zh-hans"
  | "zh-hant"
  | "zh"
  | "ko"
  | "fr"
  | "es"
  | "de"
  | "pt"
  | "th"
  | "vi"
  | "id"
  | "ar"
  | "ru"
  | "it";

export interface ScanAutomationOptions {
  importOnlyCompleteVideos: boolean;
  importBetterQuality: boolean;
  autoResolveDuplicates: boolean;
  /** What to do with the file on disk after import. Replaces the old
   *  moveRename / renameOnly / copyToLibrary trio. */
  fileAction: ScanFileAction;
  scanAllSubfolders: boolean;
  resolveLongPath: boolean;
  autoConvertToMp4: boolean;
  autoMatchSubtitle: boolean;
  autoDownloadSubtitleFromSubtitleCat: boolean;
  preferredSubtitleLanguage: SubtitleLanguagePreference;
  addToNormalModeLibrary: boolean;
  addToGentleModeLibrary: boolean;
  /** When true (default), files without a recognizable JAV-style code or a
   *  European movie release name (title + year + quality tag) in the filename
   *  or parent folder are skipped during scanning. Set to false to import all
   *  video files regardless of filename pattern. */
  javOnly?: boolean;
  /** When true, online metadata (title from JAVDatabase, JavDB, IMDb, or TMDB)
   *  is used to rename the file and folder before placing it in the library.
   *  Only effective when fileAction is "move-rename". Falls back to the
   *  filename-parsed title when no online metadata is available. */
  autoMetadataRename?: boolean;
  /** When true (default), videos whose encoded stream is taller than wide are
   *  rejected during import. Existing portrait entries can be removed from the
   *  library with the "Remove portrait videos" health action. */
  skipPortraitVideos?: boolean;
}

export const VIDEO_EXTENSIONS = [
  ".mp4",
  ".mkv",
  ".avi",
  ".mov",
  ".wmv",
  ".m4v",
  ".webm"
];

export const SUBTITLE_EXTENSIONS = [".srt", ".vtt", ".ass", ".ssa"];

export interface GuardsChainState {
  ok: boolean;
  segments: number;
  entries: number;
  tipDigest: string | null;
  lastRun: string | null;
  verifiedAt: string;
}

// Per-segment breakdown of the chained log (guards:listSegments): each
// segment is a drill entry or an absorbed CI batch, ending in a chain line
// whose digest covers every byte before it.
export interface GuardsChainSegmentItem {
  kind: "entry" | "ci";
  timestamp: string;
  verdict: "holds" | "BROKEN";
  digestPrefix: string;
}

export interface GuardsChainSegment {
  kind: "entry" | "ci-batch";
  items: GuardsChainSegmentItem[];
  digest: string;
  entriesAtChain: number;
}

// Result of guards:listSegments. A discriminated union on purpose: verified
// means the full hash-chain replay passed; unverified means it failed and
// the attached parse-only breakdown (possibly null) is for inspection only;
// unavailable means the log could not be read at all. Callers must branch —
// there is no shape that shows segments without the caller knowing which
// guarantee backs them.
export type GuardsChainSegmentsResult =
  | { status: "verified"; segments: GuardsChainSegment[] }
  | { status: "unverified"; reason: "tampered"; segments: GuardsChainSegment[] | null }
  | { status: "unavailable" };

export interface LibraryMoveResult {
  moved: string[];
  failed: Array<{ id: string; error: string }>;
  skipped: number;
  cancelled: boolean;
  targetFolder?: string;
}
export interface ActressMetadataRescanSummary {
  checked: number;
  updated: number;
  unknown: number;
  unreadable: number;
}
