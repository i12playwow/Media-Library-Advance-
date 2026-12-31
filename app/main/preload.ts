import type { ActressMetadataRescanSummary, BatchRelinkResult, DuplicateAutoResolveResult, LibraryMoveResult, FtsHealth, RelinkMissingResult } from "../shared/contracts";
import type { SortMode, VideoFormatFilter } from "../shared/librarySort";
import { contextBridge, ipcRenderer } from "electron";
import type {
  AppShellState,
  BackupManifestResult,
  BackupProgress,
  BackupResult,
  BackupSummary,
  CatalogSnapshotFile,
  CatalogSnapshotInspectResult,
  CatalogSnapshotRestoreResult,
  CatalogSnapshotWriteResult,
  ConvertVideoResult,
  GuardsChainSegmentsResult,
  GuardsChainState,
  MetadataSettings,
  LibraryMode,
  MovieModeCounts,
  MovieRecord,
  OnlineSubtitleResult,
  OrganizationSettings,
  PlaybackCheckpoint,
  PlayerSettings,
  PosterBackfillSummary,
  ScanAutomationOptions,
  ScanProgress,
  ScanSummary,
  SubtitleModelAvailability,
  SubgenRuntimeStatus,
  SubtitleModelDownloadProgress,
  SubtitleModelDownloadResult,
  SubtitleGenerationOptions,
  SubtitleGenerationPreview,
  SubtitleGenerationResult,
  SubtitleTranslationLanguage,
  SubtitleTranslationOptions,
  SubtitleTranslationSettings,
  SubtitleTranslationSettingsInput,
  SubtitleTranslationResult,
  SubtitleTranslationModelStatus,
  SubtitleTranslationModelDownloadResult,
  SubtitleTranslationModelDownloadProgress,
  SubtitleTranslationProgress,
  SubtitleScanResult,
  MediaProcessingQueueState,
  MediaJobEnqueueResult,
  SubtitleQueueOptions,
  TitleLanguage,
  UiLanguage,
  TrimMovieResult
} from "../shared/contracts";

let libraryViewMode: "all" | "normal" | "gentle"=new URLSearchParams(window.location.search).has('playerWindow')?'all':'normal';
const api = {
  deviceShare: {
    state: () => ipcRenderer.invoke("device-share:state"),
    start: () => ipcRenderer.invoke("device-share:start"),
    stop: () => ipcRenderer.invoke("device-share:stop"),
    copy: (url: string) => ipcRenderer.invoke("device-share:copy", url)
  },
 getLibraryViewMode: () => libraryViewMode,
 setLibraryViewMode: (mode: "normal" | "gentle") => {if(mode!=="normal"&&mode!=="gentle")throw Error('Choose Normal or Gentle');libraryViewMode=mode;},
openPlayerWindow: (id?: string | null): Promise<{ok:boolean}> => ipcRenderer.invoke("player:openWindow", id),
 getPlayerWindowMovie: (): Promise<MovieRecord | null> => ipcRenderer.invoke("player:getWindowMovie"),
 setPlayerFrameless: (frameless: boolean): Promise<{ok:boolean}> => ipcRenderer.invoke("player:setFrameless", frameless),
 playerWindowAction: (action: "minimize" | "maximize" | "close"): Promise<{ok:boolean;maximized:boolean}> => ipcRenderer.invoke("player:windowAction", action),
 onPlayerWindowMovie: (callback: (movie: MovieRecord | null) => void) => {const listener = (_event: unknown, movie: MovieRecord | null) => callback(movie); ipcRenderer.on("player:windowMovie",listener); return () => {ipcRenderer.removeListener("player:windowMovie",listener);};},
  getGentleShortcut: (): Promise<string> =>
    ipcRenderer.invoke("settings:getGentleShortcut"),
  setGentleShortcut: (shortcut: string): Promise<boolean> =>
    ipcRenderer.invoke("settings:setGentleShortcut", shortcut),
  toggleGentleMode: (): Promise<AppShellState> =>
    ipcRenderer.invoke("gentle:toggle"),
  verifyGentlePin: (pin: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke("settings:verifyGentlePin", pin),
  getThemeMode: (): Promise<"dark" | "light"> =>
    ipcRenderer.invoke("settings:getThemeMode"),
  setThemeMode: (themeMode: "dark" | "light"): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:setThemeMode", themeMode),
  getTitleLanguage: (): Promise<TitleLanguage> =>
    ipcRenderer.invoke("settings:getTitleLanguage"),
  setTitleLanguage: (language: TitleLanguage): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:setTitleLanguage", language),
  getUiLanguage: (): Promise<UiLanguage> =>
    ipcRenderer.invoke("settings:getUiLanguage"),
  setUiLanguage: (language: UiLanguage): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:setUiLanguage", language),
  setDisplayName: (name: string): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:setDisplayName", name),
  setMovieLabelMode: (mode: "display-name" | "title" | "filename"): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:setMovieLabelMode", mode),
  setMovieLabelFields: (fields: readonly string[]): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:setMovieLabelFields", fields),
  getAppState: (): Promise<AppShellState> =>
    ipcRenderer.invoke("app:getState"),
  openBrowser: (): Promise<void> => ipcRenderer.invoke("app:openBrowser"),
  getGuardsChainState: (): Promise<GuardsChainState> =>
    ipcRenderer.invoke("guards:getChainState"),
  listGuardsChainSegments: (): Promise<GuardsChainSegmentsResult> =>
    ipcRenderer.invoke("guards:listSegments"),
  saveMetadataSettings: (settings: MetadataSettings): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:saveMetadata", settings),
  saveOrganizationSettings: (settings: OrganizationSettings): Promise<AppShellState> =>
    ipcRenderer.invoke("settings:saveOrganization", settings),
  pickLibraryFolder: (): Promise<string | null> =>
    ipcRenderer.invoke("settings:pickLibraryFolder"),
  openFile: (filePath: string): Promise<void> =>
    ipcRenderer.invoke("shell:openFile", filePath),
  openWithPlayer: (playerId: "emby" | "kodi", filePath: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("shell:openWithPlayer", playerId, filePath),
  showInFolder: (filePath: string): Promise<void> =>
    ipcRenderer.invoke("shell:showInFolder", filePath),
  pickScanFolder: (options: ScanAutomationOptions): Promise<ScanSummary> =>
    ipcRenderer.invoke("movies:pickScan", options),
  listMovies: (query?: string, limit?: number, offset?: number, sortMode?: SortMode, shuffleSeed?: number, format?: VideoFormatFilter): Promise<MovieRecord[]> =>
    ipcRenderer.invoke("movies:list", { query, limit, offset, sortMode, shuffleSeed, format, mode: libraryViewMode }),
  countMovies: (query?: string, format?: VideoFormatFilter): Promise<number> =>
    ipcRenderer.invoke("movies:count", { query, format, mode: libraryViewMode }),
  countMoviesByMode: (query?: string, format?: VideoFormatFilter): Promise<MovieModeCounts> =>
    ipcRenderer.invoke("movies:modeCounts", { query, format }),
  ensureMoviePosters: (movieIds: string[]): Promise<PosterBackfillSummary> =>
    ipcRenderer.invoke("movies:ensurePosters", movieIds),
  refreshMoviePosters: (movieIds: string[]): Promise<PosterBackfillSummary> =>
    ipcRenderer.invoke("movies:refreshPosters", movieIds),
  backfillMissingPosters: (): Promise<PosterBackfillSummary> =>
    ipcRenderer.invoke("movies:backfillPosters"),
  trimMovie: (movieId: string, options: { startSeconds?: number; endSeconds?: number | null; crf?: number }): Promise<TrimMovieResult> =>
    ipcRenderer.invoke("movies:trim", movieId, options),
  scanLibraries: (options?: ScanAutomationOptions): Promise<ScanSummary> =>
    ipcRenderer.invoke("movies:scan", options),
  cancelScan: (): Promise<void> =>
    ipcRenderer.invoke("scan:cancel"),
  addLibraryRoot: (mode: LibraryMode): Promise<AppShellState> =>
    ipcRenderer.invoke("library:addRoot", mode),
  renameMovieFile: (id: string, action: "rename" | "move" | "javdatabase"): Promise<{ changed: boolean; fileName?: string }> =>
    ipcRenderer.invoke("movies:renameFile", id, action),
  autoRenameFromJavDatabase: (ids: string[]): Promise<{ results: Array<{ id: string; status: "renamed" | "unchanged" | "skipped" | "failed"; fileName?: string; message?: string }> }> =>
    ipcRenderer.invoke("movies:autoRenameJav", ids),
  setMovieDisplayName: (id: string, displayName: string): Promise<boolean> =>
    ipcRenderer.invoke("movies:setDisplayName", id, displayName),
  setMovieTitles: (id: string, titles: { titleEn?: string | null; titleZh?: string | null }): Promise<boolean> =>
    ipcRenderer.invoke("movies:setTitles", id, titles),
  moveMovie: (movieId: string, mode: LibraryMode): Promise<LibraryMoveResult> =>
    ipcRenderer.invoke("movies:moveMode", movieId, mode),
  moveMovies: (movieIds: string[], mode: LibraryMode): Promise<LibraryMoveResult> =>
    ipcRenderer.invoke("movies:batchMoveMode", movieIds, mode),
  moveMoviesToFolder: (movieIds: string[]): Promise<LibraryMoveResult & { targetFolder: string }> =>
    ipcRenderer.invoke("movies:moveToFolder", movieIds),
  unlockGentle: (pin: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke("auth:unlockGentle", pin),
  toggleGentle: (): Promise<AppShellState> =>
    ipcRenderer.invoke("auth:toggleGentle"),
  getActressPhotos: (): Promise<Record<string, string>> =>
    ipcRenderer.invoke("actress:getPhotos"),
  getActressRegions: (): Promise<Record<string, string>> =>
    ipcRenderer.invoke("actress:getRegions"),
  getActressAliases: (): Promise<Record<string, string[]>> =>
    ipcRenderer.invoke("actress:getAliases"),
  getActressRegion: (name: string): Promise<string | null> =>
    ipcRenderer.invoke("actress:getRegion", name),
  refreshActressPhotos: (): Promise<Record<string, string>> =>
    ipcRenderer.invoke("actress:refreshPhotos"),
  actressRemovePhoto: (name: string, photoUrl?: string): Promise<Record<string, string>> =>
    ipcRenderer.invoke("actress:removePhoto", name, photoUrl),
  actressListPhotos: (name: string): Promise<string[]> =>
    ipcRenderer.invoke("actress:listPhotos", name),
  actressSetPrimaryPhoto: (name: string, photoUrl: string): Promise<Record<string, string>> =>
    ipcRenderer.invoke("actress:setPrimaryPhoto", name, photoUrl),
  actressSetRegion: (name: string, region: string): Promise<Record<string, string>> =>
    ipcRenderer.invoke("actress:setRegion", name, region),
  removeMovies: (ids: string[], action: "library" | "trash" | "delete-permanently"): Promise<{ removed: string[]; failed: Array<{ id: string; error: string }>; cancelled: boolean }> => ipcRenderer.invoke("movies:remove", ids, action),
  removeNoPosterNonAvMovies: (): Promise<{ removed: string[]; failed: Array<{ id: string; error: string }>; cancelled: boolean }> =>
    ipcRenderer.invoke("movies:removeNoPosterNonAv"),
  removePortraitMovies: (): Promise<{ removed: string[]; failed: Array<{ id: string; error: string }>; cancelled: boolean; ids: string[]; total: number; probed: number; missing: number; unreadable: number }> =>
    ipcRenderer.invoke("movies:removePortrait"),
  sweepMissingMovies: (): Promise<MovieRecord[]> =>
    ipcRenderer.invoke("movies:sweepMissing"),
  forgetMissingMovie: (movieId: string): Promise<{ deleted: boolean }> =>
    ipcRenderer.invoke("movies:forgetMissing", movieId),
  relinkMissingMovie: (movieId: string): Promise<RelinkMissingResult> =>
    ipcRenderer.invoke("movies:relinkMissing", movieId),
  batchRelinkMissingMovies: (ids: string[]): Promise<BatchRelinkResult> =>
    ipcRenderer.invoke("movies:batchRelinkMissing", ids),
  getFtsHealth: (): Promise<FtsHealth> =>
    ipcRenderer.invoke("settings:getFtsHealth"),
  rebuildFtsIndex: (): Promise<boolean> =>
    ipcRenderer.invoke("settings:rebuildFtsIndex"),
  linkActressMovies: (name: string, ids: string[]): Promise<{ name: string; updated: string[]; failed: Array<{ id: string; error: string }> }> => ipcRenderer.invoke("actress:linkMovies", name, ids),
  rescanActressMetadata: (): Promise<ActressMetadataRescanSummary> => ipcRenderer.invoke("actress:rescanMetadata"),
  librarySummary: (): Promise<{ cataloged: number; available: number | null; missing: number | null; normal: number; gentle: number | null; scope: "all" | "normal" }> => ipcRenderer.invoke("movies:summary"),
  scanWholeSystem: (options: ScanAutomationOptions): Promise<ScanSummary> => ipcRenderer.invoke("movies:scanWholeSystem", options),
  selectMovieModeIds: (mode: LibraryMode): Promise<string[]> => ipcRenderer.invoke("movies:selectModeIds", mode),
  listAllMovies: (): Promise<MovieRecord[]> =>
    ipcRenderer.invoke("movies:listAll"),
  playerFetchSubtitles: (dvdId: string): Promise<OnlineSubtitleResult[]> =>
    ipcRenderer.invoke("player:fetchSubtitles", dvdId),
  playerDownloadSubtitle: (url: string): Promise<string | null> =>
    ipcRenderer.invoke("player:downloadSubtitle", url),
  playerInstallSubtitle: (movieId: string, language: string, content: string): Promise<string> =>
    ipcRenderer.invoke("player:installSubtitle", movieId, language, content),
  playerGetSettings: (): Promise<PlayerSettings> =>
    ipcRenderer.invoke("player:getSettings"),
  playerSaveSettings: (settings: PlayerSettings): Promise<PlayerSettings> =>
    ipcRenderer.invoke("player:saveSettings", settings),
  playerGetPlaybackCheckpoint: (movieId: string): Promise<PlaybackCheckpoint | null> =>
    ipcRenderer.invoke("player:getPlaybackCheckpoint", movieId),
  playerSavePlaybackCheckpoint: (movieId: string, positionSeconds: number): Promise<PlaybackCheckpoint> =>
    ipcRenderer.invoke("player:savePlaybackCheckpoint", movieId, positionSeconds),
  playerClearPlaybackCheckpoint: (movieId: string): Promise<void> =>
    ipcRenderer.invoke("player:clearPlaybackCheckpoint", movieId),
  playerGetFileUrl: (filePath: string, folderPath?: string | null): Promise<string> =>
    ipcRenderer.invoke("player:getFileUrl", filePath, folderPath ?? null),
  playerConvertToMp4: (filePath: string): Promise<ConvertVideoResult> =>
    ipcRenderer.invoke("player:convertToMp4", filePath),
  onScanProgress: (handler: (progress: ScanProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: ScanProgress) => {
      handler(progress);
    };
    ipcRenderer.on("scan:progress", listener);
    return () => {
      ipcRenderer.removeListener("scan:progress", listener);
    };
  },
  onGentleUnlockResult: (handler: (result: { ok: boolean; message: string }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, result: { ok: boolean; message: string }) => {
      handler(result);
    };
    ipcRenderer.on("gentle:unlockResult", listener);
    return () => {
      ipcRenderer.removeListener("gentle:unlockResult", listener);
    };
  },
  resolveDuplicate: (keepPath: string, deletePaths: string[]): Promise<{ deleted: number; blocked: number; failed: Array<{ path: string; error: string }> }> =>
    ipcRenderer.invoke("duplicates:resolve", keepPath, deletePaths),
  autoResolveAffectedDuplicates: (ids: string[]): Promise<DuplicateAutoResolveResult> =>
    ipcRenderer.invoke("duplicates:autoResolveAffected", ids),
  actressSetPhoto: (name: string): Promise<Record<string, string>> =>
    ipcRenderer.invoke("actress:setPhoto", name),
  addSubtitleDir: (): Promise<AppShellState> =>
    ipcRenderer.invoke("subtitle:addDir"),
  removeSubtitleDir: (dir: string): Promise<AppShellState> =>
    ipcRenderer.invoke("subtitle:removeDir", dir),
  scanSubtitleDirs: (): Promise<SubtitleScanResult> =>
    ipcRenderer.invoke("subtitle:scan"),
  addVideoFiles: (): Promise<{ added: number; skipped: number }> =>
    ipcRenderer.invoke("movies:addFiles"),
  backupSummary: (movieIds?: string[]): Promise<BackupSummary> =>
    ipcRenderer.invoke("backup:summary", movieIds),
  backupPickDestination: (): Promise<string | null> =>
    ipcRenderer.invoke("backup:pickDestination"),
  backupRun: (request: { destination: string; movieIds?: string[] }): Promise<BackupResult> =>
    ipcRenderer.invoke("backup:run", request),
  backupExportManifest: (request: { destination: string; movieIds?: string[] }): Promise<BackupManifestResult> =>
    ipcRenderer.invoke("backup:exportManifest", request),
  backupCancel: (): Promise<{ cancelled: boolean }> =>
    ipcRenderer.invoke("backup:cancel"),
  // Catalog snapshot: the small backup (a few MB, no media copied).
  snapshotWrite: (request: { destination?: string; fileName?: string }): Promise<CatalogSnapshotWriteResult> =>
    ipcRenderer.invoke("backup:snapshotWrite", request),
  snapshotList: (folder: string): Promise<CatalogSnapshotFile[]> =>
    ipcRenderer.invoke("backup:snapshotList", folder),
  snapshotInspect: (file: string): Promise<CatalogSnapshotInspectResult> =>
    ipcRenderer.invoke("backup:snapshotInspect", file),
  snapshotRestore: (file: string): Promise<CatalogSnapshotRestoreResult> =>
    ipcRenderer.invoke("backup:snapshotRestore", { file }),
  pickSnapshotFile: (): Promise<string | null> =>
    ipcRenderer.invoke("backup:pickSnapshotFile"),
  onBackupProgress: (handler: (progress: BackupProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: BackupProgress) => {
      handler(progress);
    };
    ipcRenderer.on("backup:progress", listener);
    return () => {
      ipcRenderer.removeListener("backup:progress", listener);
    };
  },
  generateSubtitleForMovie: (movieId: string, options: SubtitleGenerationOptions): Promise<SubtitleGenerationResult> =>
    ipcRenderer.invoke("subtitle:generateForMovie", movieId, options),
  getSubgenRuntimeStatus: (): Promise<SubgenRuntimeStatus> =>
    ipcRenderer.invoke("subtitle:getRuntimeStatus"),
  getSubtitleModelAvailability: (model: SubtitleGenerationOptions["model"]): Promise<SubtitleModelAvailability> =>
    ipcRenderer.invoke("subtitle:getModelAvailability", model),
  downloadSubtitleModel: (model: SubtitleGenerationOptions["model"]): Promise<SubtitleModelDownloadResult> =>
    ipcRenderer.invoke("subtitle:downloadModel", model),
  onSubtitleModelDownloadProgress: (handler: (progress: SubtitleModelDownloadProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: SubtitleModelDownloadProgress) => {
      handler(progress);
    };
    ipcRenderer.on("subtitle:modelDownloadProgress", listener);
    return () => {
      ipcRenderer.removeListener("subtitle:modelDownloadProgress", listener);
    };
  },
  previewSubtitleOutput: (movieId: string, options: SubtitleGenerationOptions): Promise<SubtitleGenerationPreview> =>
    ipcRenderer.invoke("subtitle:previewOutput", movieId, options),
  getSubtitleTranslationSettings: (): Promise<SubtitleTranslationSettings> =>
    ipcRenderer.invoke("subtitle:getTranslationSettings"),
  saveSubtitleTranslationSettings: (settings: SubtitleTranslationSettingsInput): Promise<SubtitleTranslationSettings> =>
    ipcRenderer.invoke("subtitle:saveTranslationSettings", settings),
  getSubtitleTranslationStatus: (): Promise<SubtitleTranslationModelStatus> =>
    ipcRenderer.invoke("subtitle:getTranslationStatus"),
  downloadSubtitleTranslationModel: (): Promise<SubtitleTranslationModelDownloadResult> =>
    ipcRenderer.invoke("subtitle:downloadTranslationModel"),
  translateSubtitlesForMovie: (movieId: string, options: SubtitleTranslationOptions): Promise<SubtitleTranslationResult> =>
    ipcRenderer.invoke("subtitle:translateForMovie", movieId, options),
  onSubtitleTranslationModelDownloadProgress: (handler: (progress: SubtitleTranslationModelDownloadProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: SubtitleTranslationModelDownloadProgress) => {
      handler(progress);
    };
    ipcRenderer.on("subtitle:translationModelDownloadProgress", listener);
    return () => {
      ipcRenderer.removeListener("subtitle:translationModelDownloadProgress", listener);
    };
  },
  onSubtitleTranslationProgress: (handler: (progress: SubtitleTranslationProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: SubtitleTranslationProgress) => {
      handler(progress);
    };
    ipcRenderer.on("subtitle:translationProgress", listener);
    return () => {
      ipcRenderer.removeListener("subtitle:translationProgress", listener);
    };
  },
  processingGetState: (): Promise<MediaProcessingQueueState> => ipcRenderer.invoke("processing:getState"),
  processingEnqueueMovie: (movieId: string): Promise<MediaProcessingQueueState> => ipcRenderer.invoke("processing:enqueueMovie", movieId),
  processingEnqueueSubtitle: (movieId: string, settings: SubtitleQueueOptions): Promise<MediaJobEnqueueResult> =>
    ipcRenderer.invoke("processing:enqueueSubtitle", movieId, settings),
  processingCancelJob: (jobId: string): Promise<MediaProcessingQueueState> => ipcRenderer.invoke("processing:cancelJob", jobId),
  processingRetryJob: (jobId: string): Promise<MediaProcessingQueueState> => ipcRenderer.invoke("processing:retryJob", jobId),
  processingRemoveJob: (jobId: string): Promise<MediaProcessingQueueState> => ipcRenderer.invoke("processing:removeJob", jobId),
  processingClearFinished: (): Promise<MediaProcessingQueueState> => ipcRenderer.invoke("processing:clearFinished"),
  processingSetPaused: (paused: boolean): Promise<MediaProcessingQueueState> => ipcRenderer.invoke("processing:setPaused", paused),
  onProcessingChanged: (handler: (state: MediaProcessingQueueState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: MediaProcessingQueueState) => handler(state);
    ipcRenderer.on("processing:changed", listener);
    return () => ipcRenderer.removeListener("processing:changed", listener);
  }
};

contextBridge.exposeInMainWorld("desktopApi", api);
contextBridge.exposeInMainWorld("deviceShare", api.deviceShare);

export type DesktopApi = typeof api;
