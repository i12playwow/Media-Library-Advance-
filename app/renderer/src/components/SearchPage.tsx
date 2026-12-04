import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AppPage,
  MovieRecord,
  SubtitleGenerationLanguage,
  SubtitleGenerationModel,
  SubtitleGenerationOutputMode,
  SubtitleGenerationPreview,
  SubtitleGenerationResult,
  SubtitleModelAvailability,
  SubgenRuntimeStatus,
  SubtitleModelDownloadProgress,
  SubtitleModelDownloadResult,
  SubtitleTranslationLanguage,
  SubtitleTranslationProvider,
  SubtitleTranslationModelStatus,
  SubtitleTranslationModelDownloadProgress,
  SubtitleTranslationResult,
  SubtitleTranslationProgress
} from "../../../shared/contracts";
import { SUBTITLE_TRANSLATION_LANGUAGE_LABELS } from "../../../shared/contracts";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

const SUBGEN_OUTPUT_DIRECTORY_KEY = "mla-subgen-output-directory";
const SUBGEN_OUTPUT_FILENAME_KEY = "mla-subgen-output-filename";

interface SearchPageProps {
  gentleUnlocked?: boolean;
  movies: MovieRecord[];
  setSelectedMovieId: (id: string) => void;
  setActivePage: (page: AppPage) => void;
  onSubtitleGenerated: () => Promise<void>;
  /** False while the panel is cached but hidden; used to release the modal. */
  active?: boolean;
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

export function SearchPage({ gentleUnlocked = false, movies, setSelectedMovieId, setActivePage, onSubtitleGenerated, active }: SearchPageProps) {
  const { uiLanguage, titleLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  const desktopApi = window.desktopApi;
  const [selectedMovieId, setSelectedMovieIdLocal] = useState<string>(movies[0]?.id ?? "");
  const [movieQuery, setMovieQuery] = useState("");
  const [libraryFilter, setLibraryFilter] = useState<"all" | "normal" | "gentle">("normal");
  const [subtitleFilter, setSubtitleFilter] = useState<"missing" | "all" | "ready">("missing");
  const [language, setLanguage] = useState<SubtitleGenerationLanguage>("ja");
  const [model, setModel] = useState<SubtitleGenerationModel>("medium");
  const [outputMode, setOutputMode] = useState<SubtitleGenerationOutputMode>("library-default");
  const [outputDirectory, setOutputDirectory] = useState<string>("");
  const [outputFileName, setOutputFileName] = useState<string>("");
  const [outputPreview, setOutputPreview] = useState<SubtitleGenerationPreview>({ outputPath: null, message: null });
  const [status, setStatus] = useState<SubtitleGenerationResult | null>(null);
  const [batchMessage, setBatchMessage] = useState<string>("");
  const [runtimeStatus, setRuntimeStatus] = useState<SubgenRuntimeStatus | null>(null);
  const [showRuntimePrompt, setShowRuntimePrompt] = useState(false);
  const [modelAvailability, setModelAvailability] = useState<SubtitleModelAvailability | null>(null);
  const [modelDownloadProgress, setModelDownloadProgress] = useState<SubtitleModelDownloadProgress | null>(null);
  const [modelDownloadResult, setModelDownloadResult] = useState<SubtitleModelDownloadResult | null>(null);
  const [showDownloadPrompt, setShowDownloadPrompt] = useState(false);
  const [dismissedDownloadPromptFor, setDismissedDownloadPromptFor] = useState<SubtitleGenerationModel | null>(null);
  // A dismissal while a download is in flight must survive the download's
  // result handler; otherwise a slow/failed fetch re-opens the blocking modal.
  const dismissedDuringDownloadRef = useRef(false);
  const [isCheckingModel, setIsCheckingModel] = useState(false);
  const [isDownloadingModel, setIsDownloadingModel] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [translationTarget, setTranslationTarget] = useState<SubtitleTranslationLanguage>("zh");
  const [translationProvider, setTranslationProvider] = useState<SubtitleTranslationProvider>("local");
  const [translationStatus, setTranslationStatus] = useState<SubtitleTranslationModelStatus | null>(null);
  const [translationModelProgress, setTranslationModelProgress] = useState<SubtitleTranslationModelDownloadProgress | null>(null);
  const [translationResult, setTranslationResult] = useState<SubtitleTranslationResult | null>(null);
  const [translationProgress, setTranslationProgress] = useState<SubtitleTranslationProgress | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isDownloadingTranslationModel, setIsDownloadingTranslationModel] = useState(false);
  // The shared library list is filtered by the Library page's view mode, so
  // when Gentle is unlocked Sub-Gen fetches the full allowed list itself —
  // otherwise its Gentle tab would always look empty.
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
  const refreshUnlockedMovies = () => {
    if (gentleUnlocked && desktopApi) {
      desktopApi.listAllMovies().then((rows) => setUnlockedMovies(rows)).catch(() => {});
    }
  };
  useEffect(() => {
    if (!desktopApi) return;
    desktopApi.getSubtitleTranslationStatus().then(setTranslationStatus).catch(() => {});
    desktopApi.getSubtitleTranslationSettings().then((settings) => setTranslationProvider(settings.provider)).catch(() => {});
    const offModel = desktopApi.onSubtitleTranslationModelDownloadProgress((progress) => {
      setTranslationModelProgress(progress.stage === "completed" || progress.stage === "error" ? null : progress);
      if (progress.stage === "completed") {
        setTranslationStatus({ available: true, modelPath: null, message: null });
      }
    });
    const offProgress = desktopApi.onSubtitleTranslationProgress(setTranslationProgress);
    return () => { offModel(); offProgress(); };
  }, [desktopApi]);
  const filteredMovies = useMemo(() => {
    const normalizedQuery = movieQuery.trim().toLowerCase();
    return visibleMovies.filter((movie) => {
      if (movie.libraryMode === "gentle" && !gentleUnlocked) return false;
      if (libraryFilter !== "all" && movie.libraryMode !== libraryFilter) {
        return false;
      }

      const hasSubtitle = movie.subtitles.length > 0;
      if (subtitleFilter === "missing" && hasSubtitle) {
        return false;
      }
      if (subtitleFilter === "ready" && !hasSubtitle) {
        return false;
      }

      if (!normalizedQuery) {
        return true;
      }

      const searchHaystack = [
        movie.title,
        movie.videoId ?? "",
        movie.sourcePath,
        movie.libraryMode
      ].join(" ").toLowerCase();

      return searchHaystack.includes(normalizedQuery);
    });
  }, [visibleMovies, movieQuery, libraryFilter, subtitleFilter, gentleUnlocked]);
  useEffect(() => { if (!gentleUnlocked && libraryFilter === "gentle") setLibraryFilter("normal"); }, [gentleUnlocked, libraryFilter]);
  const selectedMovie = useMemo(
    () => filteredMovies.find((movie) => movie.id === selectedMovieId) ?? filteredMovies[0] ?? null,
    [filteredMovies, selectedMovieId]
  );
  const totalMissingSubtitles = useMemo(
    () => visibleMovies.filter((movie) => movie.subtitles.length === 0).length,
    [visibleMovies]
  );

  useEffect(() => {
    if (!selectedMovieId && visibleMovies[0]?.id) {
      setSelectedMovieIdLocal(visibleMovies[0].id);
    }
  }, [visibleMovies, selectedMovieId]);

  useEffect(() => {
    if (!selectedMovie) {
      if (selectedMovieId) {
        setSelectedMovieIdLocal("");
      }
      return;
    }

    if (selectedMovie.id !== selectedMovieId) {
      setSelectedMovieIdLocal(selectedMovie.id);
    }
  }, [selectedMovie, selectedMovieId]);

  useEffect(() => {
    const saved = localStorage.getItem(SUBGEN_OUTPUT_DIRECTORY_KEY);
    if (saved) {
      setOutputDirectory(saved);
    }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(SUBGEN_OUTPUT_FILENAME_KEY);
    if (saved) {
      setOutputFileName(saved);
    }
  }, []);

  useEffect(() => {
    if (outputDirectory.trim()) {
      localStorage.setItem(SUBGEN_OUTPUT_DIRECTORY_KEY, outputDirectory.trim());
      return;
    }

    localStorage.removeItem(SUBGEN_OUTPUT_DIRECTORY_KEY);
  }, [outputDirectory]);

  useEffect(() => {
    if (outputFileName.trim()) {
      localStorage.setItem(SUBGEN_OUTPUT_FILENAME_KEY, outputFileName.trim());
      return;
    }

    localStorage.removeItem(SUBGEN_OUTPUT_FILENAME_KEY);
  }, [outputFileName]);

  useEffect(() => {
    if (!desktopApi) {
      return undefined;
    }

    return desktopApi.onSubtitleModelDownloadProgress((progress) => {
      setModelDownloadProgress(progress);
    });
  }, [desktopApi]);

  // Setup order matters: the self-contained Faster-Whisper-XXL engine must be
  // present before a model download is useful. Check it first and keep the
  // model prompt closed until the runtime check succeeds.
  useEffect(() => {
    if (!desktopApi || typeof desktopApi.getSubgenRuntimeStatus !== "function") {
      setRuntimeStatus(null);
      setShowRuntimePrompt(false);
      return undefined;
    }

    let cancelled = false;
    void desktopApi.getSubgenRuntimeStatus()
      .then((status) => {
        if (cancelled) {
          return;
        }
        setRuntimeStatus(status);
        setShowRuntimePrompt(!status.available);
        if (!status.available) {
          setShowDownloadPrompt(false);
          setModelAvailability(null);
        }
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setRuntimeStatus({ available: false, binaryPath: "", message: tr("search.runtimeCheckFailed") });
        setShowRuntimePrompt(true);
        setShowDownloadPrompt(false);
      });

    return () => {
      cancelled = true;
    };
  }, [desktopApi]);

  useEffect(() => {
    if (!desktopApi || runtimeStatus?.available !== true) {
      setModelAvailability(null);
      return;
    }

    let cancelled = false;
    setIsCheckingModel(true);
    setModelDownloadResult(null);
    setModelDownloadProgress(null);

    void desktopApi.getSubtitleModelAvailability(model)
      .then((availability) => {
        if (cancelled) {
          return;
        }

        setModelAvailability(availability);
        if (availability.available) {
          setShowDownloadPrompt(false);
          setDismissedDownloadPromptFor(null);
        } else if (dismissedDownloadPromptFor !== model) {
          setShowDownloadPrompt(true);
        }
      })
      .catch(() => {
        if (cancelled) {
          return;
        }

        setModelAvailability({
          model,
          available: false,
          modelPath: null,
          message: tr("search.modelCheckFailed")
        });
        if (dismissedDownloadPromptFor !== model) {
          setShowDownloadPrompt(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsCheckingModel(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [desktopApi, model, dismissedDownloadPromptFor, runtimeStatus?.available]);

  // The download prompt is a modal overlay that covers the whole window,
  // sidebar included. This panel stays mounted after its first visit, so an
  // overlay left open here would block navigation to every other page. Drop it
  // whenever the panel is hidden, and let Escape dismiss it like the app's
  // other dialogs.
  useEffect(() => {
    if (typeof active !== "boolean") {
      return undefined;
    }
    if (!active) {
      setShowDownloadPrompt(false);
      setShowRuntimePrompt(false);
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      setShowRuntimePrompt(false);
      setShowDownloadPrompt((open) => {
        if (!open) {
          return open;
        }
        dismissedDuringDownloadRef.current = true;
        setDismissedDownloadPromptFor(model);
        return false;
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, model]);

  useEffect(() => {
    if (!desktopApi || !selectedMovie) {
      setOutputPreview({ outputPath: null, message: null });
      return;
    }

    let cancelled = false;
    void desktopApi.previewSubtitleOutput(selectedMovie.id, {
      language,
      model,
      outputMode,
      outputDirectory: outputMode === "custom-directory" ? outputDirectory : null,
      outputFileName: outputMode === "output-srt" ? null : outputFileName
    }).then((preview) => {
      if (!cancelled) {
        setOutputPreview(preview);
      }
    }).catch(() => {
      if (!cancelled) {
        setOutputPreview({
          outputPath: null,
          message: tr("search.previewFailed")
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [desktopApi, selectedMovie, language, model, outputMode, outputDirectory, outputFileName]);

  async function handleDownloadModel(): Promise<void> {
    if (!desktopApi || isDownloadingModel || isCheckingModel) {
      return;
    }
    if (runtimeStatus?.available === false) {
      setShowRuntimePrompt(true);
      return;
    }

    setShowDownloadPrompt(true);
    setDismissedDownloadPromptFor(null);
    dismissedDuringDownloadRef.current = false;
    setModelDownloadResult(null);

    // Re-check first: the model may already be on disk (downloaded earlier,
    // or the availability snapshot went stale). If it is, skip the download
    // entirely and generate straight away.
    let availability: SubtitleModelAvailability | null = null;
    setIsCheckingModel(true);
    try {
      availability = await desktopApi.getSubtitleModelAvailability(model);
      setModelAvailability(availability);
    } catch {
      availability = null;
    } finally {
      setIsCheckingModel(false);
    }

    if (availability?.available) {
      setShowDownloadPrompt(false);
      setModelDownloadProgress(null);
      if (selectedMovie) {
        await handleGenerate({ skipAvailabilityCheck: true });
      }
      return;
    }

    setIsDownloadingModel(true);
    setModelDownloadProgress({
      model,
      stage: "starting",
      fileName: null,
      filesCompleted: 0,
      totalFiles: 0,
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      message: tr("search.preparingDownload", { model })
    });

    try {
      let result = await desktopApi.downloadSubtitleModel(model);
      if (!result.ok && !result.message.startsWith("Unable to start model download:")) {
        result = {...result, message: tr("search.downloadStartFailed") + result.message};
      }
      setModelDownloadResult(result);
      if (result.ok) {
        setModelAvailability({
          model: result.model,
          available: true,
          modelPath: result.modelPath,
          message: result.message
        });
        setShowDownloadPrompt(false);
      } else {
        setModelAvailability({
          model: result.model,
          available: false,
          modelPath: null,
          message: result.message
        });
        if (!dismissedDuringDownloadRef.current) setShowDownloadPrompt(true);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setModelDownloadResult({ok: false, model, available: false, modelPath: null, message: tr("search.downloadStartFailed") + message, setupRequired: false});
      if (!dismissedDuringDownloadRef.current) setShowDownloadPrompt(true);
    } finally {
      setIsDownloadingModel(false);
    }
  }

  async function handleGenerate(options: { skipAvailabilityCheck?: boolean } = {}): Promise<void> {
    if (!desktopApi || !selectedMovie) {
      return;
    }

    if (runtimeStatus?.available === false) {
      setShowRuntimePrompt(true);
      return;
    }

    if (!options.skipAvailabilityCheck && !modelAvailability?.available) {
      setDismissedDownloadPromptFor(null);
      setShowDownloadPrompt(true);
      return;
    }

    setIsGenerating(true);
    setStatus(null);
    try {
      const result = await desktopApi.generateSubtitleForMovie(selectedMovie.id, {
        language,
        model,
        outputMode,
        outputDirectory: outputMode === "custom-directory" ? outputDirectory : null,
        outputFileName: outputMode === "output-srt" ? null : outputFileName
      });
      setStatus(result);
      if (result.ok) {
        await onSubtitleGenerated();
        refreshUnlockedMovies();
      }
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleDownloadTranslationModel(): Promise<void> {
    if (!desktopApi) return;
    setIsDownloadingTranslationModel(true);
    try {
      const result = await desktopApi.downloadSubtitleTranslationModel();
      if (result.available) {
        setTranslationStatus({ available: true, modelPath: result.modelPath, message: null });
      } else {
        setTranslationResult({
          ok: false,
          message: result.message,
          subtitlePath: null,
          sourceLanguage: null
        });
      }
    } finally {
      setIsDownloadingTranslationModel(false);
    }
  }

  async function handleTranslate(): Promise<void> {
    if (!desktopApi || !selectedMovie) return;
    setIsTranslating(true);
    setTranslationResult(null);
    try {
      const result = await desktopApi.translateSubtitlesForMovie(selectedMovie.id, { targetLanguage: translationTarget, provider: translationProvider });
      setTranslationResult(result);
      if (result.ok) {
        await onSubtitleGenerated();
        refreshUnlockedMovies();
      }
    } finally {
      setIsTranslating(false);
      setTranslationProgress(null);
    }
  }

  async function handleGenerateBatch(): Promise<void> {
    if (!desktopApi || filteredMovies.length === 0) {
      return;
    }

    if (runtimeStatus?.available === false) {
      setShowRuntimePrompt(true);
      return;
    }

    if (!modelAvailability?.available) {
      setDismissedDownloadPromptFor(null);
      setShowDownloadPrompt(true);
      return;
    }

    setIsGenerating(true);
    setStatus(null);
    setBatchMessage("");
    let successCount = 0;
    let failureCount = 0;

    try {
      for (const movie of filteredMovies) {
        const result = await desktopApi.generateSubtitleForMovie(movie.id, {
          language,
          model,
          outputMode,
          outputDirectory: outputMode === "custom-directory" ? outputDirectory : null,
          outputFileName: outputMode === "output-srt" ? null : outputFileName
        });
        if (result.ok) {
          successCount += 1;
        } else {
          failureCount += 1;
          setStatus(result);
        }
      }
      await onSubtitleGenerated();
      refreshUnlockedMovies();
      setBatchMessage(tr("search.batchComplete", { success: successCount, failure: failureCount }));
    } finally {
      setIsGenerating(false);
    }
  }

  async function handlePickOutputDirectory(): Promise<void> {
    if (!desktopApi) {
      return;
    }

    const picked = await desktopApi.pickLibraryFolder();
    if (picked) {
      setOutputDirectory(picked);
    }
  }

  const needsCustomDirectory = outputMode === "custom-directory";
  const isModelReady = modelAvailability?.available === true;
  const generationBlocked = (
    (needsCustomDirectory && outputDirectory.trim().length === 0) ||
    isCheckingModel ||
    isDownloadingModel ||
    !isModelReady
  );
  const generationBlockMessage =
    needsCustomDirectory && outputDirectory.trim().length === 0
      ? tr("search.chooseOutputFolderToEnable")
      : isCheckingModel
        ? tr("search.checkingWhisperModel")
        : isDownloadingModel
          ? tr("search.waitForModelDownload")
          : !isModelReady
            ? modelAvailability?.message ?? tr("search.modelMustDownload")
            : null;

  return (
    <section className="page">
      <div className="panel">
        <p className="eyebrow">{tr("search.subgenEyebrow")}</p>
        <h3>{tr("search.heroTitle")}</h3>
        <p className="subtle">
          {tr("search.heroHelp")}
        </p>
        <div className="subgen-mode-tabs" role="group" aria-label={tr("search.libraryModeGroup")}>
          <button type="button" aria-pressed={libraryFilter === "normal"} onClick={() => setLibraryFilter("normal")}>{tr("library.normal")}</button>
          <button type="button" aria-pressed={libraryFilter === "gentle"} disabled={!gentleUnlocked} title={!gentleUnlocked ? tr("search.unlockGentleFirst") : undefined} onClick={() => setLibraryFilter("gentle")}>{gentleUnlocked ? tr("library.gentle") : tr("search.gentleLocked")}</button>
        </div>
        <div className="home-workflow" style={{ marginBottom: "1rem" }}>
          <span>{tr("search.countInLibrary", { count: visibleMovies.length })}</span>
          <span>{tr("search.countNeedSubtitles", { count: totalMissingSubtitles })}</span>
          <span>{tr("search.countInQueue", { count: filteredMovies.length })}</span>
        </div>
        <div className="panel" style={{ marginBottom: "1rem" }}>
          <p className="eyebrow">{tr("search.pickerEyebrow")}</p>
          <h3>{tr("search.pickerTitle")}</h3>
          <p className="subtle">
            {tr("search.pickerHelp")}
          </p>
          <div className="home-status-list">
            <div>
              <strong>{tr("search.searchLabel")}</strong>
              <span>
                <input
                  type="text"
                  value={movieQuery}
                  onChange={(event) => setMovieQuery(event.target.value)}
                  placeholder={tr("search.searchPlaceholder")}
                />
              </span>
            </div>
            <div>
              <strong>{tr("search.subtitleStatus")}</strong>
              <span>
                <select value={subtitleFilter} onChange={(event) => setSubtitleFilter(event.target.value as "missing" | "all" | "ready")}>
                  <option value="missing">{tr("search.filterMissing")}</option>
                  <option value="all">{tr("search.filterAll")}</option>
                  <option value="ready">{tr("search.filterReady")}</option>
                </select>
              </span>
            </div>
            <div>
              <strong>{tr("search.queue")}</strong>
              <span>
                {filteredMovies.length === 0
                  ? tr("search.queueNone")
                  : filteredMovies.length === 1
                    ? tr("search.queueOne")
                    : tr("search.queueMany", { count: filteredMovies.length })}
              </span>
            </div>
          </div>
        </div>
        <div className="home-status-list" style={{ marginBottom: "1rem" }}>
          <div>
            <strong>{tr("search.modelLabel")}</strong>
            <span>
              <select disabled={isDownloadingModel} value={model} onChange={(event) => setModel(event.target.value as SubtitleGenerationModel)}>
                <option value="small">{tr("search.modelSmall")}</option>
                <option value="medium">{tr("search.modelMedium")}</option>
                <option value="large-v3">{tr("search.modelLarge")}</option>
              </select>
            </span>
          </div>
          <div>
            <strong>{tr("search.languageLabel")}</strong>
            <span>
              <select value={language} onChange={(event) => setLanguage(event.target.value as SubtitleGenerationLanguage)}>
                <option value="auto">{tr("search.languageAuto")}</option>
                <option value="ja">{tr("search.languageJapanese")}</option>
                <option value="zh">{tr("search.languageChinese")}</option>
              </select>
            </span>
          </div>
          <div>
            <strong>{tr("search.outputLabel")}</strong>
            <span>
              <select value={outputMode} onChange={(event) => setOutputMode(event.target.value as SubtitleGenerationOutputMode)}>
                <option value="library-default">{tr("search.outputLibraryNaming")}</option>
                <option value="output-srt">output.srt</option>
                <option value="custom-directory">{tr("search.outputChooseFolder")}</option>
              </select>
            </span>
          </div>
          <div>
            <strong>{tr("search.profileLabel")}</strong>
            <span>
              {model === "small"
                ? tr("search.profileSmall")
                : model === "medium"
                  ? tr("search.profileMedium")
                  : tr("search.profileLarge")}
            </span>
          </div>
          <div>
            <strong>{tr("search.modelStatusLabel")}</strong>
            <span>
              {isCheckingModel
                ? tr("search.modelStatusChecking")
                : isDownloadingModel
                  ? tr("search.modelStatusDownloading", { percent: modelDownloadProgress?.percent ?? 0 })
                  : isModelReady
                    ? tr("search.modelStatusReady")
                    : modelAvailability?.message ?? tr("search.modelStatusDownloadRequired")}
            </span>
          </div>
        </div>
        {!isModelReady && !isCheckingModel && (
          <div className="panel" style={{ marginBottom: "1rem" }}>
            <p className="eyebrow">{tr("search.whisperModelEyebrow")}</p>
            <h3>{tr("search.modelDownloadRequired")}</h3>
            <p className="subtle">
              {modelAvailability?.message ?? tr("search.modelNotDownloadedYet", { model })} {tr("search.downloadOnceHelp")}
            </p>
            <div className="inline-actions">
              <button
                className="primary-button"
                disabled={isDownloadingModel || isCheckingModel}
                onClick={() => void handleDownloadModel()}
                type="button"
              >
                {tr("search.downloadModel", { model })}
              </button>
            </div>
          </div>
        )}
        <div className="panel" style={{ marginBottom: "1rem" }}>
          <p className="eyebrow">{tr("search.translationEyebrow")}</p>
          <h3>{tr("search.translationTitle")}</h3>
          <p className="subtle">
            {tr("search.translationHelp")}
          </p>
          <div className="home-status-list" style={{ marginBottom: "0.75rem" }}>
            <div>
              <strong>{tr("search.translationProvider")}</strong>
              <span>
                <select value={translationProvider} onChange={(event) => setTranslationProvider(event.target.value as SubtitleTranslationProvider)}>
                  <option value="local">{tr("search.providerLocal")}</option>
                  <option value="google">{tr("search.providerGoogle")}</option>
                </select>
              </span>
            </div>
            <div>
              <strong>{tr("search.targetLanguage")}</strong>
              <span>
                <select
                  value={translationTarget}
                  onChange={(event) => setTranslationTarget(event.target.value as SubtitleTranslationLanguage)}
                >
                  {(Object.keys(SUBTITLE_TRANSLATION_LANGUAGE_LABELS) as SubtitleTranslationLanguage[]).map((code) => (
                    <option key={code} value={code}>{tr(`search.lang_${code}`)}</option>
                  ))}
                </select>
              </span>
            </div>
            <div>
              <strong>{tr("search.selectedTitle")}</strong>
              <span>{selectedMovie ? resolveMovieTitle(selectedMovie, titleLanguage) : tr("search.none")}</span>
            </div>
            <div>
              <strong>{tr("search.sourceSubtitle")}</strong>
              <span>
                {selectedMovie && selectedMovie.subtitles.length > 0
                  ? selectedMovie.subtitles[0].path
                  : tr("search.noSubtitleYet")}
              </span>
            </div>
            <div>
            <strong>{tr("search.engineStatus")}</strong>
            <span>
              {translationProvider === "google" ? tr("search.engineGoogle") : isDownloadingTranslationModel
                  ? tr("search.engineDownloading", { percent: translationModelProgress?.percent ?? 0 })
                  : translationStatus?.available
                    ? tr("search.engineReady")
                    : translationStatus?.message ?? tr("search.engineChecking")}
              </span>
            </div>
            <div>
              <strong>{tr("search.progressLabel")}</strong>
              <span>
                {isTranslating
                  ? translationProgress
                    ? tr("search.translatingCue", { index: translationProgress.cueIndex, total: translationProgress.totalCues, percent: translationProgress.percent })
                    : tr("search.loadingTranslationEngine")
                  : translationResult
                    ? translationResult.message
                    : tr("search.idle")}
              </span>
            </div>
          </div>
          <div className="inline-actions">
            {translationProvider === "local" && !translationStatus?.available && !isDownloadingTranslationModel && (
              <button
                className="ghost-button"
                disabled={isCheckingModel}
                onClick={() => void handleDownloadTranslationModel()}
                type="button"
              >
                {tr("search.downloadTranslationModel")}
              </button>
            )}
            <button
              className="primary-button"
              disabled={!selectedMovie || selectedMovie.subtitles.length === 0 || isTranslating || isDownloadingTranslationModel}
              onClick={() => void handleTranslate()}
              type="button"
            >
              {isTranslating ? tr("search.translating") : tr("search.translateTo", { language: tr(`search.lang_${translationTarget}`) })}
            </button>
          </div>
        </div>
        {needsCustomDirectory && (
          <div className="panel" style={{ marginBottom: "1rem" }}>
            <p className="eyebrow">{tr("search.outputFolderEyebrow")}</p>
            <h3>{tr("search.outputFolderTitle")}</h3>
            <p className="subtle">
              {tr("search.outputFolderHelp")}
            </p>
            <div className="inline-actions" style={{ marginBottom: "0.75rem" }}>
              <button className="ghost-button" onClick={() => void handlePickOutputDirectory()} type="button">
                {outputDirectory ? tr("search.changeFolder") : tr("search.chooseFolder")}
              </button>
              {outputDirectory && (
                <button className="ghost-button" onClick={() => setOutputDirectory("")} type="button">
                  {tr("search.clear")}
                </button>
              )}
            </div>
            <p className="subtle">
              {outputDirectory || tr("search.noFolderSelected")}
            </p>
          </div>
        )}
        {outputMode !== "output-srt" && (
          <div className="panel" style={{ marginBottom: "1rem" }}>
            <p className="eyebrow">{tr("search.filenameEyebrow")}</p>
            <h3>{tr("search.filenameTitle")}</h3>
            <p className="subtle">
              {tr("search.filenameHelp")}
            </p>
            <div className="home-status-list">
              <div>
                <strong>{tr("search.fileName")}</strong>
                <span>
                  <input
                    type="text"
                    value={outputFileName}
                    onChange={(event) => setOutputFileName(event.target.value)}
                    placeholder="example-subtitle.srt"
                  />
                </span>
              </div>
            </div>
          </div>
        )}
        <div className="panel" style={{ marginBottom: "1rem" }}>
          <p className="eyebrow">{tr("search.outputPreviewEyebrow")}</p>
          <h3>{tr("search.outputPreviewTitle")}</h3>
          <p className="subtle">
            {outputPreview.outputPath ?? outputPreview.message ?? tr("search.outputPreviewEmpty")}
          </p>
        </div>
        {modelDownloadProgress && isDownloadingModel && (
          <div className="panel" style={{ marginBottom: "1rem" }}>
            <p className="eyebrow">{tr("search.modelDownloadEyebrow")}</p>
            <h3>{modelDownloadProgress.message}</h3>
            <div className="progress-track" style={{ marginBottom: "0.75rem" }}>
              <div className="progress-fill" style={{ width: `${modelDownloadProgress.percent}%` }} />
            </div>
            <div className="home-status-list" style={{ marginTop: 0 }}>
              <div>
                <strong>{tr("search.progressLabel")}</strong>
                <span>{modelDownloadProgress.percent}%</span>
              </div>
              <div>
                <strong>{tr("search.currentFile")}</strong>
                <span>{modelDownloadProgress.fileName ?? tr("search.preparingDownloadShort")}</span>
              </div>
              <div>
                <strong>{tr("search.transferred")}</strong>
                <span>
                  {formatBytes(modelDownloadProgress.downloadedBytes)}
                  {modelDownloadProgress.totalBytes ? ` / ${formatBytes(modelDownloadProgress.totalBytes)}` : ""}
                </span>
              </div>
            </div>
          </div>
        )}
        <div className="inline-actions" style={{ marginBottom: "1rem" }}>
          <button className="primary-button" disabled={!selectedMovie || isGenerating || generationBlocked} onClick={() => void handleGenerate()} type="button">
            {isGenerating ? tr("search.generating") : tr("search.generateSubtitle")}
          </button>
          <button className="ghost-button" disabled={filteredMovies.length === 0 || isGenerating || generationBlocked} onClick={() => void handleGenerateBatch()} type="button">
            {isGenerating ? tr("search.runningBatch") : tr("search.batchGenerateQueue", { count: filteredMovies.length })}
          </button>
          {selectedMovie && (
            <button
              className="ghost-button"
              onClick={() => {
                setSelectedMovieId(selectedMovie.id);
                setActivePage("library");
              }}
              type="button"
            >
              {tr("search.openInLibrary")}
            </button>
          )}
        </div>
        {generationBlockMessage && (
          <p className="subtle" style={{ marginBottom: "1rem" }}>
            {generationBlockMessage}
          </p>
        )}
        {status && (
          <div className="panel" style={{ marginBottom: "1rem" }}>
            <p className="eyebrow">{tr("search.generatorStatusEyebrow")}</p>
            <h3>{status.ok ? tr("search.subtitleCreated") : tr("search.generationBlocked")}</h3>
            <p className="subtle">{status.message}</p>
            {status.detectedLanguage && (
              <p className="subtle">{tr("search.detectedLanguage", { language: status.detectedLanguage })}</p>
            )}
            {status.subtitlePath && (
              <div className="inline-actions">
                <button className="ghost-button" onClick={() => void desktopApi?.showInFolder(status.subtitlePath!)} type="button">
                  {tr("search.showSubtitleFile")}
                </button>
              </div>
            )}
          </div>
        )}
        {modelDownloadResult && !modelDownloadResult.ok && !isDownloadingModel && (
          <div className="panel" style={{ marginBottom: "1rem" }}>
            <p className="eyebrow">{tr("search.downloadStatusEyebrow")}</p>
            <h3>{tr("search.downloadFailed")}</h3>
            <p className="subtle">{modelDownloadResult.message}</p>
          </div>
        )}
        {batchMessage && (
          <div className="panel" style={{ marginBottom: "1rem" }}>
            <p className="eyebrow">{tr("search.batchStatusEyebrow")}</p>
            <h3>{tr("search.batchTitle")}</h3>
            <p className="subtle">{batchMessage}</p>
          </div>
        )}
        <div className="search-results">
          {filteredMovies.length === 0 && (
            <div className="panel">
              <p className="eyebrow">{tr("search.queueEyebrow")}</p>
              <h3>{tr("search.noMatchingVideos")}</h3>
              <p className="subtle">
                {tr("search.noMatchingVideosHelp")}
              </p>
            </div>
          )}
          {filteredMovies.map((movie) => {
            const hasSubtitle = movie.subtitles.length > 0;
            return (
              <button
                className={`search-result${movie.id === selectedMovieId ? " active" : ""}`}
                key={movie.id}
                onClick={() => {
                  setSelectedMovieIdLocal(movie.id);
                }}
                type="button"
              >
                <strong>{resolveMovieTitle(movie, titleLanguage)}</strong>
                <span>
                  {movie.videoId ? `${movie.videoId} - ` : ""}
                  {tr(movie.libraryMode === "normal" ? "library.normal" : "library.gentle")} - {movie.sourcePath}
                </span>
                <div className="inline-actions">
                  <span className={`subtitle-badge${hasSubtitle ? "" : " warning-text"}`}>
                    {hasSubtitle
                      ? (movie.subtitles.length === 1
                          ? tr("search.subtitleCountOne", { count: movie.subtitles.length })
                          : tr("search.subtitleCountMany", { count: movie.subtitles.length }))
                      : tr("search.noSubtitlesYet")}
                  </span>
                  <span className={`mode-pill ${movie.libraryMode === "normal" ? "mode-pill-normal" : "mode-pill-gentle"}`}>
                    {tr(movie.libraryMode === "normal" ? "library.normal" : "library.gentle")}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      {showRuntimePrompt && runtimeStatus?.available === false && (
        <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setShowRuntimePrompt(false); }}>
          <div className="modal-card">
            <p className="eyebrow">{tr("search.runtimeEyebrow")}</p>
            <h3>{tr("search.runtimeTitle")}</h3>
            <p className="subtle">
              {tr("search.runtimeHelp")}
            </p>
            <p className="subtle" style={{ wordBreak: "break-all" }}>
              {runtimeStatus.message}
            </p>
            <div className="inline-actions" style={{ justifyContent: "flex-end" }}>
              <button className="ghost-button" onClick={() => setShowRuntimePrompt(false)} type="button">
                {tr("search.gotIt")}
              </button>
            </div>
          </div>
        </div>
      )}
      {showDownloadPrompt && !isModelReady && runtimeStatus?.available === true && (
        <div className="modal-backdrop" onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          dismissedDuringDownloadRef.current = true;
          setDismissedDownloadPromptFor(model);
          setShowDownloadPrompt(false);
        }}>
          <div className="modal-card">
            <p className="eyebrow">{tr("search.downloadEyebrow")}</p>
            <h3>{isDownloadingModel ? tr("search.downloadingModel", { model }) : tr("search.modelNotInstalledYet", { model })}</h3>
            <p className="subtle">
              {isDownloadingModel
                ? modelDownloadProgress?.message ?? tr("search.downloadingModelNow", { model })
                : tr("search.downloadNowQuestion", { model })}
            </p>
            {modelDownloadProgress && (
              <>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${modelDownloadProgress.percent}%` }} />
                </div>
                <div className="home-status-list" style={{ marginTop: 0 }}>
                  <div>
                    <strong>{tr("search.progressLabel")}</strong>
                    <span>{modelDownloadProgress.percent}%</span>
                  </div>
                  <div>
                    <strong>{tr("search.currentFile")}</strong>
                    <span>{modelDownloadProgress.fileName ?? tr("search.preparingDownloadShort")}</span>
                  </div>
                  <div>
                    <strong>{tr("search.transferred")}</strong>
                    <span>
                      {formatBytes(modelDownloadProgress.downloadedBytes)}
                      {modelDownloadProgress.totalBytes ? ` / ${formatBytes(modelDownloadProgress.totalBytes)}` : ""}
                    </span>
                  </div>
                </div>
              </>
            )}
            {modelDownloadResult && !modelDownloadResult.ok && (
              <p className="subtle">{modelDownloadResult.message}</p>
            )}
            <div className="inline-actions" style={{ justifyContent: "flex-end" }}>
              <button className="primary-button" disabled={isDownloadingModel || isCheckingModel} onClick={() => void handleDownloadModel()} type="button">
                {isDownloadingModel ? tr("search.downloading") : tr("search.downloadModel", { model })}
              </button>
              <button
                className="ghost-button"
                onClick={() => {
                  dismissedDuringDownloadRef.current = true;
                  setDismissedDownloadPromptFor(model);
                  setShowDownloadPrompt(false);
                }}
                type="button"
              >
                {tr("search.notNow")}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
