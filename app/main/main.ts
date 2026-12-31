import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { existsSync } from "node:fs";
import { type ChildProcessWithoutNullStreams } from "node:child_process";
import { Readable } from "node:stream";
import type { BrowserWindow as BrowserWindowType } from "electron";

const { app, BrowserWindow, dialog, ipcMain, protocol, session, shell, WebContentsView, safeStorage } = require("electron") as typeof import("electron");
import { DatabaseClient } from "../database/database";
import { moveMovieToMode } from "../services/fileService";
import { buildTargetSubtitlePath, parseNfoXml } from "../services/libraryLayout";
import type { ActressMetadataRescanSummary } from "../shared/contracts";
import { DEFAULT_SCAN_OPTIONS, scanLibraries, createCancelToken, registerLocalFiles, type CancelToken } from "../services/libraryScanner";
import { extractSubtitleLanguage } from "../services/libraryScanner";
import { readGuardsChainState, readGuardsChainSegments } from "../services/guardsChain";
import { SUBTITLE_EXTENSIONS, VIDEO_EXTENSIONS } from "../shared/contracts";
import { buildLocalPosterPath, enrichMoviePoster } from "../services/metadataService";
import { extractVideoIdFromPath } from "../shared/videoId";
import { isOrganizationSentinel } from "../shared/organizationTemplates";
import { fetchSubtitleCatResults } from "../services/subtitleCat";
import { runFfmpeg, probeVideoFile } from "../services/ffmpegService";
import { findCatalogDuplicateGroups, resolveDuplicateGroup } from "../services/duplicateResolution";
import { preserveExistingFile } from "../services/subtitleBackup";
import { canAccessMovie, scanRootsForSession } from "../services/gentleGate";
import { createMediaProcessingQueue } from "../services/mediaProcessingQueue";
import { trackChildProcess, killAllChildProcesses } from "../services/childProcessRegistry";
// Untyped CommonJS service (like the other `require`d .cjs services in this
// file): the factory is validated by its callers and the shared contracts.
const { createLibraryBackup } = require("../services/libraryBackup.cjs") as {
  createLibraryBackup: (options: {
    resolveDatabase: () => DatabaseClient;
    isGentleUnlocked: () => boolean;
    onProgress?: (progress: BackupProgress) => void;
  }) => {
    run: (request: BackupRequest) => Promise<BackupResult>;
    summary: (movieIds?: string[]) => BackupSummary;
    writeManifest: (request: BackupRequest) => Promise<BackupManifestResult>;
    cancel: () => void;
  };
};
const { relinkMissing } = require("../services/backgroundRelink.cjs") as {
  relinkMissing: (
    database: DatabaseClient,
    missing: MovieRecord[],
    options: {
      roots: string[];
      excludedPaths: string[];
      canRun: () => boolean;
      onChanged?: () => void;
      onRelinked?: (movie: MovieRecord, sourcePath: string) => void;
    }
  ) => Promise<void>;
};
const { createCatalogSnapshot } = require("../services/catalogSnapshot.cjs") as {
  createCatalogSnapshot: (options: {
    resolveDatabase: () => DatabaseClient;
    isGentleUnlocked: () => boolean;
    isMovieAllowed?: (movie: { library_mode?: string }) => boolean;
  }) => {
    write: (request: { destination?: string; fileName?: string }) => Promise<CatalogSnapshotWriteResult>;
    list: (folder: string) => Promise<CatalogSnapshotFile[]>;
    inspect: (file?: string) => Promise<CatalogSnapshotInspectResult>;
    restore: (request: { file?: string }) => Promise<CatalogSnapshotRestoreResult>;
  };
};
import type { SortMode, VideoFormatFilter } from "../shared/librarySort";
import type {
  AppShellState,
  BatchRelinkResult,
  DuplicateAutoResolveResult,
  BackupManifestResult,
  BackupProgress,
  BackupResult,
  BackupSummary,
  CatalogSnapshotFile,
  CatalogSnapshotInspectResult,
  CatalogSnapshotRestoreResult,
  CatalogSnapshotWriteResult,
  MetadataSettings,
  LibraryMode,
  LibraryRoots,
  MovieRecord,
  OnlineSubtitleResult,
  OrganizationSettings,
  PlayerSettings,
  PosterBackfillSummary,
  ScanAutomationOptions,
  ScanMode,
  ScanProgress,
  ScanSummary,
  SubtitleScanResult,
  SubtitleModelAvailability,
  SubgenRuntimeStatus,
  SubtitleModelDownloadProgress,
  SubtitleModelDownloadResult,
  SubtitleGenerationModel,
  SubtitleGenerationOptions,
  SubtitleGenerationPreview,
  SubtitleGenerationResult,
  MediaProcessingJob,
  MediaProcessingQueueState,
  MediaProcessingJobKind,
  MediaJobEnqueueResult,
  SubtitleQueueOptions,
  SubtitleTranslationLanguage,
  SubtitleTranslationOptions,
  SubtitleTranslationProvider,
  SubtitleTranslationSettings,
  SubtitleTranslationSettingsInput,
  SubtitleTranslationResult,
  SubtitleTranslationModelStatus,
  SubtitleTranslationModelDownloadResult,
  SubtitleTranslationModelDownloadProgress,
  MovieLabelMode,
  RelinkMissingResult,
  TitleLanguage,
  UiLanguage
} from "../shared/contracts";

let mainWindow: BrowserWindowType | null = null;
let database: DatabaseClient;
let gentleUnlocked = false;
let activeScanToken: CancelToken | null = null;
// One backup at a time: two concurrent runs would race on the same target
// files and double the disk I/O for no benefit.
interface BackupRequest {
  destination?: string;
  movieIds?: string[];
}
let activeBackup: ReturnType<typeof createLibraryBackup> | null = null;
const activeSubtitleModelDownloads = new Map<SubtitleGenerationOptions["model"], Promise<SubtitleModelDownloadResult>>();
let mediaProcessingQueue: ReturnType<typeof createMediaProcessingQueue>;
let translationProvider: SubtitleTranslationProvider = "local";
let encryptedGoogleApiKey: Buffer | null = null;

function broadcastGentleState(message: string): void {
  mainWindow?.show();
  mainWindow?.focus();
  mainWindow?.webContents.send("gentle:unlockResult", {
    ok: true,
    message
  });
}

function toggleGentleUnlocked(reason: string): boolean {
  gentleUnlocked = !gentleUnlocked;
  broadcastGentleState(
    gentleUnlocked
      ? `Gentle library enabled for this session (${reason}).`
      : `Gentle library disabled for this session (${reason}).`
  );
  return gentleUnlocked;
}

protocol.registerSchemesAsPrivileged([{
  scheme: "mla-media",
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true
  }
}]);

// Content types for the library formats the player can open. A wrong type
// makes the <video> element refuse the source outright, so this table is
// part of the protocol contract, not a nicety.
const MEDIA_MIME_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/x-m4v",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".mov": "video/quicktime",
  ".ts": "video/mp2t",
  ".m2ts": "video/mp2t",
  ".wmv": "video/x-ms-wmv",
  ".flv": "video/x-flv",
  ".mpg": "video/mpeg",
  ".mpeg": "video/mpeg",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".vtt": "text/vtt",
  ".srt": "text/plain"
};

function resolveAppIconPath(): string {
  return path.join(app.getAppPath(), "resources", "icon.png");
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1180,
    minHeight: 760,
    title: `MLA+ ${app.getVersion()}`,
    icon: resolveAppIconPath(),
    // The window stays hidden until its first frame is painted. Showing it
    // earlier exposes an unpainted (white) surface for a few hundred ms, which
    // reads as a bright flash before the dark shell appears. `ready-to-show`
    // fires exactly when the renderer has produced that first frame.
    show: false,
    backgroundColor: "#0b0d11",
    // Frameless look: the OS title bar is hidden, native minimize/maximize/
    // close buttons overlay the top-right corner (incl. Win11 snap layouts),
    // and the window keeps its resize borders — so the app can still be
    // dragged bigger or smaller from any edge. The default menu auto-hides
    // so no menu row peeks below the hidden title bar (Alt reveals it).
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#0b0d11",
      symbolColor: "#ffffff",
      height: 40
    },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl) {
    void mainWindow.loadURL(rendererUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }

  // Navigation hardening: the renderer must never navigate itself away or pop
  // external content into OS windows. In-app browsing is handled exclusively
  // by the sandboxed WebContentsView browser, so both `window.open` targets
  // and top-level navigations are pinned to the app's own origins.
  const allowedOrigins = new Set(
    [
      rendererUrl ? new URL(rendererUrl).origin : null,
      app.isPackaged ? "app://" : null
    ].filter((value): value is string => typeof value === "string")
  );
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const origin = url.startsWith("http") || url.startsWith("app:") ? new URL(url).origin : null;
    if (origin && allowedOrigins.has(origin)) return { action: "allow" };
    if (url.startsWith("http")) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const origin = url.startsWith("http") || url.startsWith("app:") ? new URL(url).origin : null;
    if (!origin || !allowedOrigins.has(origin)) event.preventDefault();
  });

  // Reveal only once the renderer has painted something. Without this the OS
  // shows the window while the document is still blank, and the app appears to
  // flash before the UI lands. The fallback timer covers the case where the
  // first frame is never reported (e.g. a GPU/driver hiccup) so the window can
  // never stay invisible forever.
  const showWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    mainWindow.show();
  };
  mainWindow.once("ready-to-show", showWindow);
  const showFallback = setTimeout(showWindow, 4000);
  mainWindow.once("closed", () => clearTimeout(showFallback));

  // Forward renderer console messages to the main process terminal for debugging
  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    const levelName = level === 0 ? "LOG" : level === 1 ? "WARNING" : level === 2 ? "ERROR" : `LVL${level}`;
    // Print a compact log line to terminal
    // eslint-disable-next-line no-console
    console.log(`[renderer:${levelName}] ${message} (${sourceId}:${line})`);
  });

  // Also log unhandled renderer crashes
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    // eslint-disable-next-line no-console
    console.error(`[renderer:CRASH] Reason=${details.reason} exitCode=${details.exitCode}`);
  });
}

function buildShellState(): AppShellState {
  return {
    version: app.getVersion(),
    platform: process.platform,
    gentleUnlocked,
    themeMode: database.getThemeMode(),
    titleLanguage: database.getTitleLanguage(),
    uiLanguage: database.getUiLanguage(),
    displayName: database.getDisplayName(),
    movieLabelMode: database.getMovieLabelMode(),
    movieLabelFields: database.getMovieLabelFields(),
    roots: database.getRoots(),
    starterPinHint: database.getStarterPinHint(),
    metadataSettings: database.getMetadataSettings(),
    organizationSettings: database.getOrganizationSettings(),
    subtitleDirs: database.getSubtitleDirs(),
    scanHistory: database.getScanHistory()
  };
}

function emitScanProgress(progress: ScanProgress): void {
  mainWindow?.webContents.send("scan:progress", progress);
}

function emptyScanSummary(scannedRoots?: LibraryRoots): ScanSummary {
  return {
    discovered: 0,
    imported: 0,
    skipped: 0,
    errors: [],
    subtitleSearchLogs: [],
    invalidFiles: [],
    scannedRoots: scannedRoots ?? {
      normal: [],
      gentle: []
    },
    duplicateGroups: [],
    cancelled: true
  };
}

function buildCancelledProgress(mode: ScanMode): ScanProgress {
  return {
    stage: "cancelled",
    mode,
    currentRoot: null,
    currentFile: null,
    processedFiles: 0,
    totalFiles: 0,
    imported: 0,
    skipped: 0,
    message: "Folder selection was cancelled."
  };
}

function buildTranscodeOutputPath(sourcePath: string): string {
  const cacheDir = path.join(app.getPath("userData"), "player-cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const stat = fs.statSync(sourcePath);
  const baseName = path.basename(sourcePath, path.extname(sourcePath));
  const safeBase = baseName.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "video";
  const signature = `${stat.size}-${Math.floor(stat.mtimeMs)}`;
  return path.join(cacheDir, `${safeBase}-${signature}.mp4`);
}

function resolveTargetMode(options: ScanAutomationOptions): LibraryMode {
  if (options.addToNormalModeLibrary === options.addToGentleModeLibrary) {
    throw new Error("Select either Normal Mode library or Gentle Mode library.");
  }

  return options.addToGentleModeLibrary ? "gentle" : "normal";
}

function normalizeRootList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
  }

  if (typeof value === "string" && value.trim().length > 0) {
    return [value];
  }

  return [];
}

function emptyPosterBackfillSummary(requested: number): PosterBackfillSummary {
  return {
    requested,
    updated: 0,
    skipped: 0,
    errors: []
  };
}

const subGenXxl = require("../services/subgenXxlRuntime.cjs");
const subgenModelDownload = require("../services/subgenModelDownload.cjs");
const srtTranslateEngine = require("../services/srtTranslateEngine.cjs");
const translationModelDownload = require("../services/srtTranslationModelDownload.cjs");

function resolveSubGenModelsRoot(): string {
  return subGenXxl.modelsRoot(app);
}

function resolveSubGenXxlBinary(): string {
  return subGenXxl.xxlBinaryPath(app);
}

interface SubGenProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function collectSubGenProcessResult(child: ChildProcessWithoutNullStreams): Promise<SubGenProcessResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      resolve({ code: null, stdout, stderr: `${stderr}\n${error.message}`.trim() });
    });
    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

function tailOf(text: string, maxLines = 12): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(-maxLines).join(" ");
}

function emitSubtitleModelDownloadProgress(progress: SubtitleModelDownloadProgress): void {
  mainWindow?.webContents.send("subtitle:modelDownloadProgress", progress);
}

// FWXXL prints "Detected language: English" (full names); normalize to codes.

const DETECTED_LANGUAGE_NAMES: Record<string, string> = {
  english: "en",
  japanese: "ja",
  korean: "ko",
  chinese: "zh",
  spanish: "es",
  french: "fr",
  german: "de",
  italian: "it",
  portuguese: "pt",
  russian: "ru",
  thai: "th",
  vietnamese: "vi",
  indonesian: "id",
  hindi: "hi",
  arabic: "ar"
};

function normalizeDetectedLanguage(token: string): string {
  const key = token.trim().toLowerCase();
  if (DETECTED_LANGUAGE_NAMES[key]) {
    return DETECTED_LANGUAGE_NAMES[key];
  }
  return /^[a-z]{2,3}$/i.test(token.trim()) ? key : "und";
}

async function getSubgenRuntimeStatus(): Promise<SubgenRuntimeStatus> {
  const binaryPath = resolveSubGenXxlBinary();
  const available = fs.existsSync(binaryPath);
  return {
    available,
    binaryPath,
    message: available ? null : subGenXxl.xxlMissingMessage(app)
  };
}

async function getSubtitleModelAvailability(model: SubtitleGenerationOptions["model"]): Promise<SubtitleModelAvailability> {
  return subGenXxl.checkModel(app, model);
}

// --- Local .srt translation (M2M100 via transformers.js, offline) ---
function resolveTranslationModelsRoot(): string {
  return srtTranslateEngine.modelsRoot(app);
}

async function getSubtitleTranslationModelStatus(): Promise<SubtitleTranslationModelStatus> {
  return srtTranslateEngine.checkModel(app);
}

async function downloadSubtitleTranslationModel(): Promise<SubtitleTranslationModelDownloadResult> {
  try {
    const { modelDir } = await translationModelDownload.downloadModel({
      modelsRoot: resolveTranslationModelsRoot(),
      onProgress: (progress: SubtitleTranslationModelDownloadProgress) => mainWindow?.webContents.send("subtitle:translationModelDownloadProgress", progress)
    });
    return { ok: true, available: true, modelPath: modelDir, message: "Translation model downloaded." };
  } catch (error) {
    const status = srtTranslateEngine.checkModel(app);
    return {
      ok: false,
      available: status.available,
      modelPath: status.modelPath,
      message: error instanceof Error ? error.message : "Translation model download failed."
    };
  }
}

function normalizeSubtitleLanguageForTranslation(language: string | null | undefined): string | null {
  const value = language?.trim().toLowerCase() ?? "";
  if (value.startsWith("zh")) return "zh";
  if (srtTranslateEngine.SUPPORTED_LANGUAGES.includes(value)) return value;
  return null;
}

function loadSubtitleTranslationSettings(): void {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "subtitle-translation-settings.json"), "utf8")) as { provider?: unknown; googleApiKey?: unknown };
    translationProvider = saved.provider === "google" ? "google" : "local";
    encryptedGoogleApiKey = typeof saved.googleApiKey === "string" ? Buffer.from(saved.googleApiKey, "base64") : null;
  } catch {
    translationProvider = "local";
    encryptedGoogleApiKey = null;
  }
}

function getSubtitleTranslationSettings(): SubtitleTranslationSettings {
  return { provider: translationProvider, hasGoogleApiKey: Boolean(encryptedGoogleApiKey) };
}

function saveSubtitleTranslationSettings(input: SubtitleTranslationSettingsInput): SubtitleTranslationSettings {
  translationProvider = input.provider === "google" ? "google" : "local";
  if (input.clearGoogleApiKey) encryptedGoogleApiKey = null;
  if (typeof input.googleApiKey === "string" && input.googleApiKey.trim()) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this system.");
    encryptedGoogleApiKey = safeStorage.encryptString(input.googleApiKey.trim());
  }
  const settingsPath = path.join(app.getPath("userData"), "subtitle-translation-settings.json");
  fs.writeFileSync(settingsPath, JSON.stringify({ provider: translationProvider, googleApiKey: encryptedGoogleApiKey?.toString("base64") ?? null }), { mode: 0o600 });
  return getSubtitleTranslationSettings();
}

async function translateWithGoogle(cues: Array<{ start: number; end: number; text: string }>, targetLanguage: string): Promise<string[]> {
  if (!encryptedGoogleApiKey) throw new Error("Add a Google Cloud Translation API key in Settings first.");
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable on this system.");
  const key = safeStorage.decryptString(encryptedGoogleApiKey);
  const outputs: string[] = [];
  for (let offset = 0; offset < cues.length; offset += 50) {
    const batch = cues.slice(offset, offset + 50);
    const response = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: batch.map((cue) => cue.text), target: targetLanguage, format: "text" }),
      signal: AbortSignal.timeout(30000)
    });
    const body = await response.json() as { data?: { translations?: Array<{ translatedText?: string }> }; error?: { message?: string } };
    if (!response.ok || !body.data?.translations || body.data.translations.length !== batch.length) {
      throw new Error(body.error?.message || `Google translation request failed (${response.status}).`);
    }
    outputs.push(...body.data.translations.map((item) => item.translatedText ?? ""));
  }
  return outputs;
}

async function runSubtitleTranslation(movie: MovieRecord, targetLanguage: SubtitleTranslationLanguage, provider: SubtitleTranslationProvider = translationProvider): Promise<SubtitleTranslationResult> {
  if (!srtTranslateEngine.SUPPORTED_LANGUAGES.includes(targetLanguage)) {
    return { ok: false, message: `Unsupported translation language: ${targetLanguage}.`, subtitlePath: null, sourceLanguage: null };
  }

  const subtitles = database.getSubtitles(movie.id) ?? [];
  const source = subtitles.find((s) => s.path.toLowerCase().endsWith(".srt")) ?? subtitles[0];
  if (!source) {
    return { ok: false, message: "This title has no subtitle file to translate yet — generate or download one first.", subtitlePath: null, sourceLanguage: null };
  }

  const sourceBase = path.basename(source.path, path.extname(source.path));
  if (sourceBase.toLowerCase().endsWith(`.${targetLanguage}`)) {
    return { ok: false, message: `The selected subtitle is already in ${targetLanguage}.`, subtitlePath: source.path, sourceLanguage: targetLanguage };
  }

  const status = provider === "local" ? srtTranslateEngine.checkModel(app) : null;
  if (status && !status.available) {
    const download = await downloadSubtitleTranslationModel();
    if (!download.ok) {
      return { ok: false, message: `The translation model is not ready: ${download.message}`, subtitlePath: null, sourceLanguage: null };
    }
  }

  let content: string;
  try {
    content = await fsp.readFile(source.path, "utf8");
  } catch {
    return { ok: false, message: `Could not read ${source.path}.`, subtitlePath: null, sourceLanguage: null };
  }

  const targetPath = path.join(path.dirname(source.path), `${sourceBase}.${targetLanguage}.srt`);
  if (fs.existsSync(targetPath)) {
    return { ok: false, message: `Translation already exists at ${targetPath}. Remove or rename it before translating again.`, subtitlePath: targetPath, sourceLanguage: null };
  }
  try {
    const result = provider === "google"
      ? await (async () => {
        const parsed = srtTranslateEngine.parseSrt(content);
        const translatable = parsed.filter((cue: { text: string }) => srtTranslateEngine.isTranslatable(cue.text));
        const translated = await translateWithGoogle(translatable, targetLanguage);
        let index = 0;
        for (const cue of parsed) {
          if (srtTranslateEngine.isTranslatable(cue.text)) cue.text = translated[index++];
        }
        return { srtContent: srtTranslateEngine.serializeSrt(parsed), cueCount: parsed.length, sourceLanguage: normalizeSubtitleLanguageForTranslation(source.language) ?? "auto" };
      })()
      : await srtTranslateEngine.translateSrt({
      srtContent: content,
      sourceLanguage: normalizeSubtitleLanguageForTranslation(source.language),
      targetLanguage,
      modelPath: srtTranslateEngine.modelDirectory(app),
      onProgress: (progress: { cueIndex: number; totalCues: number; percent: number }) => mainWindow?.webContents.send("subtitle:translationProgress", {
        movieId: movie.id,
        cueIndex: progress.cueIndex,
        totalCues: progress.totalCues,
        percent: progress.percent
      })
    });
    await fsp.writeFile(targetPath, result.srtContent, "utf8");
    database.upsertSubtitle(movie.id, targetPath, targetLanguage);
    return {
      ok: true,
      message: `Translated ${result.cueCount} cues to ${targetLanguage} (source: ${result.sourceLanguage}).`,
      subtitlePath: targetPath,
      sourceLanguage: result.sourceLanguage
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Translation failed.", subtitlePath: null, sourceLanguage: null };
  }
}

async function downloadSubtitleModel(model: SubtitleGenerationOptions["model"]): Promise<SubtitleModelDownloadResult> {
  const activeDownload = activeSubtitleModelDownloads.get(model);
  if (activeDownload) {
    return activeDownload;
  }

  const downloadPromise = (async (): Promise<SubtitleModelDownloadResult> => {
    const modelsRoot = resolveSubGenModelsRoot();
    try {
      const { modelDir } = await subgenModelDownload.downloadModel({
        modelsRoot,
        model,
        onProgress: emitSubtitleModelDownloadProgress
      });
      return {
        ok: true,
        model,
        available: true,
        modelPath: modelDir,
        message: `${model} model downloaded.`,
        setupRequired: false
      };
    } catch (error) {
      const message = (error as Error).message || "Whisper model download failed.";
      emitSubtitleModelDownloadProgress({
        model,
        stage: "error",
        fileName: null,
        filesCompleted: 0,
        totalFiles: 0,
        downloadedBytes: 0,
        totalBytes: null,
        percent: 0,
        message
      });
      return {
        ok: false,
        model,
        available: false,
        modelPath: null,
        message,
        setupRequired: false
      };
    }
  })();

  activeSubtitleModelDownloads.set(model, downloadPromise);
  try {
    return await downloadPromise;
  } finally {
    activeSubtitleModelDownloads.delete(model);
  }
}

function normalizeSubtitleOutputFileName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  const sanitized = trimmed
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .replace(/[. ]+$/g, "");

  if (!sanitized) {
    return "";
  }

  return sanitized.toLowerCase().endsWith(".srt") ? sanitized : `${sanitized}.srt`;
}

function resolveSubtitleOutputPath(movie: MovieRecord, options: SubtitleGenerationOptions): SubtitleGenerationPreview {
  const targetPath = buildTargetSubtitlePath({
    directory: movie.folderPath,
    title: movie.title,
    year: movie.year,
    videoId: movie.videoId,
    actresses: movie.actresses,
    modelName: movie.videoId?.split("-")[0] ?? null,
    language: options.language === "auto" ? "und" : options.language,
    extension: ".srt",
    subtitleCount: Math.max(movie.subtitles.length + 1, 1),
    resolveLongPath: true,
    organizationSettings: database.getOrganizationSettings()
  });
  const customFileName = options.outputFileName?.trim()
    ? normalizeSubtitleOutputFileName(options.outputFileName)
    : "";
  const targetDirectory =
    options.outputMode === "custom-directory"
      ? options.outputDirectory?.trim() ?? ""
      : path.dirname(targetPath);
  const finalTargetPath =
    options.outputMode === "output-srt"
      ? path.join(movie.folderPath, "output.srt")
      : options.outputMode === "custom-directory"
        ? options.outputDirectory?.trim()
          ? path.join(options.outputDirectory.trim(), customFileName || path.basename(targetPath))
          : ""
        : customFileName
          ? path.join(path.dirname(targetPath), customFileName)
          : targetPath;

  if (options.outputMode === "custom-directory" && !finalTargetPath) {
    return {
      outputPath: null,
      message: "Choose an output folder before generating subtitles."
    };
  }

  if (options.outputFileName?.trim() && !customFileName) {
    return {
      outputPath: null,
      message: "Choose a valid subtitle file name."
    };
  }

  if (!targetDirectory.trim()) {
    return {
      outputPath: null,
      message: "Choose a valid output folder."
    };
  }

  return {
    outputPath: finalTargetPath,
    message: null
  };
}

async function runSubtitleGeneration(
  movie: MovieRecord,
  options: SubtitleGenerationOptions,
  onProgress?: (percent: number, note?: string) => void
): Promise<SubtitleGenerationResult> {
  const xxlBinary = resolveSubGenXxlBinary();
  if (!fs.existsSync(xxlBinary)) {
    return {
      ok: false,
      message: subGenXxl.xxlMissingMessage(app),
      subtitlePath: null,
      detectedLanguage: null,
      setupRequired: true
    };
  }

  const availability = subGenXxl.checkModel(app, options.model);
  if (!availability.available) {
    return {
      ok: false,
      message: `The ${options.model} Whisper model is not downloaded yet — download it from the Sub-Gen panel first.`,
      subtitlePath: null,
      detectedLanguage: null,
      setupRequired: false
    };
  }

  const resolvedOutput = resolveSubtitleOutputPath(movie, options);
  if (!resolvedOutput.outputPath) {
    return {
      ok: false,
      message: resolvedOutput.message ?? "Unable to resolve subtitle output path.",
      subtitlePath: null,
      detectedLanguage: null,
      setupRequired: false
    };
  }
  const finalTargetPath = resolvedOutput.outputPath;
  const outputDir = path.dirname(finalTargetPath);

  const args = subGenXxl.buildGenerateArgs({
    input: movie.sourcePath,
    outputDir,
    model: options.model,
    modelsRoot: resolveSubGenModelsRoot(),
    language: options.language,
    // GPU switch: only pass --device when the operator enabled it AND an
    // NVIDIA card is present; otherwise FWXXL keeps its CPU default.
    device: options.gpu ? (subGenXxl.detectCudaDevice() ?? undefined) : undefined
  });

  return new Promise<SubtitleGenerationResult>((resolve) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = trackChildProcess(subGenXxl.spawnXxl(app, args) as ChildProcessWithoutNullStreams);
    } catch (error) {
      resolve({
        ok: false,
        message: (error as Error).message,
        subtitlePath: null,
        detectedLanguage: null,
        setupRequired: false
      });
      return;
    }

    let stdout = "";
    let stderr = "";
    // FWXXL r245.4 prints NO percent markers — only segment timestamps like
    // "[00:12.340 --> 00:15.020]". Map the latest segment start against the
    // video's duration for live progress; without this the queue sits at
    // "Starting" for the entire multi-hour CPU transcribe run.
    const segmentPattern = /\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\s*-->/;
    let durationSeconds =
      (options as SubtitleGenerationOptions & { durationSeconds?: number }).durationSeconds ?? 0;
    let lastReported = -1;
    const reportProgress = (text: string): void => {
      if (durationSeconds <= 0) return;
      const tail = text.slice(-400);
      const match = segmentPattern.exec(tail);
      if (!match) return;
      const seconds = Number(match[1]) * 60 + Number(match[2]);
      const percent = Math.floor((seconds / durationSeconds) * 100);
      if (!Number.isFinite(percent) || percent <= lastReported || percent >= 100) return;
      lastReported = percent;
      onProgress?.(Math.max(1, percent));
    };
    child.stdout.on("data", (chunk) => {
      const text = chunk.toString();
      stdout += text;
      reportProgress(text);
    });
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      reportProgress(text);
    });
    child.on("error", (error) => {
      resolve({
        ok: false,
        message: error.message,
        subtitlePath: null,
        detectedLanguage: null,
        setupRequired: false
      });
    });
    child.on("close", (code) => {
      if (code !== 0) {
        resolve({
          ok: false,
          message: tailOf(`${stderr}\n${stdout}`) || `Subtitle generation failed with exit code ${code}.`,
          subtitlePath: null,
          detectedLanguage: null,
          setupRequired: false
        });
        return;
      }

      try {
        // FWXXL writes `<input-basename>.srt` into --output_dir; move it onto
        // the naming-convention target when they differ.
        const producedPath = path.join(
          outputDir,
          `${path.basename(movie.sourcePath, path.extname(movie.sourcePath))}.srt`
        );
        if (!fs.existsSync(producedPath)) {
          throw new Error("Faster-Whisper-XXL finished but no subtitle file was written.");
        }
        if (path.resolve(producedPath) !== path.resolve(finalTargetPath)) {
          // Keep the subtitle already at the target instead of deleting it.
          preserveExistingFile(finalTargetPath);
          fs.renameSync(producedPath, finalTargetPath);
        }

        const languageMatch = /detected language\s*[:=]\s*([A-Za-z]+)/i.exec(stdout);
        const detectedLanguage = options.language !== "auto"
          ? options.language
          : (languageMatch ? normalizeDetectedLanguage(languageMatch[1]) : "und");
        database.upsertSubtitle(movie.id, finalTargetPath, detectedLanguage);
        resolve({
          ok: true,
          message: `Subtitle generated at ${finalTargetPath}`,
          subtitlePath: finalTargetPath,
          detectedLanguage,
          setupRequired: false
        });
      } catch (error) {
        resolve({
          ok: false,
          message: tailOf(stderr) || (error as Error).message,
          subtitlePath: null,
          detectedLanguage: null,
          setupRequired: false
        });
      }
    });
  });
}

/**
 * Recovers movie codes from the file path and persists them.
 *
 * Purely local: no network, no directory scan, no file moves. It exists because
 * earlier versions only looked at the filename, so a movie stored as
 * `snos-382-uncensored-leak/001011.mp4` was left with no code at all even though
 * the code was visible in its folder name. Rows whose stored code is a leftover
 * placeholder (`DVD-ID`) are included, since that value carries no information.
 *
 * Safe to run on every start: it only writes when a *different, usable* code is
 * found, and `UPDATE`-ing the same value costs nothing.
 */
function repairMovieVideoIds(): number {
  const candidates = database.listMoviesNeedingVideoIdRepair();
  let repaired = 0;

  for (const movie of candidates) {
    const recovered = extractVideoIdFromPath(movie.sourcePath);
    if (!recovered) continue;
    if (isOrganizationSentinel(recovered)) continue;
    if ((movie.videoId ?? "").trim() === recovered) continue;

    database.updateMovieVideoId(movie.id, recovered);
    repaired += 1;
  }

  return repaired;
}

function hasUsablePoster(movie: { posterUrl: string | null; posterSource: string; sourcePath: string; folderPath: string }): boolean {
  if (!movie.posterUrl) return false;
  if (movie.posterSource !== "local") return true;
  try {
    return existsSync(buildLocalPosterPath({ sourcePath: movie.sourcePath, folderPath: movie.folderPath }));
  } catch {
    return true;
  }
}

async function backfillMoviePosters(
  movieIds: string[],
  options?: {
    forceRefresh?: boolean;
  }
): Promise<PosterBackfillSummary> {
  const summary = emptyPosterBackfillSummary(movieIds.length);
  const metadataSettings = database.getMetadataSettings();
  const forceRefresh = options?.forceRefresh ?? false;

  for (let index = 0; index < movieIds.length; index += 1) {
    const movieId = movieIds[index];
    const movie = database.getMovie(movieId);
    if (!movie) {
      summary.skipped += 1;
      summary.errors.push(`${movieId} - Movie not found.`);
      continue;
    }

    // Gentle artwork must not be generated (or its title echoed in progress)
    // while the session is locked. Callers that pass IDs directly are gated
    // here, not only in the list handlers.
    if (!canAccessMovie(movie.libraryMode, gentleUnlocked)) {
      summary.skipped += 1;
      continue;
    }

    // Archived rows still need to be selectable as "no poster", but spending a
    // scan pass trying to open a file that is not on disk only produces noise.
    if (movie.sourceMissing) {
      summary.skipped += 1;
      continue;
    }

    if (movie.posterUrl && !forceRefresh && hasUsablePoster(movie)) {
      summary.skipped += 1;
      continue;
    }

    emitScanProgress({
      stage: "processing",
      mode: "all",
      currentRoot: movie.folderPath,
      currentFile: movie.sourcePath,
      processedFiles: index,
      totalFiles: movieIds.length,
      imported: 0,
      skipped: summary.skipped,
      message: `Generating poster for ${movie.title}`
    });

    try {
      const posterUrl = await enrichMoviePoster(database, movie.id, metadataSettings, {
        forceRefresh,
        onProgress: emitScanProgress,
        progress: {
          stage: "processing",
          mode: "all",
          currentRoot: movie.folderPath,
          currentFile: movie.sourcePath,
          processedFiles: index,
          totalFiles: movieIds.length,
          imported: 0,
          skipped: summary.skipped,
          message: `Generating poster for ${movie.title}`
        }
      });

      if (posterUrl) {
        summary.updated += 1;
      } else {
        summary.skipped += 1;
      }
    } catch (error) {
      summary.skipped += 1;
      summary.errors.push(
        `${movie.sourcePath} - ${error instanceof Error ? error.message : "Poster backfill failed."}`
      );
    }
  }

  emitScanProgress({
    stage: "completed",
    mode: "all",
    currentRoot: null,
    currentFile: null,
    processedFiles: movieIds.length,
    totalFiles: movieIds.length,
    imported: summary.updated,
    skipped: summary.skipped,
    message: summary.updated > 0 ? "Poster backfill completed." : "Poster backfill finished."
  });

  return summary;
}

// SubtitleCat search/parse lives in services/subtitleCat.ts — shared with the
// scanner's auto-download so there is one parser to keep in sync with the
// site's markup.

// Every renderer-callable handler goes through this wrapper instead of a bare
// ipcMain.handle. It enforces that the invocation came from the main app
// window's top frame — the player popup and the in-app browser have their own
// windows/sessions, and a compromised external page must never be able to
// invoke library operations (delete, move, ffmpeg runs, settings writes…).
// Set once registerHandlers() creates the detached player, so player-scoped
// IPC can accept that window without loosening every other handler.
let getPlayerWebContents: (() => Electron.WebContents | null) | null = null;

function guardedHandle<A extends unknown[]>(
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: A) => unknown,
  scope: "main" | "player" | "either" = "main"
): void {
  ipcMain.handle(channel, (event, ...args: A) => {
    const fromMain = event.sender === mainWindow?.webContents;
    const fromPlayer = event.sender === getPlayerWebContents?.();
    // The detached player loads the SAME first-party renderer bundle as the
    // main window (index.html?playerWindow=1), so its boot effects call the
    // same APIs (movies:list, app:getState, ...). Restricting "main" scope to
    // the main window made the player window throw on boot and never mount
    // its <video>. The untrusted surface is the in-app-browser WebContentsView
    // (a different sender/session) — it is still rejected here.
    const fromApp = fromMain || fromPlayer;
    const allowed = scope === "player" ? fromPlayer : fromApp;
    if (!allowed) {
      const where = scope === "player" ? "player" : "app or player";
      throw new Error(`Channel ${channel} is only available from the ${where} window.`);
    }
    return handler(event, ...args);
  });
}

function registerHandlers(): void {
  require("../services/deviceShare.cjs").registerDeviceSharing({ app, ipcMain, getDatabase: () => database, getWindow: () => mainWindow });
  const browser = require("../services/inAppBrowser.cjs").createInAppBrowser({ app, BrowserWindow, WebContentsView, ipcMain, session, shell });
  guardedHandle("app:openBrowser", (event) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Open the browser from the main app window.");
    browser.open();
  });
const playerWindow = require("../services/playerWindow.cjs").createPlayerWindow({app:app, BrowserWindow:BrowserWindow, ipcMain:ipcMain, path:path, database, getMainWindow:()=>mainWindow, isGentleUnlocked:()=>gentleUnlocked, sendMovie:(window: BrowserWindowType,movie: MovieRecord | null)=>window.webContents.send("player:windowMovie",movie)});
// The detached player is its own BrowserWindow. Media/subtitle/file-URL IPC
// must be reachable from BOTH the main window (inline popup player) and the
// detached player window — otherwise loadInlineMovie() cannot obtain a video
// URL and the player sits there with no picture. Window-chrome IPC is the
// reverse: only the player window itself may drive minimize/frameless/etc.
getPlayerWebContents = () => playerWindow.getWindow()?.webContents ?? null;
guardedHandle("player:openWindow",playerWindow.open);
guardedHandle("player:getWindowMovie",playerWindow.getMovie,"player");
guardedHandle("player:setFrameless",playerWindow.setFrameless,"player");
guardedHandle("player:windowAction",playerWindow.windowAction,"player");
    guardedHandle("settings:getGentleShortcut", async () => {
      return database.getGentleShortcut();
    });

  guardedHandle("settings:setGentleShortcut", async (_event, shortcut: string) => {
    database.setGentleShortcut(shortcut);
    return true;
  });

  guardedHandle("gentle:toggle", async () => {
    toggleGentleUnlocked("button");
    return buildShellState();
  });

  guardedHandle("settings:verifyGentlePin", async (_event, pin: string) => {
    const ok = database.verifyGentlePin(pin);
    const message = ok
      ? "Gentle library unlocked with PIN."
      : "Incorrect PIN.";

    if (ok) {
      gentleUnlocked = true;
      broadcastGentleState(message);
    }

    return { ok, message };
  });

  guardedHandle("settings:getThemeMode", async () => {
    return database.getThemeMode();
  });

  guardedHandle("settings:setThemeMode", async (_event, themeMode: "dark" | "light") => {
    database.setThemeMode(themeMode);
    return buildShellState();
  });

  guardedHandle("settings:getTitleLanguage", async () => {
    return database.getTitleLanguage();
  });

  guardedHandle("settings:setTitleLanguage", async (_event, language: TitleLanguage) => {
    database.setTitleLanguage(language === "en" || language === "zh" ? language : "original");
    return buildShellState();
  });

  guardedHandle("settings:getUiLanguage", async () => {
    return database.getUiLanguage();
  });

  guardedHandle("settings:setUiLanguage", async (_event, language: UiLanguage) => {
    database.setUiLanguage(language === "zh" ? "zh" : "en");
    return buildShellState();
  });

  guardedHandle("settings:setDisplayName", async (_event, name: string) => {
    database.setDisplayName(typeof name === "string" ? name : "");
    return buildShellState();
  });

  guardedHandle("settings:setMovieLabelMode", async (_event, mode: MovieLabelMode) => {
    database.setMovieLabelMode(mode === "title" || mode === "filename" ? mode : "display-name");
    return buildShellState();
  });

  // Multi-select tile label: the renderer sends the ticked fields in display
  // order. Sanitising lives in the database layer (normalizeMovieLabelFields),
  // so a stale or hostile payload can never blank out a card.
  guardedHandle("settings:setMovieLabelFields", async (_event, fields: unknown) => {
    database.setMovieLabelFields(fields);
    return buildShellState();
  });

  guardedHandle("app:getState", async () => buildShellState());

  // ── Guards chain state (Settings → System) ─────────────────────────────────
  // The renderer never reads the log from disk itself; main verifies the
  // tamper-evident chain at read time through the same replay the doc-drift
  // lint performs, so the GUI shows the state npm test would compute.
  guardedHandle("guards:getChainState", async () => readGuardsChainState());

  // Per-segment breakdown of the same verified replay — null when the chain
  // is broken, so the GUI can never render an unverified history.
  guardedHandle("guards:listSegments", async () => readGuardsChainSegments());

  guardedHandle("settings:saveMetadata", async (_event, settings: MetadataSettings) => {
    database.setMetadataSettings(settings);
    return buildShellState();
  });

  ipcMain.handle(
    "settings:saveOrganization",
    async (_event, settings: OrganizationSettings) => {
      database.setOrganizationSettings(settings);
      return buildShellState();
    }
  );

      const removeMovieEntries = require("../services/movieRemoval.cjs").createMovieRemover({ database, isGentleUnlocked: () => gentleUnlocked, trash: (file: string) => shell.trashItem(require("../services/longPath.cjs").forFileSystem(file)), deletePermanently: async (file: string) => { await fsp.unlink(require("../services/longPath.cjs").forFileSystem(file)); }, confirm: async (request: { title: string; message: string; detail: string; button: string }) => { const result = await dialog.showMessageBox(mainWindow!, { type: "warning", title: request.title, message: request.message, detail: request.detail, buttons: ["Cancel", request.button], defaultId: 0, cancelId: 0, noLink: true }); return result.response === 1; } });
    guardedHandle("movies:remove", async (event, ids: string[], action: "library" | "trash" | "delete-permanently") => { if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app."); if (activeScanToken || movieRenamer.isBusy()) throw new Error("Wait for the scan or rename to finish before removing movies."); return removeMovieEntries(ids, action); });
    guardedHandle("movies:removeNoPosterNonAv", async (event) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      if (activeScanToken || movieRenamer.isBusy()) throw new Error("Wait for the scan or rename to finish before removing movies.");
      const targets = database.listNoPosterNonAvIds(gentleUnlocked);
      if (targets.length === 0) return { removed: [], failed: [], cancelled: false };
      return removeMovieEntries(targets.map((target) => target.id), "library");
    });
    guardedHandle("movies:removePortrait", async (event) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      if (activeScanToken || movieRenamer.isBusy()) throw new Error("Wait for the scan or rename to finish before removing movies.");
      const found = await require("../services/portraitVideo.cjs").findPortraitMovies({
        database,
        probeVideoFile,
        includeGentle: gentleUnlocked
      });
      if (found.ids.length === 0) return { removed: [], failed: [], cancelled: false, ...found };
      const outcome = await removeMovieEntries(found.ids, "library");
      return { ...outcome, ...found };
    });
    guardedHandle("settings:getFtsHealth", (event) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      return database.getFtsHealth();
    });
    guardedHandle("settings:rebuildFtsIndex", (event) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      return database.rebuildFtsIndexNow();
    });
    guardedHandle("movies:sweepMissing", async (event) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      // sweepMissingMovies also re-syncs the search index.
      return database.sweepMissingMovies();
    });
    guardedHandle("movies:forgetMissing", async (event, movieId: string) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      // Only allow forgetting rows that are *currently* missing — a fresh check,
      // not a client-trusted flag, so a compromised renderer can't use this
      // channel to delete arbitrary registered movies.
      const missing = database.listMissingMovies();
      if (!missing.some((movie) => movie.id === movieId)) {
        return { deleted: false };
      }
      database.deleteMovie(movieId);
      return { deleted: true };
    });
    guardedHandle("movies:relinkMissing", async (event, movieId: string): Promise<RelinkMissingResult> => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      // The caller supplies only a movie id: the file picker runs here in main.
      const movie = database.getMovie(movieId);
      if (!movie) {
        return { ok: false, sourcePath: null, error: "Movie not found." };
      }
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: `Relink "${movie.title}" to its new video file`,
        properties: ["openFile"],
        filters: [{ name: "Video files", extensions: VIDEO_EXTENSIONS.map((ext) => ext.slice(1)) }]
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, sourcePath: null, error: null }; // user cancelled
      }
      const chosenPath = result.filePaths[0];
      if (!existsSync(chosenPath)) {
        return { ok: false, sourcePath: null, error: "Selected file does not exist." };
      }
      const extension = path.extname(chosenPath).toLowerCase();
      if (!VIDEO_EXTENSIONS.includes(extension)) {
        return {
          ok: false,
          sourcePath: null,
          error: `Not a video file (${VIDEO_EXTENSIONS.join(", ")}).`
        };
      }
      const relinked = database.relinkMovieSourcePath(movieId, {
        sourcePath: chosenPath,
        folderPath: path.dirname(chosenPath)
      });
      return relinked
        ? { ok: true, sourcePath: chosenPath, error: null }
        : { ok: false, sourcePath: null, error: "Movie not found." };
    });
    guardedHandle("movies:batchRelinkMissing", async (event, ids: string[]): Promise<BatchRelinkResult> => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string" || !id)) {
        throw new Error("Choose at least one movie to relink.");
      }
      if (ids.length > 500) throw new Error("Relink at most 500 movies at a time.");
      const requested = new Set(ids);
      const missing = database.listMissingMovies().filter((movie) => requested.has(movie.id));
      if (missing.length === 0) return { attempted: [], relinked: [], error: null };

      const choice = await dialog.showOpenDialog(mainWindow!, {
        title: `Choose the folder containing ${missing.length} relocated video(s)`,
        properties: ["openDirectory", "createDirectory"]
      });
      if (choice.canceled || choice.filePaths.length === 0) {
        return { attempted: missing.map((movie) => movie.id), relinked: [], error: null };
      }

      const relinked: string[] = [];
      await relinkMissing(database, missing, {
        roots: [choice.filePaths[0]],
        excludedPaths: [],
        canRun: () => true,
        onRelinked: (movie) => relinked.push(movie.id)
      });
      return { attempted: missing.map((movie) => movie.id), relinked, error: null };
    });
    guardedHandle("movies:trim", async (event, movieId: string, options: { startSeconds?: number; endSeconds?: number | null; crf?: number }) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      if (activeScanToken || movieRenamer.isBusy()) throw new Error("Wait for the scan or rename to finish before trimming movies.");
      const movie = database.getMovie(movieId);
      if (!movie) throw new Error("Movie not found.");
      // The trim service replaces the video file in place; the sidecar
      // `<stem>.poster.jpg` keeps its name, so the existing poster stays valid.
      return require("../services/movieTrim.cjs").trimMovieFile({
        sourcePath: movie.sourcePath,
        startSeconds: options?.startSeconds ?? 0,
        endSeconds: options?.endSeconds ?? null,
        crf: options?.crf ?? 23
      });
    });
const linkActressMovies = require("../services/actressMovies.cjs").createActressMovieLinker({ database, isGentleUnlocked: () => gentleUnlocked });
    guardedHandle("actress:linkMovies", async (event, name: string, ids: string[]) => { if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app."); if (activeScanToken) throw new Error("Wait for the scan to finish before linking movies."); return linkActressMovies(name, ids); });
    let actressRescan: Promise<ActressMetadataRescanSummary> | undefined;
    guardedHandle("actress:rescanMetadata", async (event) => {
      if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error("Unavailable outside the main app.");
      if (activeScanToken) throw new Error("Wait for the library scan to finish.");
      actressRescan ??= Promise.resolve(require("../services/actressMetadataRescan.cjs").rescanActressMetadata(database, {
        isGentleUnlocked: () => gentleUnlocked, parseNfoXml
      })).finally(() => { actressRescan = undefined; });
      return actressRescan;
    });
    guardedHandle("movies:summary", (event) => { if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app."); return require("../services/librarySummary.cjs").librarySummary(database, gentleUnlocked); });
    guardedHandle("movies:list", async (_event, args?: { query?: string; mode?: LibraryMode; limit?: number; offset?: number; sortMode?: SortMode; shuffleSeed?: number; format?: VideoFormatFilter }) => {
    const movies = database.listMovies({
      includeGentle: gentleUnlocked,
            mode: args?.mode === "gentle" ? "gentle" : args?.mode === "normal" ? "normal" : undefined,
      query: args?.query ?? "",
      format: args?.format === "mp4" || args?.format === "other" ? args.format : undefined,
      shuffleSeed: typeof args?.shuffleSeed === "number" ? args.shuffleSeed : 0,
      limit: args?.limit ?? 200,
      offset: args?.offset ?? 0,
      sortMode: args?.sortMode
    });
    return movies.map((movie) =>
      movie.posterUrl && !hasUsablePoster(movie)
        ? { ...movie, posterUrl: null, posterSource: "none" as const }
        : movie
    );
  });

  guardedHandle("movies:count", async (_event, args?: { query?: string; mode?: LibraryMode; format?: VideoFormatFilter }) => {
    return database.countMovies({
      includeGentle: gentleUnlocked,
            mode: args?.mode === "gentle" ? "gentle" : args?.mode === "normal" ? "normal" : undefined,
      query: args?.query ?? "",
      format: args?.format === "mp4" || args?.format === "other" ? args.format : undefined
    });
  });

  guardedHandle("movies:modeCounts", async (_event, args?: { query?: string; format?: VideoFormatFilter }) => {
    return database.countMoviesByMode({
      includeGentle: gentleUnlocked,
      query: args?.query ?? "",
      format: args?.format === "mp4" || args?.format === "other" ? args.format : undefined
    });
  });

  // Always returns all movies from both modes — used for actress directory
  guardedHandle("movies:selectModeIds", (_event, mode: LibraryMode) => {
    return require("../services/modeSelection.cjs").selectModeIds(database, mode, gentleUnlocked);
  });
  guardedHandle("movies:listAll", async () => {
    const movies = database.listMovies({ includeGentle: gentleUnlocked, query: "", limit: 99999, offset: 0 });
    return movies.map((movie) =>
      movie.posterUrl && !hasUsablePoster(movie)
        ? { ...movie, posterUrl: null, posterSource: "none" as const }
        : movie
    );
  });

  // ── Backup all movies ──────────────────────────────────────────────────────
  // Copies every catalogued movie (video + sidecars) into one folder. The
  // Gentle gate is applied here, in the main process, exactly like the other
  // bulk enumerations: a locked session can only ever back up Normal rows.
  const backupMayAccess = (id: string): boolean => {
    const movie = database.getMovie(id);
    return Boolean(movie) && canAccessMovie(movie!.libraryMode, gentleUnlocked);
  };

  guardedHandle("backup:summary", (_event, movieIds?: string[]): BackupSummary => {
    const backup = createLibraryBackup({ resolveDatabase: () => database, isGentleUnlocked: () => gentleUnlocked });
    const ids = Array.isArray(movieIds) && movieIds.length > 0 ? movieIds.filter(backupMayAccess) : undefined;
    return backup.summary(ids);
  });

  guardedHandle("backup:pickDestination", async (event) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Choose a folder for the backup",
      properties: ["openDirectory", "createDirectory"]
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  guardedHandle("backup:run", async (event, request: BackupRequest): Promise<BackupResult> => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    if (activeBackup) throw new Error("A backup is already running. Wait for it to finish or cancel it first.");
    if (activeScanToken) throw new Error("Wait for the running scan to finish before backing up.");
    const requestedIds = (request?.movieIds ?? []).filter(backupMayAccess);
    if (request?.movieIds && request.movieIds.length > 0 && requestedIds.length === 0) {
      throw new Error("None of the selected movies can be backed up in this session.");
    }
    const backup = createLibraryBackup({
      resolveDatabase: () => database,
      isGentleUnlocked: () => gentleUnlocked,
      onProgress: (progress: BackupProgress) => mainWindow?.webContents.send("backup:progress", progress)
    });
    activeBackup = backup;
    try {
      return await backup.run({ destination: request?.destination, movieIds: requestedIds.length > 0 ? requestedIds : undefined });
    } finally {
      activeBackup = null;
    }
  });

  // Catalog-only export: a few MB of JSON instead of many GB of video, for
  // the case where the catalog itself is what needs a safety net.
  guardedHandle("backup:exportManifest", async (event, request: BackupRequest): Promise<BackupManifestResult> => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    const requestedIds = (request?.movieIds ?? []).filter(backupMayAccess);
    if (request?.movieIds && request.movieIds.length > 0 && requestedIds.length === 0) {
      throw new Error("None of the selected movies can be exported in this session.");
    }
    const backup = createLibraryBackup({ resolveDatabase: () => database, isGentleUnlocked: () => gentleUnlocked });
    return backup.writeManifest({ destination: request?.destination, movieIds: requestedIds.length > 0 ? requestedIds : undefined });
  });

  guardedHandle("backup:cancel", () => {
    activeBackup?.cancel();
    return { cancelled: activeBackup !== null };
  });

  // ── Catalog snapshot: the small backup ───────────────────────────────────
  // Writes one gzip'd JSON file of catalog rows instead of copying media, so
  // a safety net costs a couple of MB rather than a second copy of the
  // library. Restore replaces the catalog and rebuilds the search index.
  const snapshotService = () =>
    createCatalogSnapshot({
      resolveDatabase: () => database,
      isGentleUnlocked: () => gentleUnlocked,
      // Snapshot rows are raw database rows, so the mode arrives snake_cased.
      isMovieAllowed: (movie: { library_mode?: string }) =>
        canAccessMovie((movie.library_mode ?? "normal") as "normal" | "gentle", gentleUnlocked)
    });

  guardedHandle("backup:snapshotWrite", async (event, request: { destination?: string; fileName?: string }): Promise<CatalogSnapshotWriteResult> => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    return snapshotService().write({ destination: request?.destination, fileName: request?.fileName });
  });

  guardedHandle("backup:snapshotList", async (event, folder?: string): Promise<CatalogSnapshotFile[]> => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    if (!folder) return [];
    return snapshotService().list(folder);
  });

  guardedHandle("backup:snapshotInspect", async (event, file?: string): Promise<CatalogSnapshotInspectResult> => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    return snapshotService().inspect(file);
  });

  guardedHandle("backup:snapshotRestore", async (event, request: { file?: string }): Promise<CatalogSnapshotRestoreResult> => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    if (activeScanToken) throw new Error("Wait for the running scan to finish before restoring a backup.");
    if (activeBackup) throw new Error("Wait for the running backup to finish before restoring.");
    return snapshotService().restore({ file: request?.file });
  });

  guardedHandle("backup:pickSnapshotFile", async (event) => {
    if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Choose a catalog snapshot to restore",
      properties: ["openFile"],
      filters: [{ name: "Catalog snapshot", extensions: ["gz"] }]
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });

  guardedHandle("movies:ensurePosters", async (_event, movieIds: string[]) => {
    const dedupedIds = Array.from(new Set(movieIds)).filter(Boolean);
    return backfillMoviePosters(dedupedIds);
  });

  guardedHandle("movies:refreshPosters", async (_event, movieIds: string[]) => {
    const dedupedIds = Array.from(new Set(movieIds)).filter(Boolean);
    return backfillMoviePosters(dedupedIds, {
      forceRefresh: true
    });
  });

  guardedHandle("movies:backfillPosters", async () => {
    // Cover the whole visible library, not just the first 200 default page.
    const movieIds = database
      .listMovies({
        includeGentle: gentleUnlocked,
        query: "",
        limit: Number.MAX_SAFE_INTEGER,
        offset: 0
      })
      .filter((movie) => !hasUsablePoster(movie))
      .map((movie) => movie.id);

    return backfillMoviePosters(movieIds);
  });

  guardedHandle("movies:pickScan", async (_event, scanOptions: ScanAutomationOptions) => {
    const targetMode = resolveTargetMode(scanOptions);
    if (targetMode === "gentle" && !gentleUnlocked) throw new Error("Unlock Gentle mode before scanning into it.");
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ["openDirectory", "createDirectory"]
    });

    if (result.canceled || result.filePaths.length === 0) {
      emitScanProgress(buildCancelledProgress(targetMode));
      return emptyScanSummary();
    }
    // The picked folder is the SOURCE — don't save it as a library root.
    // Files will be moved into the configured library path (from organization settings).
    // If no library path is configured, the source folder acts as the de-facto root.
    // However, also update roots for completeness (merge logic from incoming branch):
    const currentRoots = database.getRoots();
    const nextRoots = {
      ...currentRoots,
      [targetMode]: Array.from(
        new Set([
          ...normalizeRootList(currentRoots[targetMode]),
          ...result.filePaths
        ])
      )
    };
    database.setRoots(nextRoots);
    const rootsToScan: LibraryRoots =
      targetMode === "normal"
        ? { normal: result.filePaths, gentle: [] }
        : { normal: [], gentle: result.filePaths };

    if (libraryMove.isBusy() || movieRenamer.isBusy()) throw new Error("Wait for the file operation to finish before scanning.");

    activeScanToken = createCancelToken();
    try {
      const summary = await scanLibraries(database, rootsToScan, {
        mode: targetMode,
        onProgress: emitScanProgress,
        scanOptions,
        cancelToken: activeScanToken
      });
      if (!summary.cancelled) {
        database.appendScanHistory(summary);
        for (const movie of database.listMovies({ includeGentle: gentleUnlocked, limit: Number.MAX_SAFE_INTEGER })) mediaProcessingQueue.enqueueAutomatic(movie.id);
      }
      return summary;
    } finally {
      activeScanToken = null;
    }
  });

  guardedHandle("movies:scanWholeSystem", async (_event, options: ScanAutomationOptions) => {
    if (activeScanToken) throw new Error("A scan is already running.");
    const mode = resolveTargetMode(options);
    if (mode === "gentle" && !gentleUnlocked) throw new Error("Unlock Gentle mode before scanning into it.");
    const scanner = require("../services/wholeSystemScan.cjs");
    if (libraryMove.isBusy() || movieRenamer.isBusy()) throw new Error("Wait for the file operation to finish before scanning.");
    activeScanToken = createCancelToken();
    emitScanProgress({ stage: "preparing", mode, currentRoot: null, currentFile: null, processedFiles: 0, totalFiles: 0, imported: 0, skipped: 0, message: "Whole-system scan: finding connected drives..." });
    try {
      const roots = await scanner.connectedDrives({ cancelToken: activeScanToken });
      const summary = await scanner.scanWholeSystem(database, { roots, resolveLongPath: options?.resolveLongPath !== false, autoDownloadSubtitleFromSubtitleCat: Boolean(options?.autoDownloadSubtitleFromSubtitleCat), preferredSubtitleLanguage: options?.preferredSubtitleLanguage || "en", validateComplete: options?.importOnlyCompleteVideos !== false, skipPortraitVideos: options?.skipPortraitVideos !== false, autoConvertToMp4: Boolean(options?.autoConvertToMp4), autoResolveDuplicates: Boolean(options?.autoResolveDuplicates), javOnly: options?.javOnly !== false, mode, cancelToken: activeScanToken, onProgress: emitScanProgress, excludedPaths: [app.getPath("userData")] });
      if (!summary.cancelled) {
        database.appendScanHistory(summary);
        for (const movie of database.listMovies({ includeGentle: gentleUnlocked, limit: Number.MAX_SAFE_INTEGER })) mediaProcessingQueue.enqueueAutomatic(movie.id);
      }
      return summary;
    } catch (error) {
      emitScanProgress({ stage: "cancelled", mode, currentRoot: null, currentFile: null, processedFiles: 0, totalFiles: 0, imported: 0, skipped: 0, message: error instanceof Error ? error.message : "Whole-system scan stopped." });
      throw error;
    } finally { activeScanToken = null; }
  });
  guardedHandle("movies:scan", async (_event, options?: ScanAutomationOptions) => {
    if (libraryMove.isBusy() || movieRenamer.isBusy()) throw new Error("Wait for the file operation to finish before scanning.");
    activeScanToken = createCancelToken();
    try {
      const summary = await scanLibraries(database, scanRootsForSession(database.getRoots(), gentleUnlocked), {
        mode: "all",
        onProgress: emitScanProgress,
        scanOptions: options ?? DEFAULT_SCAN_OPTIONS,
        cancelToken: activeScanToken
      });
      if (!summary.cancelled) {
        database.appendScanHistory(summary);
        for (const movie of database.listMovies({ includeGentle: gentleUnlocked, limit: Number.MAX_SAFE_INTEGER })) mediaProcessingQueue.enqueueAutomatic(movie.id);
      }
      return summary;
    } finally {
      activeScanToken = null;
    }
  });

  const libraryMove = require("../services/libraryMove.cjs").createLibraryMove({
    database, dialog: dialog, moveMovie: moveMovieToMode,
    getWindow: () => mainWindow, isUnlocked: () => gentleUnlocked, isScanning: () => Boolean(activeScanToken) || movieRenamer.isBusy()
  });
  guardedHandle("movies:moveMode", (event, id, mode) => libraryMove.run(event, [id], mode));
  guardedHandle("movies:batchMoveMode", libraryMove.run);
  const movieRenamer = require("../services/movieRename.cjs").createMovieRenamer({
    database, dialog: dialog, getWindow: () => mainWindow, isUnlocked: () => gentleUnlocked,
    canRename: () => !activeScanToken && !libraryMove.isBusy()
  });
  guardedHandle("movies:renameFile", movieRenamer.rename);
  guardedHandle("movies:autoRenameJav", (event, ids: string[]) => movieRenamer.autoRenameFromJavDatabase(event, ids));
  const libraryMoveToFolder = require("../services/libraryMoveToFolder.cjs").createLibraryMoveToFolder({
    database, dialog: dialog, getWindow: () => mainWindow,
    isUnlocked: () => gentleUnlocked,
    isScanning: () => Boolean(activeScanToken) || libraryMove.isBusy() || movieRenamer.isBusy()
  });
  guardedHandle("movies:moveToFolder", libraryMoveToFolder.run);

  guardedHandle("movies:setDisplayName", async (_event, id: string, displayName: string) => {
    database.setMovieDisplayName(id, typeof displayName === "string" ? displayName : "");
    return true;
  });
  guardedHandle("movies:setTitles", async (_event, id: string, titles: { titleEn?: string | null; titleZh?: string | null }) => {
    const safe = titles && typeof titles === "object" ? titles : {};
    database.setMovieTitles(id, {
      titleEn: typeof safe.titleEn === "string" || safe.titleEn === null ? safe.titleEn : undefined,
      titleZh: typeof safe.titleZh === "string" || safe.titleZh === null ? safe.titleZh : undefined
    });
    return true;
  });
  guardedHandle("scan:cancel", () => {
    if (activeScanToken) {
      activeScanToken.cancelled = true;
    }
  });

  guardedHandle("library:addRoot", async (_event, mode: LibraryMode) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ["openDirectory", "createDirectory"]
    });

    if (!result.canceled && result.filePaths.length > 0) {
      const roots = database.getRoots();
      database.setRoots({
        ...roots,
        [mode]: Array.from(
          new Set([
            ...normalizeRootList(roots[mode]),
            ...result.filePaths
          ])
        )
      });
    }

    return buildShellState();
  });

  guardedHandle("settings:pickLibraryFolder", async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Choose library storage folder",
      properties: ["openDirectory", "createDirectory"]
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0];
  });

  guardedHandle("shell:openFile", async (_event, filePath: string) => {
    await shell.openPath(filePath);
  });

  guardedHandle("shell:openWithPlayer", async (_event, playerId: "emby" | "kodi", filePath: string) => {
    const players = require("../services/externalPlayers.cjs");
    const result = players.openWithPlayer(playerId, filePath);
    if (!result.ok && result.url) await shell.openExternal(result.url);
    return result;
  });

  guardedHandle("shell:showInFolder", (_event, filePath: string) => {
    shell.showItemInFolder(filePath);
  });

  ipcMain.handle(
    "duplicates:resolve",
    async (event, keepPath: string, deletePaths: string[]) => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      return resolveDuplicateGroup({
        database,
        keepPath,
        deletePaths,
        // Gentle state is owned by the main process. A renderer-supplied
        // "unlocked" flag is never consulted, so a compromised renderer
        // cannot delete Gentle files by claiming the library is unlocked.
        isGentleUnlocked: () => gentleUnlocked
      });
    }
  );

  ipcMain.handle(
    "duplicates:autoResolveAffected",
    async (event, ids: string[]): Promise<DuplicateAutoResolveResult> => {
      if (event.sender !== mainWindow?.webContents) throw new Error("Unavailable outside the main app.");
      if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !id)) {
        throw new Error("Invalid movie ids for duplicate resolution.");
      }
      const groups = findCatalogDuplicateGroups(database, ids);
      const result: DuplicateAutoResolveResult = { groups: groups.length, deleted: 0, blocked: 0, failed: [] };
      for (const group of groups) {
        for (const id of group.samePathIds) {
          try {
            database.deleteMovie(id);
            result.deleted += 1;
          } catch (error) {
            result.failed.push({ path: group.keepPath, error: error instanceof Error ? error.message : "Catalog row not removed." });
          }
        }
        if (group.deletePaths.length === 0) continue;
        const resolved = await resolveDuplicateGroup({
          database,
          keepPath: group.keepPath,
          deletePaths: group.deletePaths,
          isGentleUnlocked: () => gentleUnlocked
        });
        result.deleted += resolved.deleted;
        result.blocked += resolved.blocked;
        result.failed.push(...resolved.failed);
      }
      return result;
    }
  );

  guardedHandle("auth:toggleGentle", async () => {
    gentleUnlocked = !gentleUnlocked;
    return buildShellState();
  });

  guardedHandle("auth:unlockGentle", async (_event, pin: string) => {
    const ok = database.verifyGentlePin(pin);
    const message = ok
      ? "Gentle library unlocked with PIN."
      : "Incorrect PIN.";

    if (ok) {
      gentleUnlocked = true;
      broadcastGentleState(message);
    }

    return { ok, message };
  });

  guardedHandle("actress:getPhotos", async () => {
    return database.getAllActressPhotos();
  });

  guardedHandle("actress:getRegions", async () => {
    return database.getActressRegions();
  });

  guardedHandle("actress:getAliases", async () => {
    return database.getActressAliases();
  });

  guardedHandle("actress:getRegion", async (_event, name: string) => {
    return database.getActressRegion(name);
  });

  guardedHandle("actress:listPhotos", async (_event, name: string) => {
    return database.getActressPhotos(name);
  });

  guardedHandle("actress:refreshPhotos", async () => {
    const { enrichActressPhotos, enrichActressAliases } = await import("../services/metadataService.js");
    const allMovies = database.listMovies({ includeGentle: gentleUnlocked, includeMissing: true, query: "", limit: Number.MAX_SAFE_INTEGER });
    const names = new Set<string>();
    for (const movie of allMovies) {
      for (const name of movie.actresses) {
        if (name.trim()) names.add(name);
      }
    }
    await enrichActressPhotos(database, Array.from(names));
    await enrichActressAliases(database, Array.from(names));
    return database.getAllActressPhotos();
  });

  guardedHandle("actress:setPhoto", async (_event, name: string) => {
    // Let the user pick an image file and store a file:// URL in DB
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: `Choose photo for ${name}`,
      properties: ["openFile"],
      filters: [
        { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return database.getAllActressPhotos();
    }

    const picked = result.filePaths[0];
    const normalized = picked.replace(/\\/g, "/");
    const url = `file:///${normalized}`;
    database.addActressPhoto(name, url);
    database.setActressPhoto(name, url);
    return database.getAllActressPhotos();
  });

  guardedHandle("actress:setRegion", async (_event, name: string, region: string) => {
    database.setActressRegion(name, region);
    return database.getActressRegions();
  });

  guardedHandle("actress:removePhoto", async (_event, name: string, photoUrl?: string) => {
    database.removeActressPhoto(name, photoUrl);
    return database.getAllActressPhotos();
  });

  guardedHandle("actress:setPrimaryPhoto", async (_event, name: string, photoUrl: string) => {
    database.setPrimaryActressPhoto(name, photoUrl);
    return database.getAllActressPhotos();
  });

  guardedHandle("player:fetchSubtitles", async (_event, dvdId: string): Promise<OnlineSubtitleResult[]> => {
    return fetchSubtitleCatResults(dvdId);
  }, "either");

  guardedHandle("player:downloadSubtitle", async (_event, url: string): Promise<string | null> => {
    try {
      if (url.startsWith("file://")) {
        return await fsp.readFile(fileURLToPath(url), "utf8");
      }

      if (url.startsWith("mla-media:")) {
        const filePath = fileURLToPath(url.replace(/^mla-media:/, "file:"));
        return await fsp.readFile(filePath, "utf8");
      }

      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        }
      });
      if (!response.ok) return null;
      return await response.text();
    } catch {
      return null;
    }
  }, "either");

  ipcMain.handle(
    "player:installSubtitle",
    async (_event, movieId: string, language: string, content: string): Promise<string> => {
      const movie = database.getMovie(movieId);
      if (!movie) {
        throw new Error("Movie not found.");
      }

      const targetPath = buildTargetSubtitlePath({
        directory: movie.folderPath,
        title: movie.title,
        year: movie.year,
        videoId: movie.videoId,
        actresses: movie.actresses,
        modelName: movie.videoId?.split("-")[0] ?? null,
        language,
        extension: ".srt",
        subtitleCount: Math.max(movie.subtitles.length + 1, 1),
        resolveLongPath: true,
        organizationSettings: database.getOrganizationSettings()
      });

      await fsp.mkdir(path.dirname(targetPath), { recursive: true });
      await fsp.writeFile(targetPath, content, "utf8");
      database.upsertSubtitle(movieId, targetPath, language);
      return targetPath;
    }
  );

  guardedHandle("player:getSettings", () => {
    return database.getPlayerSettings();
  }, "either");

  guardedHandle("player:saveSettings", (_event, settings: PlayerSettings) => {
    database.setPlayerSettings(settings);
    return settings;
  }, "either");

  guardedHandle("player:getPlaybackCheckpoint", (_event, movieId: string) => {
    return database.getPlaybackCheckpoint(movieId);
  }, "either");

  guardedHandle("player:savePlaybackCheckpoint", (_event, movieId: string, positionSeconds: number) => {
    return database.savePlaybackCheckpoint(movieId, positionSeconds);
  }, "either");

  guardedHandle("player:clearPlaybackCheckpoint", (_event, movieId: string) => {
    database.clearPlaybackCheckpoint(movieId);
  }, "either");

  // ── Subtitle directories + local subtitle scan ───────────────────────────
  // These handlers were lost from the checkout; the renderer's Settings UI
  // (useMediaActions) and preload exposes were still calling them. Behavior
  // follows the scanner's own matching convention (libraryScanner.ts).
  guardedHandle("subtitle:addDir", async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error("Use Settings in the main app.");
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Add subtitle directory",
      properties: ["openDirectory", "createDirectory"]
    });
    if (!result.canceled && result.filePaths.length > 0) {
      database.setSubtitleDirs([...new Set([...database.getSubtitleDirs(), ...result.filePaths])]);
    }
    return buildShellState();
  });

  guardedHandle("subtitle:removeDir", async (event, dir: string) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error("Use Settings in the main app.");
    database.setSubtitleDirs(database.getSubtitleDirs().filter(existing => existing !== dir));
    return buildShellState();
  });

  guardedHandle("subtitle:scan", async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) throw new Error("Use Settings in the main app.");
    const candidates: Array<{ stem: string; path: string; language: string }> = [];
    for (const dir of database.getSubtitleDirs()) {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const ext = path.extname(entry.name);
        if (!entry.isFile() || !SUBTITLE_EXTENSIONS.some(value => value === ext.toLowerCase())) continue;
        candidates.push({
          stem: path.basename(entry.name, ext).toLowerCase(),
          path: path.join(dir, entry.name),
          language: extractSubtitleLanguage(entry.name)
        });
      }
    }

    const movies = database.listMovies({ includeGentle: gentleUnlocked, limit: Number.MAX_SAFE_INTEGER });
    const result: SubtitleScanResult = { total: movies.length, matched: 0, skipped: 0, unmatched: 0 };
    for (const movie of movies) {
      if (movie.subtitles.length > 0) {
        result.skipped++;
        continue;
      }
      const stem = path.basename(movie.sourcePath, path.extname(movie.sourcePath)).toLowerCase();
      const match = candidates.find(candidate =>
        candidate.stem === stem || candidate.stem.startsWith(stem + ".") ||
        candidate.stem.startsWith(stem + "_") || candidate.stem.startsWith(stem + "-")
      );
      if (match) {
        database.upsertSubtitle(movie.id, match.path, match.language);
        result.matched++;
      } else {
        result.unmatched++;
      }
    }
    return result;
  });

  guardedHandle("movies:addFiles", async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Add video files",
      properties: ["openFile", "multiSelections"]
    });
    if (result.canceled || result.filePaths.length === 0) return { added: 0, skipped: 0 };
    return registerLocalFiles(database, result.filePaths, "normal");
  });

  guardedHandle("player:getFileUrl", (_event, filePath: string, folderPath?: string | null): string => {
    const resolvedPath =
      path.isAbsolute(filePath)
        ? filePath
        : folderPath
          ? path.join(folderPath, filePath)
          : filePath;
    const fileUrl = pathToFileURL(path.resolve(resolvedPath)).href;
    return fileUrl.replace(/^file:/, "mla-media:");
  }, "either");

  guardedHandle("player:convertToMp4", async (_event, filePath: string): Promise<{ ok: boolean; url?: string; error?: string }> => {
    try {
      const outputPath = buildTranscodeOutputPath(filePath);
      if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) {
        await runFfmpeg([
          "-y",
          "-i",
          filePath,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "23",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          outputPath
        ]);
      }
      const fileUrl = pathToFileURL(outputPath).href;
      return { ok: true, url: fileUrl.replace(/^file:/, "mla-media:") };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown conversion error"
      };
    }
  }, "either");

  guardedHandle("subtitle:generateForMovie", async (_event, movieId: string, options: SubtitleGenerationOptions): Promise<SubtitleGenerationResult> => {
    const movie = database.getMovie(movieId);
    if (!movie) {
      return {
        ok: false,
        message: "Movie not found.",
        subtitlePath: null,
        detectedLanguage: null,
        setupRequired: false
      };
    }

    // Sub-Gen is self-configuring: when the selected model hasn't been
    // downloaded yet, fetch it now (progress streams to the renderer over
    // subtitle:modelDownloadProgress) and only then generate.
    const availability = await getSubtitleModelAvailability(options.model);
    if (!availability.available) {
      const download = await downloadSubtitleModel(options.model);
      if (!download.ok) {
        return {
          ok: false,
          message: download.message,
          subtitlePath: null,
          detectedLanguage: null,
          setupRequired: download.setupRequired
        };
      }
    }

    return runSubtitleGeneration(movie, options);
  });

  guardedHandle("processing:getState", (): MediaProcessingQueueState => mediaProcessingQueue.state());
  guardedHandle("processing:enqueueMovie", (_event, movieId: string): MediaProcessingQueueState => {
    // Manual request: publish right away so the queue badge updates on click.
    mediaProcessingQueue.enqueueAutomatic(movieId, true);
    return mediaProcessingQueue.state();
  });

  // Generation Center entry points. Subtitle jobs carry the operator's
  // settings so the queue runs exactly what was picked on the form.
  guardedHandle("processing:enqueueSubtitle", (_event, movieId: string, settings: SubtitleQueueOptions): MediaJobEnqueueResult => {
    if (!database.getMovie(movieId)) {
      return { queue: mediaProcessingQueue.state(), jobId: null };
    }
    const jobId = mediaProcessingQueue.enqueue(movieId, "generate-subtitle", settings, true);
    return { queue: mediaProcessingQueue.state(), jobId };
  });
  guardedHandle("processing:cancelJob", (_event, jobId: string): MediaProcessingQueueState => {
    mediaProcessingQueue.cancel(jobId);
    return mediaProcessingQueue.state();
  });
  guardedHandle("processing:retryJob", (_event, jobId: string): MediaProcessingQueueState => {
    mediaProcessingQueue.retry(jobId);
    return mediaProcessingQueue.state();
  });
  guardedHandle("processing:removeJob", (_event, jobId: string): MediaProcessingQueueState => {
    mediaProcessingQueue.remove(jobId);
    return mediaProcessingQueue.state();
  });
  guardedHandle("processing:clearFinished", (): MediaProcessingQueueState => {
    mediaProcessingQueue.clearFinished();
    return mediaProcessingQueue.state();
  });
  guardedHandle("processing:setPaused", (_event, value: boolean): MediaProcessingQueueState => {
    return mediaProcessingQueue.setPaused(value);
  });

  guardedHandle("subtitle:getRuntimeStatus", async (): Promise<SubgenRuntimeStatus> => getSubgenRuntimeStatus());

  guardedHandle("subtitle:getModelAvailability", async (_event, model: SubtitleGenerationOptions["model"]): Promise<SubtitleModelAvailability> => {
    return getSubtitleModelAvailability(model);
  });

  guardedHandle("subtitle:downloadModel", async (_event, model: SubtitleGenerationOptions["model"]): Promise<SubtitleModelDownloadResult> => {
    return downloadSubtitleModel(model);
  });

  guardedHandle("subtitle:previewOutput", async (_event, movieId: string, options: SubtitleGenerationOptions): Promise<SubtitleGenerationPreview> => {
    const movie = database.getMovie(movieId);
    if (!movie) {
      return {
        outputPath: null,
        message: "Movie not found."
      };
    }

    return resolveSubtitleOutputPath(movie, options);
  });

  guardedHandle("subtitle:getTranslationSettings", async (): Promise<SubtitleTranslationSettings> => getSubtitleTranslationSettings());
  guardedHandle("subtitle:saveTranslationSettings", async (_event, input: SubtitleTranslationSettingsInput): Promise<SubtitleTranslationSettings> => saveSubtitleTranslationSettings(input));
  guardedHandle("subtitle:getTranslationStatus", async (): Promise<SubtitleTranslationModelStatus> => {
    return getSubtitleTranslationModelStatus();
  });

  guardedHandle("subtitle:downloadTranslationModel", async (): Promise<SubtitleTranslationModelDownloadResult> => {
    return downloadSubtitleTranslationModel();
  });

  guardedHandle("subtitle:translateForMovie", async (_event, movieId: string, options: SubtitleTranslationOptions): Promise<SubtitleTranslationResult> => {
    const movie = database.getMovie(movieId);
    if (!movie) {
      return { ok: false, message: "Movie not found.", subtitlePath: null, sourceLanguage: null };
    }
    return runSubtitleTranslation(movie, options.targetLanguage, options.provider ?? translationProvider);
  });
}

// Keep Chromium's normal disk caches enabled. Disabling them increases repeated
// page and media work, which is especially noticeable in the embedded browser.

const userDataOverride = process.env.MLA_USER_DATA_DIR?.trim();
if (userDataOverride) {
  app.setPath("userData", path.resolve(userDataOverride));
}

app.whenReady().then(() => {

  const databasePath = path.join(app.getPath("userData"), "mla-plus.db");
  database = new DatabaseClient(databasePath);
  loadSubtitleTranslationSettings();
  mediaProcessingQueue = createMediaProcessingQueue(database, {
    generateSubtitle: async (movieId, options, onProgress) => {
      const movie = database.getMovie(movieId);
      if (!movie) return { ok: false, message: "Movie not found." };
      const availability = await getSubtitleModelAvailability(options.model);
      if (!availability.available) {
        const download = await downloadSubtitleModel(options.model);
        if (!download.ok) return { ok: false, message: download.message };
      }
      const result = await runSubtitleGeneration(movie, options, onProgress);
      return { ok: result.ok, message: result.message };
    },
    onChanged: (state) => mainWindow?.webContents.send("processing:changed", state)
  });
  // `mla-media:` serves library files to the renderer. It is registered as a
  // `standard` scheme, which means the renderer's origin (http://127.0.0.1:5173
  // in dev, app:// in production) sees it as CROSS-ORIGIN. Two consequences
  // mattered for playback:
  //   1. Web Audio's createMediaElementSource() taints a cross-origin element
  //      unless the response carries an explicit CORS header — the graph then
  //      builds "successfully" and outputs silence. That was the "video plays,
  //      no sound" bug; the old registerFileProtocol sent no headers at all.
  //   2. A custom handler must honour Range requests itself, or seeking and
  //      the media element's progressive buffering degrade.
  // protocol.handle() (rather than registerFileProtocol) is what lets us set
  // those headers and stream ranges.
  //
  // SECURITY: the built-in browser loads external websites into their own
  // session. Without restrictions, any page could fetch("mla-media:///C:/…")
  // and read arbitrary local files, because the handler answered with
  // `Access-Control-Allow-Origin: *` and no path checks. Two guards close
  // that hole while keeping playback working:
  //   1. ORIGIN — only requests from the app's own renderer (or its media
  //      elements, which send no Origin but do send Sec-Fetch-Site: none/same-origin)
  //      are served; cross-site initiators get 403.
  //   2. PATH ALLOWLIST — the resolved file must live inside a configured
  //      library root, a subtitle dir, or the app's poster cache. Everything
  //      else is 403, so even a compromised renderer cannot read arbitrary files.
  const rendererOrigins = new Set(
    [
      process.env.ELECTRON_RENDERER_URL ? new URL(process.env.ELECTRON_RENDERER_URL).origin : null,
      app.isPackaged ? "app://" : null
    ].filter((value): value is string => typeof value === "string")
  );
  const isAllowedMediaPath = (candidate: string): boolean => {
    const resolved = path.resolve(candidate);
    // Movies already registered in the library are always playable, even when
    // their file sits outside the current roots (a root may have been changed
    // or removed after the movie was imported). Without this, the player
    // silently 403s on every one of those files.
    if (database.findMovieIdBySourcePath(resolved)) return true;
    // Local poster sidecars live next to their catalogued video file, which
    // may sit outside the configured library roots (e.g. whole-system scan).
    if (resolved.toLowerCase().endsWith(".poster.jpg")) {
      const stem = resolved.slice(0, -".poster.jpg".length);
      if (VIDEO_EXTENSIONS.some((extension) =>
        database.findMovieIdBySourcePath(stem + extension) ||
        database.findMovieIdBySourcePath(stem + extension.toUpperCase())
      )) return true;
    }
    const roots = [
      ...database.getRoots().normal,
      ...database.getRoots().gentle,
      ...database.getSubtitleDirs(),
      path.join(app.getPath("userData"), "poster-cache")
    ];
    return roots.some(root => {
      const base = path.resolve(root);
      const relative = path.relative(base, resolved);
      return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
    });
  };
  const isTrustedMediaRequest = (request: Request): boolean => {
    const origin = request.headers.get("origin");
    // crossOrigin="anonymous" makes <video> send Origin: null on the app://
    // scheme. Treating that as hostile broke every video in the packaged app.
    if (origin && origin !== "null") {
      return rendererOrigins.has(origin) || origin.startsWith("app:");
    }
    // Media elements / navigation fetches may omit Origin; the fetch metadata
    // header still tells us who initiated. "none" = browser UI or media element
    // inside our renderer; "same-origin"/"same-site" = our own pages.
    const site = request.headers.get("sec-fetch-site");
    return site === null || site === "none" || site === "same-origin" || site === "same-site";
  };
  protocol.handle("mla-media", async (request) => {
    // Echo the requesting origin so CORS always matches the element's Origin
    // (including the literal "null" sent by app:// media elements). isTrusted-
    // MediaRequest has already rejected anything outside our own windows.
    const requestOrigin = request.headers.get("origin");
    const headers: Record<string, string> = {
      "Access-Control-Allow-Origin": requestOrigin ?? (rendererOrigins.values().next().value ?? "*"),
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
      "Accept-Ranges": "bytes"
    };
    try {
      if (!isTrustedMediaRequest(request)) {
        return new Response("Forbidden", { status: 403, headers });
      }
      const parsed = new URL(request.url);
      let filePath: string;

      if (process.platform === "win32" && /^[a-z]$/i.test(parsed.hostname)) {
        const drive = `${parsed.hostname.toUpperCase()}:`;
        const normalizedPath = decodeURIComponent(parsed.pathname).replace(/\//g, path.sep);
        filePath = path.normalize(`${drive}${normalizedPath}`);
      } else if (process.platform === "win32" && /^\/[a-z]:/i.test(parsed.pathname)) {
        filePath = path.normalize(decodeURIComponent(parsed.pathname.slice(1)).replace(/\//g, path.sep));
      } else {
        const fileUrl = request.url.replace(/^mla-media:/, "file:");
        filePath = fileURLToPath(fileUrl);
      }

      if (!isAllowedMediaPath(filePath)) {
        return new Response("Forbidden", { status: 403, headers });
      }

      // CORS: this is what un-taints the element for Web Audio. It has to be
      // on every response, including errors — the player's <video> asks for
      // CORS mode (crossOrigin="anonymous"), so a header-less 404 surfaces as
      // a CORS failure instead of the real "file missing" media error.
      const stat = await fsp.stat(filePath);
      if (!stat.isFile()) {
        return new Response(`Not a file: ${filePath}`, { status: 404, headers });
      }

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers });
      }

      const mime = MEDIA_MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
      headers["Content-Type"] = mime;

      // Range support: media elements ask for byte ranges to seek and to
      // buffer progressively. Serving the whole file for a range request
      // still plays, but seeking stalls until the full download completes.
      const range = request.headers.get("range");
      const rangeMatch = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
      if (rangeMatch) {
        const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
        const end = rangeMatch[2] ? Math.min(Number(rangeMatch[2]), stat.size - 1) : stat.size - 1;
        // Validate BEFORE touching the filesystem: createReadStream throws
        // synchronously on start > end, and a throw after the stream has been
        // partially handed to Response surfaces to the renderer as a failed
        // fetch instead of a clean 416 (media elements then treat the source
        // as broken rather than retrying). A start past EOF is unsatisfiable.
        const satisfiable =
          Number.isFinite(start) &&
          Number.isFinite(end) &&
          start >= 0 &&
          start < stat.size &&
          start <= end;
        if (satisfiable) {
          headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
          headers["Content-Length"] = String(end - start + 1);
          const stream = fs.createReadStream(filePath, { start, end });
          return new Response(Readable.toWeb(stream) as ReadableStream, {
            status: 206,
            headers
          });
        }
        return new Response(null, {
          status: 416,
          headers: { ...headers, "Content-Range": `bytes */${stat.size}` }
        });
      }

      headers["Content-Length"] = String(stat.size);
      const stream = fs.createReadStream(filePath);
      return new Response(Readable.toWeb(stream) as ReadableStream, { status: 200, headers });
    } catch {
      return new Response("Could not read media file", {
        status: 404,
        headers: { "Access-Control-Allow-Origin": "*" }
      });
    }
  });
  registerHandlers();
  database.resetStaleRunningJobs();
  createWindow();
  // Repairs stored movie codes without touching the network or the filesystem:
  // a code can usually be recovered from the path alone, so this runs before
  // any poster/metadata work and lets the rest of the pipeline use the real ID.
  setTimeout(() => {
    try {
      const repaired = repairMovieVideoIds();
      if (repaired > 0) {
        console.info(`[mla] recovered ${repaired} movie code(s) from file paths`);
      }
    } catch (error) {
      console.warn("[mla] video id repair skipped:", error);
    }
  }, 300);
  // Automatic conversion/subtitle probing is deliberately deferred until the
  // window is usable, then queued in small batches so a large library does
  // not monopolize startup CPU or flood the processing queue. The queue starts
  // paused (see createMediaProcessingQueue), so these jobs sit waiting until
  // the operator presses Resume in the Generation Centre.
  setTimeout(() => {
    const movies = database.listMovies({ includeGentle: false, limit: Number.MAX_SAFE_INTEGER });
    let index = 0;
    const enqueueBatch = () => {
      const batch = movies.slice(index, index + 20);
      index += batch.length;
      for (const movie of batch) mediaProcessingQueue.enqueueAutomatic(movie.id);
      if (index < movies.length) setTimeout(enqueueBatch, 250);
    };
    enqueueBatch();
  }, 1200);
  database.startMissingSweepTimer();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  // Cancel any in-flight scan so its child processes stop spawning.
  if (activeScanToken) activeScanToken.cancelled = true;
  // Kill every child process (Whisper transcription, ffmpeg conversion) so
  // closing the app never leaves orphaned binaries running in the background.
  killAllChildProcesses();
  database?.stopMissingSweepTimer();
  database?.close();
});
