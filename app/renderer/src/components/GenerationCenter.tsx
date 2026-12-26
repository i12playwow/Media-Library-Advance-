import { useEffect, useMemo, useRef, useState } from "react";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { useUiPreferences } from "../hooks/useUiPreferences";
import { useT } from "../hooks/useT";
import type {
  MediaProcessingJob,
  MediaProcessingQueueState,
  MovieRecord,
  SubtitleGenerationLanguage,
  SubtitleGenerationModel,
  SubtitleGenerationOutputMode,
  SubtitleGenerationPreview,
  SubtitleModelAvailability,
  SubtitleModelDownloadProgress,
  SubtitleModelDownloadResult,
  SubtitleQueueOptions,
  TitleLanguage
} from "../../../shared/contracts";

const OUTPUT_DIRECTORY_KEY = "mla-subgen-output-directory";
const OUTPUT_FILENAME_KEY = "mla-subgen-output-filename";
const LANGUAGE_KEY = "mla-subgen-language";
const MODEL_KEY = "mla-subgen-model";
const OUTPUT_MODE_KEY = "mla-subgen-output-mode";
const GPU_KEY = "mla-subgen-gpu";

type Tone = "ok" | "warn" | "error" | "info";

interface GenerationCenterProps {
  gentleUnlocked?: boolean;
  movies: MovieRecord[];
  /** Live queue pushed from the main process (processing:changed). */
  processingQueue: MediaProcessingQueueState;
  setSelectedMovieId: (id: string) => void;
  setActivePage: (page: "library") => void;
  onSubtitleGenerated: () => Promise<void> | void;
}

const LANGUAGES: Array<{ value: SubtitleGenerationLanguage; key: string }> = [
  { value: "ja", key: "generation.languageJapanese" },
  { value: "zh", key: "generation.languageChinese" }
];

const MODELS: Array<{ value: SubtitleGenerationModel; labelKey: string; noteKey: string }> = [
  { value: "small", labelKey: "generation.modelSmall", noteKey: "generation.fastPreview" },
  { value: "medium", labelKey: "generation.modelMedium", noteKey: "generation.balanced" },
  { value: "large-v3", labelKey: "generation.modelLarge", noteKey: "generation.bestAccuracy" }
];

const OUTPUT_MODES: Array<{ value: SubtitleGenerationOutputMode; key: string }> = [
  { value: "library-default", key: "generation.nextToVideo" },
  { value: "output-srt", key: "output.srt" },
  { value: "custom-directory", key: "generation.customFolder" }
];

function readStored<T extends string>(key: string, fallback: T, allowed: readonly T[]): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: string): void {
  try {
    if (value) {
      localStorage.setItem(key, value);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // storage is optional — the form still works without it
  }
}

function formatBytes(value: number | null | undefined): string {
  if (!value || value <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(size >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function languageLabel(language: string, tr: (key: string) => string): string {
  const entry = LANGUAGES.find((item) => item.value === language);
  return entry ? tr(entry.key) : language;
}

function timeAgo(iso: string, tr: (key: string, values?: Record<string, string | number>) => string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 60) return tr("generation.secondsAgo", { count: seconds });
  if (seconds < 3600) return tr("generation.minutesAgo", { count: Math.round(seconds / 60) });
  if (seconds < 86400) return tr("generation.hoursAgo", { count: Math.round(seconds / 3600) });
  return tr("generation.daysAgo", { count: Math.round(seconds / 86400) });
}

function statusLabel(job: MediaProcessingJob, tr: (key: string, values?: Record<string, string | number>) => string): string {
  switch (job.status) {
    case "queued": return tr("generation.queued");
    case "running": return tr("generation.generating", { percent: Math.round(job.progress) });
    case "completed": return tr("generation.subtitleReady");
    case "failed": return tr("generation.failed");
    case "cancelled": return tr("generation.cancelledStatus");
    default: return job.status;
  }
}

export function GenerationCenter({
  gentleUnlocked = false,
  movies,
  processingQueue,
  setSelectedMovieId,
  setActivePage,
  onSubtitleGenerated
}: GenerationCenterProps) {
  const desktopApi = window.desktopApi;
  const { titleLanguage } = useUiPreferences();
  const tr = useT();

  // ── Form state (persisted between sessions) ───────────────────────────────
  const [mode, setMode] = useState<"normal" | "gentle">("normal");
  const [query, setQuery] = useState("");
  const [subtitleFilter, setSubtitleFilter] = useState<"missing" | "all" | "ready">("missing");
  const [language, setLanguage] = useState<SubtitleGenerationLanguage>(() => readStored(LANGUAGE_KEY, "ja", ["ja", "zh"] as const));
  const [model, setModel] = useState<SubtitleGenerationModel>(() => readStored(MODEL_KEY, "medium", ["small", "medium", "large-v3"] as const));
  const [outputMode, setOutputMode] = useState<SubtitleGenerationOutputMode>(() => readStored(OUTPUT_MODE_KEY, "library-default", ["library-default", "output-srt", "custom-directory"] as const));
  const [outputDirectory, setOutputDirectory] = useState<string>(() => {
    try { return localStorage.getItem(OUTPUT_DIRECTORY_KEY) ?? ""; } catch { return ""; }
  });
  const [outputFileName, setOutputFileName] = useState<string>(() => {
    try { return localStorage.getItem(OUTPUT_FILENAME_KEY) ?? ""; } catch { return ""; }
  });
  const [gpu, setGpu] = useState<boolean>(() => {
    try { return localStorage.getItem(GPU_KEY) === "1"; } catch { return false; }
  });
  const [queueVisibleLimit, setQueueVisibleLimit] = useState(100);

  useEffect(() => { writeStored(LANGUAGE_KEY, language); }, [language]);
  useEffect(() => { writeStored(MODEL_KEY, model); }, [model]);
  useEffect(() => { writeStored(OUTPUT_MODE_KEY, outputMode); }, [outputMode]);
  useEffect(() => { writeStored(OUTPUT_DIRECTORY_KEY, outputDirectory.trim()); }, [outputDirectory]);
  useEffect(() => { writeStored(OUTPUT_FILENAME_KEY, outputFileName.trim()); }, [outputFileName]);
  useEffect(() => {
    try { localStorage.setItem(GPU_KEY, gpu ? "1" : "0"); } catch { /* ignore */ }
  }, [gpu]);

  // ── Model availability ────────────────────────────────────────────────────
  const [availability, setAvailability] = useState<SubtitleModelAvailability | null>(null);
  const [checkingModel, setCheckingModel] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<SubtitleModelDownloadProgress | null>(null);
  const [downloadResult, setDownloadResult] = useState<SubtitleModelDownloadResult | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!desktopApi?.onSubtitleModelDownloadProgress) {
      return undefined;
    }
    return desktopApi.onSubtitleModelDownloadProgress(setDownloadProgress);
  }, [desktopApi]);

  useEffect(() => {
    if (!desktopApi?.getSubtitleModelAvailability) {
      return undefined;
    }
    let cancelled = false;
    setCheckingModel(true);
    setDownloadResult(null);
    void desktopApi.getSubtitleModelAvailability(model)
      .then((result) => { if (!cancelled) setAvailability(result); })
      .catch(() => {
        if (!cancelled) {
          setAvailability({ model, available: false, modelPath: null, message: tr("generation.couldNotCheckModel") });
        }
      })
      .finally(() => { if (!cancelled) setCheckingModel(false); });
    return () => { cancelled = true; };
  }, [desktopApi, model]);

  async function handleDownloadModel(): Promise<void> {
    if (!desktopApi?.downloadSubtitleModel || downloading || checkingModel) {
      return;
    }
    setDownloading(true);
    setDownloadResult(null);
    setDownloadProgress({
      model, stage: "starting", fileName: null, filesCompleted: 0, totalFiles: 0,
      downloadedBytes: 0, totalBytes: null, percent: 0, message: tr("generation.preparingDownload", { model })
    });
    try {
      const result = await desktopApi.downloadSubtitleModel(model);
      setDownloadResult(result);
      setAvailability({ model: result.model, available: result.available, modelPath: result.modelPath, message: result.ok ? result.message : result.message });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setAvailability({ model, available: false, modelPath: null, message });
      setDownloadResult({ ok: false, model, available: false, modelPath: null, message, setupRequired: false });
    } finally {
      setDownloading(false);
    }
  }

  // ── Library selection ─────────────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // The shared library list is filtered by the Library page's view mode, so
  // when Gentle is unlocked we fetch the full allowed list ourselves —
  // otherwise the Gentle tab would always look empty.
  const [unlockedMovies, setUnlockedMovies] = useState<MovieRecord[] | null>(null);
  useEffect(() => {
    if (!desktopApi) return;
    if (!gentleUnlocked) {
      setUnlockedMovies(null);
      return;
    }
    let cancelled = false;
    desktopApi.listAllMovies().then((rows) => {
      if (!cancelled) setUnlockedMovies(rows);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [desktopApi, gentleUnlocked]);
  const visibleMovies = unlockedMovies ?? movies;

  const scopedMovies = useMemo(
    () => visibleMovies.filter((movie) => movie.libraryMode === mode && (mode === "normal" || gentleUnlocked)),
    [visibleMovies, mode, gentleUnlocked]
  );

  const filteredMovies = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return scopedMovies.filter((movie) => {
      const hasSubtitle = movie.subtitles.length > 0;
      if (subtitleFilter === "missing" && hasSubtitle) return false;
      if (subtitleFilter === "ready" && !hasSubtitle) return false;
      if (!needle) return true;
      return [movie.title, movie.titleEn ?? "", movie.titleZh ?? "", movie.videoId ?? "", movie.sourcePath, movie.displayName ?? ""]
        .join(" ").toLowerCase().includes(needle);
    });
  }, [scopedMovies, query, subtitleFilter, titleLanguage]);

  // Selections only survive while they remain visible in the current filter.
  const visibleSelected = useMemo(() => {
    const visible = new Set(filteredMovies.map((movie) => movie.id));
    return selectedIds.filter((id) => visible.has(id));
  }, [selectedIds, filteredMovies]);

  useEffect(() => {
    if (!gentleUnlocked && mode === "gentle") {
      setMode("normal");
    }
  }, [gentleUnlocked, mode]);

  const allVisibleSelected = filteredMovies.length > 0 && visibleSelected.length === filteredMovies.length;

  function toggleSelection(movieId: string): void {
    setSelectedIds((current) => current.includes(movieId)
      ? current.filter((id) => id !== movieId)
      : [...current, movieId]);
  }

  function toggleAllVisible(): void {
    setSelectedIds(allVisibleSelected ? [] : filteredMovies.map((movie) => movie.id));
  }

  // ── Queue ─────────────────────────────────────────────────────────────────
  const jobs = processingQueue.jobs;
  const subtitleJobs = useMemo(() => jobs.filter((job) => job.kind === "generate-subtitle"), [jobs]);
  const activeJobs = useMemo(
    () => subtitleJobs.filter((job) => job.status === "running" || job.status === "queued"),
    [subtitleJobs]
  );
  const historyJobs = useMemo(
    () => subtitleJobs.filter((job) => job.status !== "running" && job.status !== "queued"),
    [subtitleJobs]
  );
  const completedCount = subtitleJobs.filter((job) => job.status === "completed").length;
  const failedCount = subtitleJobs.filter((job) => job.status === "failed").length;
  const cancelledCount = subtitleJobs.filter((job) => job.status === "cancelled").length;
  const runningJob = jobs.find((job) => job.status === "running") ?? null;
  const [actionMessage, setActionMessage] = useState<{ tone: Tone; text: string } | null>(null);

  // Only the newest completion matters: refresh the library so the Sub-Gen
  // page and tiles pick up the freshly written .srt file.
  useEffect(() => {
    if (completedCount > 0) {
      void onSubtitleGenerated();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedCount]);

  const settings: SubtitleQueueOptions = useMemo(() => ({
    language,
    model,
    outputMode,
    outputDirectory: outputMode === "custom-directory" ? outputDirectory.trim() || null : null,
    outputFileName: outputMode === "output-srt" ? null : outputFileName.trim() || null,
    gpu
  }), [language, model, outputMode, outputDirectory, outputFileName, gpu]);

  const [preview, setPreview] = useState<SubtitleGenerationPreview>({ outputPath: null, message: null });
  const previewTargetId = filteredMovies.find((movie) => visibleSelected.includes(movie.id))?.id ?? filteredMovies[0]?.id ?? null;

  useEffect(() => {
    if (!desktopApi?.previewSubtitleOutput || !previewTargetId) {
      setPreview({ outputPath: null, message: null });
      return undefined;
    }
    let cancelled = false;
    void desktopApi.previewSubtitleOutput(previewTargetId, settings)
      .then((value) => { if (!cancelled) setPreview(value); })
      .catch(() => { if (!cancelled) setPreview({ outputPath: null, message: tr("generation.previewFailed") }); });
    return () => { cancelled = true; };
  }, [desktopApi, previewTargetId, settings]);

  const [submitting, setSubmitting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const lastQueuedRef = useRef<string | null>(null);

  // Batch form of the context menu's "Auto-rename from JAVDatabase": the
  // service looks the title up and applies "CODE - Title.ext" in place, with
  // no save dialog per file. Acts on the selection, or the whole filter when
  // nothing is selected — the same rule the queue button uses.
  async function autoRename(ids: string[]): Promise<void> {
    if (!desktopApi?.autoRenameFromJavDatabase || ids.length === 0 || renaming) {
      return;
    }
    setRenaming(true);
    setActionMessage(null);
    try {
      const { results } = await desktopApi.autoRenameFromJavDatabase(ids);
      const renamed = results.filter((result) => result.status === "renamed").length;
      const failed = results.filter((result) => result.status === "failed" || result.status === "skipped");
      const unchanged = results.filter((result) => result.status === "unchanged").length;
      const parts = [tr("generation.renameSuccess", { count: renamed })];
      if (unchanged) parts.push(tr("generation.alreadyNamed", { count: unchanged }));
      if (failed.length) parts.push(tr("generation.skipped", { count: failed.length }));
      const firstProblem = failed.find((result) => result.message)?.message;
      setActionMessage({
        tone: failed.length && !renamed ? "warn" : "ok",
        text: parts.join(" · ") + (firstProblem ? `. ${firstProblem}` : ".")
      });
      if (renamed > 0) {
        setSelectedIds([]);
        void onSubtitleGenerated();
      }
    } catch (error) {
      setActionMessage({ tone: "error", text: error instanceof Error ? error.message : tr("generation.renamedAction") });
    } finally {
      setRenaming(false);
    }
  }

  async function enqueue(ids: string[]): Promise<void> {
    if (!desktopApi?.processingEnqueueSubtitle || ids.length === 0 || submitting) {
      return;
    }
    setSubmitting(true);
    setActionMessage(null);
    let queued = 0;
    let already = 0;
    try {
      for (const movieId of ids) {
        const result = await desktopApi.processingEnqueueSubtitle(movieId, settings);
        if (result.jobId) {
          queued += 1;
          lastQueuedRef.current = result.jobId;
        } else {
          already += 1;
        }
      }
      setActionMessage({
        tone: queued > 0 ? "ok" : "warn",
        text: queued > 0
          ? `${tr(queued === 1 ? "generation.queueSuccessOne" : "generation.queueSuccessMany", { queued })}${already ? ` · ${tr("generation.alreadyQueued", { count: already })}` : ""}.`
          : tr("generation.alreadyInQueue")
      });
      setSelectedIds([]);
    } catch (error) {
      setActionMessage({ tone: "error", text: error instanceof Error ? error.message : tr("generation.queueFailed") });
    } finally {
      setSubmitting(false);
    }
  }

  async function runJobAction(action: "cancel" | "retry" | "remove", jobId: string): Promise<void> {
    if (!desktopApi) return;
    try {
      if (action === "cancel") await desktopApi.processingCancelJob(jobId);
      if (action === "retry") await desktopApi.processingRetryJob(jobId);
      if (action === "remove") await desktopApi.processingRemoveJob(jobId);
    } catch (error) {
      setActionMessage({ tone: "error", text: error instanceof Error ? error.message : tr("generation.queueActionFailed") });
    }
  }

  async function clearFinished(): Promise<void> {
    if (!desktopApi?.processingClearFinished) return;
    try {
      await desktopApi.processingClearFinished();
    } catch (error) {
      setActionMessage({ tone: "error", text: error instanceof Error ? error.message : tr("generation.clearHistoryFailed") });
    }
  }

  async function togglePaused(): Promise<void> {
    if (!desktopApi?.processingSetPaused) return;
    try {
      await desktopApi.processingSetPaused(!processingQueue.paused);
    } catch (error) {
      setActionMessage({ tone: "error", text: error instanceof Error ? error.message : tr("generation.queueActionFailed") });
    }
  }

  // ── Derived UI state ──────────────────────────────────────────────────────
  const modelReady = availability?.available === true;
  const needsFolder = outputMode === "custom-directory" && outputDirectory.trim().length === 0;
  const blockReason = needsFolder
    ? tr("generation.chooseOutputFolder")
    : checkingModel
      ? tr("generation.checkingModel")
      : downloading
        ? tr("generation.waitDownload")
        : !modelReady
          ? availability?.message ?? tr("generation.modelUnavailable", { model })
          : null;
  const queueCount = filteredMovies.length;
  const totalMissing = scopedMovies.filter((movie) => movie.subtitles.length === 0).length;
  const percent = runningJob && runningJob.kind === "generate-subtitle" ? Math.max(2, Math.min(100, runningJob.progress)) : 0;

  return (
    <section className="page generation-center">
      <header className="gen-hero panel">
        <div>
          <p className="eyebrow">{tr("generation.subtitle")}</p>
          <h3>{tr("generation.heroTitle")}</h3>
          <p className="subtle">{tr("generation.heroCopy")}</p>
        </div>
        <dl className="gen-metrics">
          <div><dt>{tr("generation.inLibrary")}</dt><dd>{scopedMovies.length}</dd></div>
          <div><dt>{tr("generation.missing")}</dt><dd>{totalMissing}</dd></div>
          <div><dt>{tr("generation.completed")}</dt><dd>{completedCount}</dd></div>
          <div><dt>{tr("generation.failed")}</dt><dd className={failedCount ? "is-bad" : undefined}>{failedCount}</dd></div>
        </dl>
      </header>

      <div className="gen-layout">
        <div className="gen-column">
          {/* 1 — Settings */}
          <section className="panel gen-card">
            <div className="gen-card-head">
              <div><p className="eyebrow">{tr("generation.step", { number: 1 })}</p><h3>{tr("generation.settings")}</h3></div>
              <span className={`gen-pill ${modelReady ? "ok" : "warn"}`}>{modelReady ? `${tr("generation.modelReady", { model })}` : tr("generation.modelUnavailableBadge", { model })}</span>
            </div>
            <div className="gen-field-grid">
              <label className="gen-field">
                <span>{tr("generation.model")}</span>
                <select value={model} disabled={downloading} onChange={(event) => setModel(event.target.value as SubtitleGenerationModel)}>
                  {MODELS.map((entry) => <option key={entry.value} value={entry.value}>{tr(entry.labelKey)} — {tr(entry.noteKey)}</option>)}
                </select>
              </label>
              <label className="gen-field">
                <span>{tr("generation.spokenLanguage")}</span>
                <select value={language} onChange={(event) => setLanguage(event.target.value as SubtitleGenerationLanguage)}>
                  {LANGUAGES.map((entry) => <option key={entry.value} value={entry.value}>{tr(entry.key)}</option>)}
                </select>
              </label>
              <label className="gen-field">
                <span>{tr("generation.writeSrt")}</span>
                <select value={outputMode} onChange={(event) => setOutputMode(event.target.value as SubtitleGenerationOutputMode)}>
                  {OUTPUT_MODES.map((entry) => <option key={entry.value} value={entry.value}>{entry.value === "output-srt" ? "output.srt" : tr(entry.key)}</option>)}
                </select>
              </label>
              {outputMode !== "output-srt" && (
                <label className="gen-field">
                  <span>{tr("generation.filenameOverride")}</span>
                  <input
                    type="text"
                    value={outputFileName}
                    onChange={(event) => setOutputFileName(event.target.value)}
                    placeholder={tr("generation.blankLibraryName")}
                  />
                </label>
              )}
              <label className="gen-field gen-field-toggle">
                <span>{tr("generation.gpuAcceleration")}</span>
                <label className="gen-switch">
                  <input
                    type="checkbox"
                    checked={gpu}
                    onChange={(event) => setGpu(event.target.checked)}
                  />
                  <span>{gpu ? tr("generation.gpuOn") : tr("generation.gpuOff")}</span>
                </label>
              </label>
            </div>

            {gpu && (
              <p className="subtle" style={{ marginTop: "0.25rem" }}>
                {tr("generation.gpuHint")}
              </p>
            )}

            {outputMode === "custom-directory" && (
              <div className="gen-inline-row">
                <button className="ghost-button" type="button" onClick={async () => {
                  const picked = await desktopApi?.pickLibraryFolder();
                  if (picked) setOutputDirectory(picked);
                }}>
                  {outputDirectory ? tr("generation.changeFolder") : tr("generation.chooseFolder")}
                </button>
                {outputDirectory && (
                  <button className="ghost-button" type="button" onClick={() => setOutputDirectory("")}>{tr("generation.clear")}</button>
                )}
                <code className="gen-path">{outputDirectory || tr("generation.noFolder")}</code>
              </div>
            )}

            <div className="gen-preview">
              <span className="eyebrow">{tr("generation.outputPreview")}</span>
              <code className="gen-path">{preview.outputPath ?? preview.message ?? tr("generation.pickTitlePreview")}</code>
            </div>

            {!modelReady && !checkingModel && (
              <div className="gen-callout warn">
                <div>
                    <strong>{downloading ? tr("generation.modelDownloading", { model }) : tr("generation.modelNotDownloaded", { model })}</strong>
                    <p>{downloadResult && !downloadResult.ok ? downloadResult.message : availability?.message ?? tr("generation.downloadFirstUse")}</p>
                  {downloading && downloadProgress && (
                    <>
                      <div className="progress-track" style={{ margin: "0.6rem 0" }}>
                        <div className="progress-fill" style={{ width: `${downloadProgress.percent}%` }} />
                      </div>
                      <small>
                        {downloadProgress.percent}% · {formatBytes(downloadProgress.downloadedBytes)}
                        {downloadProgress.totalBytes ? ` / ${formatBytes(downloadProgress.totalBytes)}` : ""}
                        {downloadProgress.fileName ? ` · ${downloadProgress.fileName}` : ""}
                      </small>
                    </>
                  )}
                </div>
                <button className="primary-button" type="button" disabled={downloading || checkingModel} onClick={() => void handleDownloadModel()}>
                  {downloading ? tr("generation.downloading") : tr("generation.downloadModel", { model })}
                </button>
              </div>
            )}
          </section>

          {/* 2 — Titles */}
          <section className="panel gen-card">
            <div className="gen-card-head">
              <div><p className="eyebrow">{tr("generation.step", { number: 2 })}</p><h3>{tr("generation.chooseTitles")}</h3></div>
              <div className="gen-inline-row">
                <button className="ghost-button" type="button" onClick={toggleAllVisible} disabled={filteredMovies.length === 0}>
                  {allVisibleSelected ? tr("generation.clearSelection") : tr("generation.selectAll", { count: filteredMovies.length })}
                </button>
              </div>
            </div>

            <div className="gen-toolbar">
              <div className="gen-mode-tabs" role="group" aria-label={tr("generation.libraryMode")}>
                <button type="button" aria-pressed={mode === "normal"} onClick={() => setMode("normal")}>{tr("generation.normal")}</button>
                <button
                  type="button"
                  aria-pressed={mode === "gentle"}
                  disabled={!gentleUnlocked}
                  title={gentleUnlocked ? undefined : tr("generation.unlockGentle")}
                  onClick={() => setMode("gentle")}
                >
                  {gentleUnlocked ? tr("generation.gentle") : tr("generation.gentleLocked")}
                </button>
              </div>
              <input
                className="gen-search"
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tr("generation.filterPlaceholder")}
              />
              <select value={subtitleFilter} onChange={(event) => setSubtitleFilter(event.target.value as "missing" | "all" | "ready")}>
                <option value="missing">{tr("generation.missingSubtitles")}</option>
                <option value="all">{tr("generation.allVideos")}</option>
                <option value="ready">{tr("generation.hasSubtitles")}</option>
              </select>
            </div>

            <div className="gen-selection-line">
              <span>{tr("generation.selected", { count: visibleSelected.length })}</span>
              <span>{tr("generation.inFilter", { count: queueCount })}</span>
              <button
                className="ghost-button"
                type="button"
                disabled={renaming || submitting || (visibleSelected.length === 0 && queueCount === 0)}
                title={tr("generation.autoRenameTitle")}
                onClick={() => void autoRename(visibleSelected.length > 0 ? visibleSelected : filteredMovies.map((movie) => movie.id))}
              >
                {renaming
                  ? tr("generation.renaming")
                  : visibleSelected.length > 0
                    ? tr("generation.autoRenameSelected", { count: visibleSelected.length })
                    : tr("generation.autoRenameAll", { count: queueCount })}
              </button>
            </div>

            <div className="gen-title-list">
              {filteredMovies.length === 0 && (
                <p className="gen-empty">{tr("generation.noTitlesMatch")}</p>
              )}
              {filteredMovies.slice(0, 200).map((movie) => {
                const checked = visibleSelected.includes(movie.id);
                const hasSubtitle = movie.subtitles.length > 0;
                return (
                  <label className={`gen-title-row${checked ? " is-checked" : ""}`} key={movie.id}>
                    <input type="checkbox" checked={checked} onChange={() => toggleSelection(movie.id)} />
                    <span className="gen-title-copy">
                      <strong title={movie.title}>{resolveMovieTitle(movie, titleLanguage)}</strong>
                      <small title={movie.sourcePath}>{movie.videoId ? `${movie.videoId} · ` : ""}{movie.sourcePath}</small>
                    </span>
                    <span className={`gen-pill ${hasSubtitle ? "ok" : "muted"}`}>{hasSubtitle ? tr("generation.subtitleCount", { count: movie.subtitles.length }) : tr("generation.noSubtitle")}</span>
                  </label>
                );
              })}
            </div>
          </section>

          {/* 3 — Queue it */}
          <section className="panel gen-card gen-run-card">
            <div className="gen-card-head">
              <div><p className="eyebrow">{tr("generation.step", { number: 3 })}</p><h3>{tr("generation.sendQueue")}</h3></div>
            </div>
            <p className="subtle">
              {visibleSelected.length > 0
                ? `${visibleSelected.length === 1 ? tr("generation.oneTitle", { count: visibleSelected.length }) : tr("generation.manyTitles", { count: visibleSelected.length })} · ${model} · ${languageLabel(language, (key) => tr(key))}`
                : tr("generation.nothingSelected", { count: queueCount })}
            </p>
            <div className="gen-inline-row">
              <button
                className="primary-button"
                type="button"
                disabled={submitting || Boolean(blockReason) || (visibleSelected.length === 0 && queueCount === 0)}
                onClick={() => void enqueue(visibleSelected.length > 0 ? visibleSelected : filteredMovies.map((movie) => movie.id))}
              >
                {submitting
                  ? tr("generation.queuing")
                  : visibleSelected.length > 0
                    ? tr("generation.queueSelected", { count: visibleSelected.length })
                    : tr("generation.queueAll", { count: queueCount })}
              </button>
              {activeJobs.length > 0 && runningJob && (
                <button className="ghost-button" type="button" onClick={() => void runJobAction("cancel", runningJob.id)}>
                  {tr("generation.stopCurrent")}
                </button>
              )}
            </div>
            {blockReason && <p className="gen-hint">{blockReason}</p>}
            {actionMessage && <p className={`gen-hint ${actionMessage.tone}`}>{actionMessage.text}</p>}
          </section>
        </div>

        {/* Queue monitor */}
        <aside className="gen-column gen-queue">
          <section className="panel gen-card">
            <div className="gen-card-head">
              <div><p className="eyebrow">{tr("generation.liveQueue")}</p><h3>{activeJobs.length ? tr("generation.waiting", { count: activeJobs.length }) : tr("generation.idle")}</h3></div>
              <span className={`gen-pill ${processingQueue.running ? "ok" : processingQueue.paused ? "muted" : "ok"}`}>{processingQueue.running ? tr("generation.working") : processingQueue.paused ? tr("generation.paused") : tr("generation.idle")}</span>
            </div>

            {processingQueue.paused && activeJobs.length > 0 && (
              <div className="gen-paused-banner">
                <p className="gen-hint">{tr("generation.pausedHint")}</p>
                <button className="primary-button" type="button" onClick={() => void togglePaused()}>{tr("generation.resume")}</button>
              </div>
            )}

            {!processingQueue.paused && !processingQueue.running && activeJobs.length > 0 && (
              <button className="ghost-button gen-pause-btn" type="button" onClick={() => void togglePaused()}>{tr("generation.pauseQueue")}</button>
            )}

            {runningJob && (
              <div className="gen-running">
                <span className={`processing-job-kind ${runningJob.kind}`}>{runningJob.kind === "convert-mp4" ? "MP4" : "SUB"}</span>
                <strong title={runningJob.movieTitle}>{runningJob.movieTitle}</strong>
                <small>{runningJob.message || tr("generation.generatingFallback")}</small>
                {runningJob.kind === "generate-subtitle" && (
                  <div className="progress-track"><div className="progress-fill" style={{ width: `${percent}%` }} /></div>
                )}
                <button className="ghost-button" type="button" onClick={() => void runJobAction("cancel", runningJob.id)}>{tr("generation.cancel")}</button>
              </div>
            )}

            <ul className="gen-job-list">
              {activeJobs.length === 0 && !runningJob && (
                <li className="gen-empty">{tr("generation.nothingQueued")}</li>
              )}
              {activeJobs.slice(0, queueVisibleLimit).map((job) => (
                <li className="gen-job" key={job.id}>
                  <div>
                    <strong title={job.movieTitle}>{job.movieTitle}</strong>
                    <small>{job.status === "running" ? job.message || tr("generation.generatingFallback") : job.message || tr("generation.waitingToStart")}</small>
                  </div>
                  <div className="gen-job-actions">
                    <span className="gen-pill muted">{statusLabel(job, tr)}</span>
                    <button className="ghost-button" type="button" onClick={() => void runJobAction("cancel", job.id)}>{tr("generation.cancel")}</button>
                  </div>
                </li>
              ))}
            </ul>
            {activeJobs.length > queueVisibleLimit && (
              <div className="inline-actions">
                <span className="gen-hint">{tr("generation.showingJobs", { shown: queueVisibleLimit, total: activeJobs.length })}</span>
                <button className="ghost-button" type="button" onClick={() => setQueueVisibleLimit((limit) => limit + 100)}>
                  {tr("generation.showMoreJobs", { count: Math.min(100, activeJobs.length - queueVisibleLimit) })}
                </button>
              </div>
            )}
          </section>

          <section className="panel gen-card">
            <div className="gen-card-head">
              <div><p className="eyebrow">{tr("generation.history")}</p><h3>{tr("generation.finishedJobs")}</h3></div>
              {historyJobs.length > 0 && (
                <button className="ghost-button" type="button" onClick={() => void clearFinished()}>{tr("generation.clear")}</button>
              )}
            </div>
            <div className="gen-summary-line">
              <span className="gen-pill ok">{tr("generation.ready", { count: completedCount })}</span>
              {failedCount > 0 && <span className="gen-pill error">{tr("generation.failedCount", { count: failedCount })}</span>}
              {cancelledCount > 0 && <span className="gen-pill muted">{tr("generation.cancelled", { count: cancelledCount })}</span>}
            </div>
            <ul className="gen-job-list">
              {historyJobs.length === 0 && <li className="gen-empty">{tr("generation.noFinishedJobs")}</li>}
              {historyJobs.slice(0, 40).map((job) => (
                <li className={`gen-job status-${job.status}`} key={job.id}>
                  <div>
                    <strong title={job.movieTitle}>{job.movieTitle}</strong>
                    <small title={job.error ?? job.message}>
                      {job.status === "failed" ? job.error || job.message || tr("generation.jobFailedFallback") : job.message || (job.status === "completed" ? tr("generation.completedFallback") : tr("generation.cancelledFallback"))}
                      <em> · {timeAgo(job.updatedAt, tr)}</em>
                    </small>
                  </div>
                  <div className="gen-job-actions">
                    <span className={`gen-pill ${job.status === "completed" ? "ok" : job.status === "failed" ? "error" : "muted"}`}>
                      {statusLabel(job, tr)}
                    </span>
                    {(job.status === "failed" || job.status === "cancelled") && (
                      <button className="ghost-button" type="button" onClick={() => void runJobAction("retry", job.id)}>{tr("generation.retry")}</button>
                    )}
                    {job.status === "completed" && (
                      <button
                        className="ghost-button"
                        type="button"
                        onClick={() => { setSelectedMovieId(job.movieId); setActivePage("library"); }}
                      >
                        {tr("generation.open")}
                      </button>
                    )}
                    <button className="ghost-button" type="button" title={tr("generation.removeHistory")} onClick={() => void runJobAction("remove", job.id)}>✕</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </section>
  );
}
