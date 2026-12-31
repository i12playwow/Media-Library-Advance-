import { BrowsePageMemory } from "./components/BrowsePageMemory";
import { PageSlot } from "./components/PageSlot";
import { BrowsePanel, type BrowseView } from "./components/BrowsePanel";
import { readDensity, writeDensity, type BrowseDensity } from "./components/BrowseDock";
import { JavBossFilterBar } from "./components/JavBossFilterBar";
import { MovieDetailOverlay } from "./components/MovieDetailOverlay";
import { useMovieActressIndex } from "./hooks/useMovieActressIndex";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type {
  AppPage,
  AppShellState,
  LibraryMode,
  MovieLabelField,
  MovieRecord,
  TitleLanguage,
  UiLanguage,
} from "../../shared/contracts";
import { UiPreferencesContext } from "./hooks/useUiPreferences";
import { useT } from "./hooks/useT";
import { AppSidebar } from "./components/AppSidebar";
import { AppTopBar } from "./components/AppTopBar";
import { ActressesPage } from "./components/ActressesPage";
import { ContextMenu } from "./components/ContextMenu";
import { DisplayNameDialog } from "./components/DisplayNameDialog";
import { TrimMovieDialog } from "./components/TrimMovieDialog";
import { ActressContextMenu } from "./components/ActressContextMenu";
import { GenerationCenter } from "./components/GenerationCenter";
import { HomePage } from "./components/HomePage";
import { LibraryPage } from "./components/LibraryPage";
import { SearchPage } from "./components/SearchPage";
import { DuplicateResolutionModal } from "./components/DuplicateResolutionModal";
import { PlayerPopup } from "./components/PlayerPopup";
import { PlayerPage } from "./components/PlayerPage";
import { PinPromptDialog } from "./components/PinPromptDialog";
import { ScanOptionsDialog } from "./components/ScanOptionsDialog";
import { ScanToast } from "./components/ScanToast";
import { SettingsPage } from "./components/SettingsPage";
import { usePlayer } from "./hooks/usePlayer";
import { useSettings } from "./hooks/useSettings";
import { useScanProgress } from "./hooks/useScanProgress";
import { useLibrary } from "./hooks/useLibrary";
import { useSelection } from "./hooks/useSelection";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useScanHandlers } from "./hooks/useScanHandlers";
import { useLibraryActions } from "./hooks/useLibraryActions";
import { useMediaActions } from "./hooks/useMediaActions";
import { useBootstrap } from "./hooks/useBootstrap";
import { useSidebarResize } from "./hooks/useSidebarResize";
import { useDuplicateResolution } from "./hooks/useDuplicateResolution";
import {
  buildOrganizationPreview,
  getRejectedStatusLabel,
} from "./utils";
import { SORT_LABELS, SORT_LABEL_KEYS, isMp4Path, type VideoFormatFilter } from "../../shared/librarySort";

const pages: { id: AppPage; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "library", label: "Library" },
  { id: "generation", label: "Subtitles" },
  { id: "player", label: "▶ Player" },
  { id: "settings", label: "Settings" }
];

/** Sidebar entries that are views of the same Browse panel. */
const BROWSE_PAGES: AppPage[] = ["library", "actresses"];

const SORT_OPTIONS = (Object.keys(SORT_LABELS) as Array<keyof typeof SORT_LABELS>).map((value) => ({
  value,
  label: SORT_LABELS[value],
  labelKey: SORT_LABEL_KEYS[value]
}));

const PAGE_SIZE = 200;




export function App() {
  const desktopApi = window.desktopApi;
  const [appState, setAppState] = useState<AppShellState | null>(null);
  const [activePage, setActivePage] = useState<AppPage>("home");
  const [statusMessage, setStatusMessage] = useState("Preparing local library...");
  const [processingQueue, setProcessingQueue] = useState<import("../../shared/contracts").MediaProcessingQueueState>({ jobs: [], running: false, paused: true });
  const completedProcessingJobsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!desktopApi?.processingGetState) return;
    void desktopApi.processingGetState().then((next) => {
      completedProcessingJobsRef.current = new Set(next.jobs.filter(job => job.status === "completed").map(job => job.id));
      setProcessingQueue(next);
    }).catch(() => undefined);
    return desktopApi.onProcessingChanged((next) => {
      const completed = new Set(next.jobs.filter(job => job.status === "completed").map(job => job.id));
      const hasNewCompletion = [...completed].some(id => !completedProcessingJobsRef.current.has(id));
      completedProcessingJobsRef.current = completed;
      setProcessingQueue(next);
      if (hasNewCompletion) refreshMoviesRef.current();
    });
  }, [desktopApi]);
  const openBrowser = useCallback(() => {
    void desktopApi?.openBrowser?.().catch(() => setStatusMessage("Could not open the browser."));
  }, [desktopApi]);
  // Floating popup that hosts the built-in player (see PlayerPopup). Opening
  // a movie from the context menu pops the player up here instead of
  // navigating away to the full player page.
  const [playerPopupOpen, setPlayerPopupOpen] = useState(false);
  const [showScanOptionsPrompt, setShowScanOptionsPrompt] = useState(false);
  const [pendingScanMode, setPendingScanMode] = useState<LibraryMode>("normal");
  const [showPinPrompt, setShowPinPrompt] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [contextMenu, setContextMenu] = useState<{
    movie: MovieRecord;
    x: number;
    y: number;
  } | null>(null);
  const [displayNameDialog, setDisplayNameDialog] = useState<{
    movie: MovieRecord;
  } | null>(null);
  const [trimDialog, setTrimDialog] = useState<{
    movie: MovieRecord;
  } | null>(null);
  const [actressContextMenu, setActressContextMenu] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [isRefreshingActressPhotos, setIsRefreshingActressPhotos] = useState(false);
  const [actressRegions, setActressRegions] = useState<Record<string, string>>({});
  const [actressAliases, setActressAliases] = useState<Record<string, string[]>>({});
  const [selectedActressRegionDraft, setSelectedActressRegionDraft] = useState("");


  // ── Custom hooks ──────────────────────────────────────────────────────────
  const settings = useSettings({
    desktopApi,
    onStateChange: (state) => {
      setAppState(state);
    },
    onStatus: setStatusMessage,
  });
  const {
    metadataDraft, setMetadataDraft,
    organizationDraft, setOrganizationDraft,
    themeModeDraft, setThemeModeDraft,
    focusedOrganizationField, setFocusedOrganizationField,
    scanOptionsDraft, setScanOptionsDraft,
    initFromAppState,
    handleSaveThemeMode,
    handleSaveMetadataSettings,
    handleSaveOrganizationSettings,
    insertOrganizationToken,
    applyOrganizationPreset,
  } = settings;

  // Stub ref so useScanProgress can call refreshMovies before useLibrary is wired
  const refreshMoviesRef = useRef<() => void>(() => {});

  const {
    scanProgress, setScanProgress,
    lastScanSummary, setLastScanSummary,
    duplicateGroups, setDuplicateGroups,
    duplicateSelections, setDuplicateSelections,
    recentProcessedFiles,
    subtitleScanRunning, setSubtitleScanRunning,
    subtitleScanResult, setSubtitleScanResult,
    isScanning, progressPercent, scanStageLabel,
  } = useScanProgress({
    desktopApi,
    onScanRefresh: () => refreshMoviesRef.current(),
  });

  const [formatFilter, setFormatFilterState] = useState<VideoFormatFilter>(() => {
    try {
      const saved = window.localStorage.getItem("mla-format-filter");
      return saved === "mp4" || saved === "other" ? saved : "all";
    } catch {
      return "all";
    }
  });
  const setFormatFilter = useCallback((value: VideoFormatFilter) => {
    setFormatFilterState(value);
    try { window.localStorage.setItem("mla-format-filter", value); } catch { /* storage unavailable */ }
  }, []);

  const {
    movies, setMovies,
    movieTotalCount, setMovieTotalCount, movieModeCounts, movieLoadOffset, setMovieLoadOffset,
    sortMode, setSortMode,
    selectedMovieId, setSelectedMovieId,
    searchInput, setSearchInput,
    allMoviesPool, setAllMoviesPool,
    actressPhotos, setActressPhotos,
    selectedActress, setSelectedActress,
    actressModeFilter, setActressModeFilter,
    actressSortMode, setActressSortMode,
    actressGridCols, changeActressGridCols,
    gridColumns, changeGridColumns,
    sortedMovies, actressDirectory, deferredSearch,
    moviesRef,
    refreshMovies, loadMoreMovies, refreshPostersOnly,
  } = useLibrary({
    desktopApi,
    formatFilter,
    gentleUnlocked: appState?.gentleUnlocked,
    isScanning,
    setActivePage,
    actressRegions,
    actressAliases,
  });

  const [selectedActressPhotos, setSelectedActressPhotos] = useState<string[]>([]);
  const [removingNoPosterNonAv, setRemovingNoPosterNonAv] = useState(false);

  // ── Browse shell (Library ⇄ Actresses) ────────────────────────────────────
  // The sidebar has two entries but one panel: both map onto `activePage`, and
  // `browseView` says which of the two is showing. Deriving it from activePage
  // keeps deep links, shortcuts and the player's return path working without a
  // second source of truth.
  const [lastBrowseView, setLastBrowseView] = useState<BrowseView>("library");
  const browseView: BrowseView =
    activePage === "actresses" ? "actresses" : activePage === "library" ? "library" : lastBrowseView;
  useEffect(() => {
    if (activePage === "library" || activePage === "actresses") setLastBrowseView(activePage);
  }, [activePage]);
  const [density, setDensityState] = useState<BrowseDensity>(readDensity);
  const setDensity = useCallback((value: BrowseDensity) => {
    setDensityState(value);
    writeDensity(value);
  }, []);
  const [groupCopies, setGroupCopies] = useState(true);
  // Directory filters live here because the dock is shared by both views.
  const [actressQuery, setActressQuery] = useState("");
  const [actressRegionFilter, setActressRegionFilter] = useState("all");
  const [actressOrder, setActressOrder] = useState("count");
  const [detailMovieId, setDetailMovieId] = useState<string | null>(null);
  const movieActressIndex = useMovieActressIndex(actressDirectory);
  // Options for the JavBoss-style tag/name picker. The pool is the full
  // library, not the current 200-row page, so a tag still resolves when the
  // matching titles are past the first page.
  const keywordOptions = useMemo(
    () => Array.from(new Set(allMoviesPool.flatMap((movie) => movie.keywords ?? []).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b)),
    [allMoviesPool]
  );
  const actressOptions = useMemo(
    () => actressDirectory.map((entry) => entry.name).filter(Boolean).sort((a, b) => a.localeCompare(b)),
    [actressDirectory]
  );
  const navigateBrowse = useCallback((view: BrowseView) => setActivePage(view), []);
  const openActressProfile = useCallback((name: string) => {
    setSelectedActress(name);
    setActivePage("actresses");
  }, []);
  const detailMovie = useMemo(() => {
    if (!detailMovieId) return null;
    return (
      movies.find((movie) => movie.id === detailMovieId) ??
      allMoviesPool.find((movie) => movie.id === detailMovieId) ??
      null
    );
  }, [detailMovieId, movies, allMoviesPool]);

  // Wire scan refresh to the live refreshMovies from useLibrary
  refreshMoviesRef.current = () => void refreshMovies();

  useEffect(() => {
    if (!desktopApi || (!BROWSE_PAGES.includes(activePage) && activePage !== "player") || isScanning) return;
    let active = true;
    void desktopApi.listAllMovies().then(records => {
      if (active) setAllMoviesPool(records);
    }).catch(() => {});
    void desktopApi.getActressAliases?.().then(records => {
      if (active) setActressAliases(records);
    }).catch(() => {});
    return () => { active = false; };
  }, [desktopApi, activePage, appState?.gentleUnlocked, isScanning]);

  const player = usePlayer({
    desktopApi,
    movies,
    allMoviesPool,
    onSubtitleInstalled: async () => {
      if (!desktopApi) {
        return;
      }
      try {
        const [nextMovies, allMovies] = await Promise.all([
          desktopApi.listMovies(undefined, PAGE_SIZE, 0),
          desktopApi.listAllMovies()
        ]);
        setMovies(nextMovies);
        setAllMoviesPool(allMovies);
      } catch {
        // keep current state if refresh fails
      }
    }
  });
  const {
    videoRef,
    playerContainerRef,
    playerConfigRef,
    playerMovieIdRef,
    pendingRestorePositionRef,
    playerMovieId, setPlayerMovieId,
    playerFileUrl, setPlayerFileUrl,
    playerPlaying, setPlayerPlaying,
    playerVolume, setPlayerVolume,
    playerMuted, setPlayerMuted,
    playerCurrentTime, setPlayerCurrentTime,
    playerDuration, setPlayerDuration,
    playerPlaybackError, setPlayerPlaybackError,
    playerSubtitles, setPlayerSubtitles,
    playerSubTrackUrl, setPlayerSubTrackUrl,
    playerSubTrackLang, setPlayerSubTrackLang,
    playerSubLoading,
    playerSubSearching, setPlayerSubSearching,
    playerShowSubPanel, setPlayerShowSubPanel,
    playerSubLangFilter, setPlayerSubLangFilter,
    playerSubTargetLang, setPlayerSubTargetLang,
    playerSubDownloadingId,
    playerSubHasSearched, setPlayerSubHasSearched,
    playerSettings, setPlayerSettings,
    playerShowMovieList, setPlayerShowMovieList,
    playerHoveredMovieId, setPlayerHoveredMovieId,
    playerRate, setPlayerRate,
    playerShowConfig, setPlayerShowConfig,
    playerIsFullscreen,
    loadMovieIntoPlayer: loadInlineMovie,
    handlePlaybackTimeUpdate,
    handlePlaybackEnded,
    applySubtitle,
    handleDownloadSubtitle,
    handleSearchSubtitles,
    navigatePlaylist,
    convertMovieToMp4,
  } = player;


  const playerWindowParams = new URLSearchParams(window.location.search);
  const detachedPlayer = playerWindowParams.has('playerWindow');
  const [playerFrameless, setPlayerFrameless] = useState(detachedPlayer && playerWindowParams.has('frameless'));
  const [playerWindowMaximized, setPlayerWindowMaximized] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle("detached-player", detachedPlayer);
    document.documentElement.classList.toggle("frameless-player", detachedPlayer && playerFrameless);
    return () => {
      document.documentElement.classList.remove("detached-player", "frameless-player");
    };
  }, [detachedPlayer, playerFrameless]);
  const loadMovieIntoPlayer = (movie: MovieRecord) => detachedPlayer ? loadInlineMovie(movie) : desktopApi.openPlayerWindow(movie.id).then(() => {});
  useEffect(() => {
    if (!detachedPlayer || !desktopApi) return;
    let active = true;
    const open = (movie: MovieRecord | null) => { if (!active) return; setActivePage('player'); if (movie) {setMovies(previous=>[...previous.filter(item=>item.id!==movie.id),movie]);setAllMoviesPool(previous=>[...previous.filter(item=>item.id!==movie.id),movie]);void loadInlineMovie(movie);} };
    const stop = desktopApi.onPlayerWindowMovie(open); void desktopApi.getPlayerWindowMovie().then(open);
    return () => { active = false; stop(); };
  }, [desktopApi, detachedPlayer]);

  useEffect(() => {const clear=()=>setSelectedIds([]);window.addEventListener('mla-library-mode',clear);return()=>window.removeEventListener('mla-library-mode',clear);},[]);
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;

  const {
    selectedIds, setSelectedIds, selectionBox, gridRef,
    handleGridMouseDown, handleTileClick, toggleSelected,
  } = useSelection({ moviesRef, activePageRef });

  // A format switch can hide the selected tiles, so drop the selection like a
  // library mode switch does.
  const formatMountedRef = useRef(false);
  useEffect(() => {
    if (!formatMountedRef.current) {
      formatMountedRef.current = true;
      return;
    }
    setSelectedIds([]);
  }, [formatFilter]);

  const selectedMovie = useMemo(
    () => movies.find((movie) => movie.id === selectedMovieId) ?? null,
    [movies, selectedMovieId]
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  async function renameMovieFile(id: string, action: "rename" | "move" | "javdatabase"): Promise<void> {
    if (!desktopApi) return;
    setContextMenu(null);
    try {
      const result = await desktopApi.renameMovieFile(id, action);
      if (!result.changed) return;
      setStatusMessage("Saved video as " + result.fileName + ".");
      await refreshMovies(deferredSearch);
      setAllMoviesPool(await desktopApi.listAllMovies());
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not rename the video.");
    }
  }

  async function setMovieDisplayName(id: string, displayName: string): Promise<void> {
    if (!desktopApi) return;
    setDisplayNameDialog(null);
    try {
      await desktopApi.setMovieDisplayName(id, displayName);
      setStatusMessage(displayName.trim() ? "Display name updated." : "Display name cleared.");
      await refreshMovies(deferredSearch);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not update the display name.");
    }
  }

  async function removeMovies(ids: string[], action: "library" | "trash" | "delete-permanently"): Promise<void> {
    if (!desktopApi) return;
    setContextMenu(null);
    try {
      const result = await desktopApi.removeMovies(ids, action);
      if (result.cancelled) return;
      const removed = new Set(result.removed);
      setSelectedIds(current => current.filter(id => !removed.has(id)));
      setStatusMessage("Removed " + removed.size + " movie(s)." + (result.failed.length ? " " + result.failed.length + " could not be removed: " + result.failed[0].error : ""));
      await refreshMovies(deferredSearch);
      setAllMoviesPool(await desktopApi.listAllMovies());
    } catch (error) { setStatusMessage(error instanceof Error ? error.message : "Could not remove movies."); }
  }

  async function removeNoPosterNonAvMovies(): Promise<void> {
    if (!desktopApi || removingNoPosterNonAv) return;
    setRemovingNoPosterNonAv(true);
    setStatusMessage("Finding non-AV entries without posters…");
    try {
      const result = await desktopApi.removeNoPosterNonAvMovies();
      if (result.cancelled) return;
      if (result.removed.length === 0) {
        setStatusMessage("No library entries match — every non-AV video already has a poster.");
        return;
      }
      setStatusMessage("Removed " + result.removed.length + " non-AV movie(s) without posters." + (result.failed.length ? " " + result.failed.length + " failed: " + result.failed[0].error : ""));
      await refreshMovies(deferredSearch);
      setAllMoviesPool(await desktopApi.listAllMovies());
    } catch (error) { setStatusMessage(error instanceof Error ? error.message : "Could not run the cleanup."); }
    finally { setRemovingNoPosterNonAv(false); }
  }

  const organizationPreview = useMemo(
    () => buildOrganizationPreview(organizationDraft, selectedMovie),
    [organizationDraft, selectedMovie]
  );

  const {
    sidebarCollapsed, setSidebarCollapsed,
    sidebarWidth,
    handleSidebarDragStart,
  } = useSidebarResize();

  // ── Handler hooks ─────────────────────────────────────────────────────────
  const {
    handleScanSaved,
    openScanOptions,
    handleConfirmScanOptions,
    scanSourceMode,
    setScanSourceMode,
  } = useScanHandlers({
    desktopApi,
    appState,
    isScanning,
    scanOptionsDraft,
    setScanOptionsDraft,
    deferredSearch,
    refreshMovies,
    initFromAppState,
    setAppState,
    setStatusMessage,
    setLastScanSummary,
    setDuplicateGroups,
    setDuplicateSelections,
    setShowScanOptionsPrompt,
    setPendingScanMode,
  });

  const {
    handleMoveOne,
    selectAllMode,
    handleBatchMove,
    moveIds,
    moveIdsToFolder,
    selectMissingPosterTitles,
    handlePickLibraryFolder,
  } = useLibraryActions({
    desktopApi,
    movies,
    selectedIds,
    setSelectedIds,
    deferredSearch,
    refreshMovies,
    initFromAppState,
    setAppState,
    setStatusMessage,
  });

  const {
    handleBackfillPosters,
    handleRefreshActressPhotos,
    handleRefreshSelectedPosters,
    handleAddSubtitleDir,
    handleRemoveSubtitleDir,
    handleRunSubtitleScan,
    handleSavePlayerSettings,
  } = useMediaActions({
    desktopApi,
    selectedIds,
    deferredSearch,
    playerSettings,
    refreshMovies,
    refreshPostersOnly,
    setMovies,
    setActressPhotos,
    setActressAliases,
    setAllMoviesPool,
    setStatusMessage,
    setSubtitleScanRunning,
    setSubtitleScanResult,
    setAppState,
    setIsRefreshingActressPhotos,
  });

  useBootstrap({
    desktopApi,
    formatFilter,
    initFromAppState,
    setAppState,
    setMovies,
    setMovieTotalCount,
    setMovieLoadOffset,
    setSelectedMovieId,
    setAllMoviesPool,
    setActressPhotos,
    setPlayerSettings: player.setPlayerSettings,
    setPlayerVolume: player.setPlayerVolume,
    setStatusMessage,
  });

  const {
    resolveGroup: handleResolveGroup,
    resolveAll: handleResolveAll,
    skipAll: handleSkipAllDuplicates,
  } = useDuplicateResolution({
    desktopApi,
    duplicateGroups,
    duplicateSelections,
    setDuplicateGroups,
    setStatusMessage,
    refreshMovies: () => refreshMovies(deferredSearch),
  });

  // Batch toolbar actions share one post-step: look for duplicate rows the
  // relink/rename just created and resolve them with the main process's
  // guarded duplicate service. The renderer never decides which file to keep.
  async function autoResolveAffected(ids: string[]): Promise<number> {
    if (!desktopApi?.autoResolveAffectedDuplicates || ids.length === 0) return 0;
    const result = await desktopApi.autoResolveAffectedDuplicates(ids);
    if (result.failed.length) {
      setStatusMessage(`${result.failed.length} duplicate(s) could not be resolved: ${result.failed[0].error}`);
    }
    return result.deleted;
  }

  async function handleBatchConvertToMp4(ids: string[]): Promise<void> {
    if (!desktopApi?.processingEnqueueMovie) return;
    const targets = ids
      .map((id) => movies.find((movie) => movie.id === id) ?? allMoviesPool.find((movie) => movie.id === id))
      .filter((movie): movie is MovieRecord => movie !== undefined && !isMp4Path(movie.sourcePath));
    if (targets.length === 0) {
      setStatusMessage(tr("library.convertToMp4Already"));
      return;
    }
    setStatusMessage(tr("library.convertToMp4Queuing", { count: targets.length }));
    let queued = 0;
    try {
      let queue = processingQueue;
      for (const movie of targets) {
        queue = await desktopApi.processingEnqueueMovie(movie.id);
        queued += 1;
        // Keep the shown queue current even if a later enqueue fails.
        setProcessingQueue(queue);
      }
      setSelectedIds([]);
      setStatusMessage(tr("library.convertToMp4Queued", { count: targets.length }));
    } catch (error) {
      const detail = error instanceof Error ? error.message : tr("library.convertToMp4Failed");
      setStatusMessage(
        queued > 0
          ? `${tr("library.convertToMp4Partial", { queued, count: targets.length })} ${detail}`
          : detail
      );
    }
  }

  async function handleBatchRelink(ids: string[]): Promise<void> {
    if (!desktopApi?.batchRelinkMissingMovies) return;
    setStatusMessage("Relinking selected movies…");
    try {
      const result = await desktopApi.batchRelinkMissingMovies(ids);
      if (result.error) throw new Error(result.error);
      if (result.relinked.length === 0) {
        setStatusMessage(result.attempted.length
          ? "No unambiguous file matches were found in that folder."
          : "None of the selected movies are missing.");
        return;
      }
      await refreshMovies(deferredSearch);
      const groups = await autoResolveAffected(result.relinked);
      await refreshMovies(deferredSearch);
      setAllMoviesPool(await desktopApi.listAllMovies());
      setSelectedIds([]);
      setStatusMessage(
        `Relinked ${result.relinked.length} movie(s).` +
        (groups > 0 ? ` Auto-resolved ${groups} duplicate(s).` : "")
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Batch relink failed.");
    }
  }

  async function handleBatchRename(ids: string[]): Promise<void> {
    if (!desktopApi?.autoRenameFromJavDatabase) return;
    setStatusMessage("Renaming selected movies…");
    try {
      const { results } = await desktopApi.autoRenameFromJavDatabase(ids);
      const renamed = results.filter((result) => result.status === "renamed").map((result) => result.id);
      const failed = results.filter((result) => result.status === "failed" || result.status === "skipped").length;
      if (renamed.length === 0) {
        setStatusMessage(failed ? `No movies were renamed (${failed} skipped or failed).` : "Movie names were already up to date.");
        return;
      }
      await refreshMovies(deferredSearch);
      const groups = await autoResolveAffected(renamed);
      await refreshMovies(deferredSearch);
      setAllMoviesPool(await desktopApi.listAllMovies());
      setSelectedIds([]);
      setStatusMessage(
        `Renamed ${renamed.length} movie(s).` +
        (failed ? ` ${failed} skipped or failed.` : "") +
        (groups > 0 ? ` Auto-resolved ${groups} duplicate(s).` : "")
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Batch rename failed.");
    }
  }

  async function handleBatchReject(ids: string[]): Promise<void> {
    await removeMovies(ids, "library");
    if (!desktopApi) return;
    const groups = await autoResolveAffected(ids);
    if (groups > 0) {
      await refreshMovies(deferredSearch);
      setAllMoviesPool(await desktopApi.listAllMovies());
      setStatusMessage(`Auto-resolved ${groups} duplicate(s).`);
    }
  }

  useEffect(() => {
    if (!desktopApi || !selectedActress) {
      setSelectedActressPhotos([]);
      setSelectedActressRegionDraft("");
      return;
    }

    void desktopApi
      .actressListPhotos(selectedActress)
      .then(setSelectedActressPhotos)
      .catch(() => setSelectedActressPhotos([]));
    setSelectedActressRegionDraft(
      actressRegions[selectedActress] ??
      actressDirectory.find((entry) => entry.name === selectedActress)?.region ??
      ""
    );
  }, [desktopApi, selectedActress, actressPhotos, actressRegions, actressDirectory]);

  useEffect(() => {
    document.documentElement.dataset.theme = appState?.themeMode ?? "dark";
  }, [appState?.themeMode]);

  useEffect(() => {
    if (!desktopApi) {
      return;
    }

    return desktopApi.onGentleUnlockResult(async (result) => {
      setStatusMessage(result.message);
      if (!result.ok) {
        return;
      }

      const nextState = await desktopApi.getAppState();
      setAppState(nextState);
      initFromAppState(nextState);
      // useLibrary re-fetches the movie list when gentleUnlocked changes.
      setActivePage("library");
    });
  }, [desktopApi, initFromAppState]);

  useEffect(() => {
    if (!showPinPrompt) {
      setPinInput("");
    }
  }, [showPinPrompt]);

  // ── Keyboard shortcuts ───────────────────────────────────────────────────
  useKeyboardShortcuts({
    onToggleGentle: async () => {
      if (!desktopApi) return;
      const nextState = await desktopApi.toggleGentle();
      setAppState(nextState);
      settings.initFromAppState(nextState);
      await refreshMovies(deferredSearch);
      if (!nextState.gentleUnlocked && actressModeFilter === "gentle") {
        setActressModeFilter("all");
      }
      setStatusMessage(
        nextState.gentleUnlocked
          ? "Gentle mode enabled."
          : "Gentle mode disabled."
      );
    },
    desktopApi,
    appState,
    isScanning,
    activePageRef,
    videoRef,
    playerContainerRef,
    setActivePage,
    setContextMenu,
    setShowScanOptionsPrompt,
    setPlayerShowSubPanel,
    setPlayerShowMovieList,
    setPlayerPlaying,
    setPlayerMuted,
    setPlayerVolume,
    setPlayerRate,
    setPlayerCurrentTime,
    navigatePlaylist,
    handleScanSaved: () => void handleScanSaved(),
    openScanOptions,
    setShowPinPrompt,
  });

  // Shared scroll container for the main panels; remembers the offset per view.
  // A "view" is a page plus its drill-down state: the actress directory and an
  // actress profile share the Actresses page but are separate scroll contexts,
  // so returning to a profile lands where the user left it.
  // Declared above the loading-shell early returns so hook order never changes
  // between the booting render and the ready render.
  const contentRef = useRef<HTMLElement | null>(null);
  const scrollMemoryRef = useRef<Record<string, number>>({});
  // Set while a page restores its saved offset. Clicking a tile focuses its
  // button and the browser scrolls it into view, which would otherwise be
  // recorded as the user's new position — losing the spot they left.
  const scrollRestoringRef = useRef(false);
  const releaseTimerRef = useRef(0);
  const activeView = `${activePage}/${activePage === "actresses" ? selectedActress ?? "" : ""}`;
  const previousViewRef = useRef(activeView);
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const leaving = previousViewRef.current;
    if (leaving !== activeView) {
      if (!scrollRestoringRef.current) scrollMemoryRef.current[leaving] = el.scrollTop;
      previousViewRef.current = activeView;
    }
    const target = scrollMemoryRef.current[activeView] ?? 0;
    if (el.scrollTop !== target) {
      scrollRestoringRef.current = true;
      el.scrollTop = target;
      // Focus, reveal and paint all land inside this task's frame; releasing
      // on a timer (not rAF) survives the browser's own auto-scroll.
      window.clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = window.setTimeout(() => {
        scrollRestoringRef.current = false;
      }, 120);
    }
  }, [activeView]);
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      if (scrollRestoringRef.current) return;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        scrollMemoryRef.current[previousViewRef.current] = el.scrollTop;
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
      // Do not clear releaseTimerRef here: this cleanup runs after the layout
      // effect has already scheduled the next release. Clearing it would leave
      // scrollRestoringRef stuck at true, so user scrolls would never be saved.
    };
  }, [activeView]);

  // The full-page player fills .content completely, so there is nothing to
  // scroll — yet wheel/trackpad gestures over the player still scrolled the
  // library underneath (the player visibly slid up/down the page). Freeze
  // the container while the player page is active. The popup player is a
  // sibling of .content and never needs this.
  const playerLocked = activePage === "player";
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    el.classList.toggle("player-locked", playerLocked);
    if (playerLocked) el.scrollTop = 0;
    return () => {
      el.classList.remove("player-locked");
    };
  }, [playerLocked]);

  // Gentle state arrives over the gentle:unlockResult push channel (see
  // onGentleUnlockResult); main never emitted a second gentle:toggled
  // signal, so that dead subscription is gone.

  const uiPreferences = useMemo(() => ({
    titleLanguage: appState?.titleLanguage ?? "en",
    uiLanguage: appState?.uiLanguage ?? "en",
    setTitleLanguage: (language: TitleLanguage) => {
      void desktopApi?.setTitleLanguage(language).then((next) => setAppState(next));
    },
    setUiLanguage: (language: UiLanguage) => {
      void desktopApi?.setUiLanguage(language).then((next) => setAppState(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [appState?.titleLanguage, appState?.uiLanguage, desktopApi]);

  // Sidebar page names follow the interface language. Declared above the early
  // returns so the hook order is stable across renders.
  const tr = useT();

  if (!desktopApi) {
    return (
      <div className="loading-shell">
        MLA+ is waiting for the Electron desktop bridge. Restart the app window if this screen stays here.
      </div>
    );
  }

  if (!appState) {
    return <div className="loading-shell">Booting MLA+ desktop shell...</div>;
  }

  const playerPopupMovie =
    allMoviesPool.find((movie) => movie.id === playerMovieId) ??
    movies.find((movie) => movie.id === playerMovieId) ??
    null;

  function handleClosePlayerPopup(): void {
    videoRef.current?.pause();
    setPlayerMovieId(null);
    setPlayerFileUrl("");
    setPlayerPopupOpen(false);
  }

  // ±10s seek from the popup's header buttons — the same step the control
  // bar's ⏪/⏩ use, clamped to the media length once metadata is known.
  function handlePopupSeek(deltaSeconds: number): void {
    const video = videoRef.current;
    if (!video) return;
    const duration = video.duration;
    const upper = Number.isFinite(duration) && duration > 0 ? duration : Number.MAX_SAFE_INTEGER;
    video.currentTime = Math.max(0, Math.min(upper, video.currentTime + deltaSeconds));
    setPlayerCurrentTime(video.currentTime);
    void handlePlaybackTimeUpdate(video.currentTime);
  }

  // Quick-play from a library tile: same flow as the context menu's
  // "Open in built-in player" — load the movie and pop the player up.
  function handlePlayMovieFromLibrary(movie: MovieRecord): void {
    void loadMovieIntoPlayer(movie);
    setPlayerPopupOpen(true);
  }

  // Sidebar page names follow the interface language.
  const localizedPages = pages.map((page) => ({
    ...page,
    label: tr(`nav.${page.id}`)
  }));
  // The player element is mounted exactly once — either as the full page
  // (activePage === "player") or inside the floating popup below. Rendering
  // it in two places would duplicate the <video> element and its refs.
  const playerPageElement = (
    <PlayerPage
      movies={movies}
      allMoviesPool={allMoviesPool}
      playerMovieId={playerMovieId}
      videoRef={videoRef as React.RefObject<HTMLVideoElement>}
      playerContainerRef={playerContainerRef as React.RefObject<HTMLElement>}
      playerConfigRef={playerConfigRef as React.RefObject<HTMLElement>}
      playerFileUrl={playerFileUrl}
      playerPlaying={playerPlaying}
      playerMuted={playerMuted}
      playerVolume={playerVolume}
      playerRate={playerRate}
      playerCurrentTime={playerCurrentTime}
      playerDuration={playerDuration}
      playerPlaybackError={playerPlaybackError}
      playerIsFullscreen={playerIsFullscreen}
      playerSettings={playerSettings}
      playerShowConfig={playerShowConfig}
      playerShowMovieList={playerShowMovieList}
      playerHoveredMovieId={playerHoveredMovieId}
      playerShowSubPanel={playerShowSubPanel}
      playerSubTrackUrl={playerSubTrackUrl}
      playerSubTrackLang={playerSubTrackLang}
      playerSubTargetLang={playerSubTargetLang}
      playerSubtitles={playerSubtitles}
      playerSubSearching={playerSubSearching}
      playerSubHasSearched={playerSubHasSearched}
      playerSubDownloadingId={playerSubDownloadingId}
      setPlayerPlaying={setPlayerPlaying}
      setPlayerMuted={setPlayerMuted}
      setPlayerVolume={setPlayerVolume}
      setPlayerRate={setPlayerRate}
      setPlayerCurrentTime={setPlayerCurrentTime}
      setPlayerDuration={setPlayerDuration}
      setPlayerPlaybackError={setPlayerPlaybackError}
      setPlayerSettings={setPlayerSettings}
      setPlayerShowConfig={setPlayerShowConfig}
      setPlayerShowMovieList={setPlayerShowMovieList}
      setPlayerHoveredMovieId={setPlayerHoveredMovieId}
      setPlayerShowSubPanel={setPlayerShowSubPanel}
      setPlayerSubTrackUrl={setPlayerSubTrackUrl}
      setPlayerSubTargetLang={setPlayerSubTargetLang}
      setPlayerSubtitles={setPlayerSubtitles}
      setPlayerSubHasSearched={setPlayerSubHasSearched}
      loadMovieIntoPlayer={loadMovieIntoPlayer}
      navigatePlaylist={navigatePlaylist}
      applySubtitle={applySubtitle}
      handleSearchSubtitles={handleSearchSubtitles}
      handleDownloadSubtitle={handleDownloadSubtitle}
      convertMovieToMp4={convertMovieToMp4}
      pendingRestorePositionRef={pendingRestorePositionRef}
      handlePlaybackTimeUpdate={handlePlaybackTimeUpdate}
      handlePlaybackEnded={handlePlaybackEnded}
      playerSaveSettings={async (s) => { await desktopApi?.playerSaveSettings(s); }}
      playerDownloadSubtitleFile={async (url) => desktopApi?.playerDownloadSubtitle(url) ?? null}
      playerOpenFile={async (filePath) => { await desktopApi?.openFile(filePath); }}
      playerShowInFolder={async (filePath) => { await desktopApi?.showInFolder(filePath); }}
      detachedWindow={detachedPlayer}
      frameless={playerFrameless}
      windowMaximized={playerWindowMaximized}
      onToggleFrameless={() => {
        const video = videoRef.current;
        const positionSeconds = video?.currentTime ?? playerCurrentTime;
        const wasPlaying = Boolean(video && !video.paused);
        void desktopApi.setPlayerFrameless(!playerFrameless).then(() => {
          setPlayerFrameless(value => !value);
          pendingRestorePositionRef.current = positionSeconds;
          setPlayerPlaying(wasPlaying);
          if (wasPlaying) window.setTimeout(() => { if (!videoRef.current) return; void videoRef.current.play().catch(() => {}); }, 250);
        });
      }}
      onWindowAction={(action) => {
        void desktopApi.playerWindowAction(action).then(result => setPlayerWindowMaximized(result.maximized));
      }}
    />
  );

  return (
    <UiPreferencesContext.Provider value={uiPreferences}>
    <div className="app-shell">
      <AppSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        width={sidebarWidth}
        onResizeStart={handleSidebarDragStart}
        pages={localizedPages}
        activePage={activePage}
        onNavigate={(page) => {
          if (page === 'player' && !detachedPlayer) { void desktopApi.openPlayerWindow(); return; }
          setActivePage(page);

        }}
        movies={movies}
        onOpenBrowser={desktopApi.openBrowser ? openBrowser : undefined}
        isScanning={isScanning}
        onOpenScanOptions={openScanOptions}
        onCancelScan={() => void desktopApi?.cancelScan()}
        gentleUnlocked={appState?.gentleUnlocked ?? false}
        statusMessage={statusMessage}
      />

      <main className="content" ref={contentRef}>
        {/* The hidden title bar leaves a 40px strip above the sticky topbar
            where no renderer element claimed the drag region, so the window
            could not be moved by grabbing its top edge. */}
        <div className="window-drag-strip" aria-hidden="true" />
        <AppTopBar
          searchInput={searchInput}
          onSearchChange={setSearchInput}
          isScanning={isScanning}
          gentleUnlocked={appState?.gentleUnlocked ?? false}
          displayName={appState?.displayName}
          version={appState?.version}
          scanProgress={scanProgress}
          scanStageLabel={scanStageLabel}
          processingQueue={processingQueue}
          lastScanSummaryInvalidFiles={lastScanSummary?.invalidFiles ?? []}
          getRejectedStatusLabel={getRejectedStatusLabel}
        />

        <PageSlot active={activePage === "home"} name="home">
          <HomePage
            movieTotalCount={movieTotalCount}
            appState={appState}
            lastScanSummary={lastScanSummary}
            processingQueue={processingQueue}
          />
        </PageSlot>

        <BrowsePanel
          active={BROWSE_PAGES.includes(activePage)}
          actressCount={actressDirectory.length}
          actressesView={
            <ActressesPage
              actressDirectory={actressDirectory}
              actressGridCols={actressGridCols}
              actressIndex={movieActressIndex}
              actressModeFilter={actressModeFilter}
              allMoviesPool={allMoviesPool}
              gentleUnlocked={appState?.gentleUnlocked ?? false}
              isRefreshingActressPhotos={isRefreshingActressPhotos}
              movieLabelFields={appState.movieLabelFields}
              movies={movies}
              onAddActressPhoto={async (name) => {
                if (!desktopApi) return;
                const updated = await desktopApi.actressSetPhoto(name);
                setActressPhotos(updated);
                if (selectedActress === name) {
                  const photos = await desktopApi.actressListPhotos(name);
                  setSelectedActressPhotos(photos);
                }
              }}
              onAssignMovies={async (name, ids) => {
                if (!desktopApi) throw new Error("Desktop connection is unavailable.");
                const result = await desktopApi.linkActressMovies(name, ids);
                setAllMoviesPool(await desktopApi.listAllMovies());
                await refreshMovies(deferredSearch);
                if (!result.updated.length) throw new Error(result.failed[0]?.error || "No movies were linked.");
                setSelectedActress(result.name);
                setStatusMessage("Linked " + result.updated.length + " movie(s) to " + result.name + ".");
                if (result.failed.length) throw new Error(result.failed.length + " movie(s) could not be linked: " + result.failed[0].error);
              }}
              onOpenDetails={setDetailMovieId}
              onPlayMovie={(movie) => { void loadMovieIntoPlayer(movie); setPlayerPopupOpen(true); }}
              onRefreshActressPhotos={handleRefreshActressPhotos}
              onRemoveActressPhoto={async (name, photoUrl) => {
                if (!desktopApi) return;
                const updated = await desktopApi.actressRemovePhoto(name, photoUrl);
                setActressPhotos(updated);
                if (selectedActress === name) {
                  const photos = await desktopApi.actressListPhotos(name);
                  setSelectedActressPhotos(photos);
                }
              }}
              onRescanMetadata={desktopApi.rescanActressMetadata ? async () => {
                const result = await desktopApi.rescanActressMetadata!();
                setAllMoviesPool(await desktopApi.listAllMovies());
                await refreshMovies();
                return result;
              } : undefined}
              onSaveActressRegion={async (name, region) => {
                if (!desktopApi) return;
                const updated = await desktopApi.actressSetRegion(name, region);
                setActressRegions(updated);
                if (selectedActress === name) {
                  setSelectedActressRegionDraft(updated[name] ?? region);
                }
              }}
              onSetPrimaryActressPhoto={async (name, photoUrl) => {
                if (!desktopApi) return;
                const updated = await desktopApi.actressSetPrimaryPhoto(name, photoUrl);
                setActressPhotos(updated);
                if (selectedActress === name) {
                  const photos = await desktopApi.actressListPhotos(name);
                  setSelectedActressPhotos(photos);
                }
              }}
              order={actressOrder}
              query={actressQuery}
              region={actressRegionFilter}
              selectedActress={selectedActress}
              selectedActressPhotos={selectedActressPhotos}
              selectedActressRegion={selectedActressRegionDraft}
              selectedMovieId={selectedMovieId}
              setActressContextMenu={setActressContextMenu}
              setActressModeFilter={setActressModeFilter}
              setActressSortMode={setActressSortMode}
              setActivePage={setActivePage}
              setIsRefreshingActressPhotos={setIsRefreshingActressPhotos}
              setQuery={setActressQuery}
              setRegion={setActressRegionFilter}
              setSelectedActress={setSelectedActress}
              setSelectedActressRegion={setSelectedActressRegionDraft}
              setSelectedMovieId={setSelectedMovieId}
              setContextMenu={setContextMenu}
              actressPhotos={actressPhotos}
              setActressPhotos={setActressPhotos}
            />
          }
          dock={
            <JavBossFilterBar
              actressOptions={actressOptions}
              actressFilters={browseView === "actresses" ? {
                gentleUnlocked: appState?.gentleUnlocked ?? false,
                modeFilter: actressModeFilter,
                order: actressOrder,
                profileCount: actressDirectory.length,
                query: actressQuery,
                region: actressRegionFilter,
                regions: [...new Set(actressDirectory.map((entry) => entry.region || "Unknown"))].sort(),
                setModeFilter: setActressModeFilter,
                setOrder: setActressOrder,
                setQuery: setActressQuery,
                setRegion: setActressRegionFilter,
              } : undefined}
              changeGridColumns={changeGridColumns}
              density={density}
              formatFilter={formatFilter}
              gridColumns={gridColumns}
              groupCopies={groupCopies}
              keywordOptions={keywordOptions}
              libraryMode={{ gentleUnlocked: appState?.gentleUnlocked ?? false }}
              matchCount={movieTotalCount}
              onSearchChange={setSearchInput}
              searchInput={searchInput}
              setDensity={setDensity}
              setFormatFilter={browseView === "library" ? setFormatFilter : undefined}
              setGroupCopies={setGroupCopies}
              setSortMode={setSortMode as (value: never) => void}
              shownCount={sortedMovies.length}
              sortMode={sortMode}
              sortOptions={SORT_OPTIONS}
              view={browseView}
            />
          }
          libraryCount={movieTotalCount}
          libraryView={
            <LibraryPage
              actressIndex={movieActressIndex}
              density={density}
              gentleUnlocked={appState?.gentleUnlocked ?? false}
              onBatchRelink={handleBatchRelink}
              onBatchReject={handleBatchReject}
              onBatchRename={handleBatchRename}
              onBatchConvertToMp4={handleBatchConvertToMp4}
              gridColumns={gridColumns}
              gridRef={gridRef as React.RefObject<HTMLDivElement>}
              groupCopies={groupCopies}
              handleBatchMove={handleBatchMove}
              handleGridMouseDown={handleGridMouseDown}
              handleTileClick={handleTileClick}
              isScanning={isScanning}
              loadMoreMovies={loadMoreMovies}
              movieLabelFields={appState.movieLabelFields}
              movies={movies}
              movieTotalCount={movieTotalCount}
              modeCounts={movieModeCounts}
              onMoveIds={moveIds}
              onMoveIdsToFolder={moveIdsToFolder}
              onOpenActress={openActressProfile}
              onOpenDetails={setDetailMovieId}
              onPlayMovie={handlePlayMovieFromLibrary}
              onRemoveMovies={removeMovies}
              onSelectMissingPosters={() => void selectMissingPosterTitles()}
              onRegenerateSelectedPosters={() => void handleRefreshSelectedPosters()}
              canRegeneratePosters={selectedIds.length > 0}
              PAGE_SIZE={PAGE_SIZE}
              selectedIdSet={selectedIdSet}
              selectedMovieId={selectedMovieId}
              setContextMenu={setContextMenu}
              sortedMovies={sortedMovies}
              toggleSelected={toggleSelected}
            />
          }
          onViewChange={navigateBrowse}
          view={browseView}
        />

        <PageSlot active={activePage === "search"} name="search">
          <SearchPage
            gentleUnlocked={appState?.gentleUnlocked ?? false}
            movies={movies}
            setSelectedMovieId={setSelectedMovieId}
            setActivePage={setActivePage}
            onSubtitleGenerated={() => refreshMovies()}
            active={activePage === "search"}
          />
        </PageSlot>

        <PageSlot active={activePage === "generation"} name="generation">
          <GenerationCenter
            gentleUnlocked={appState?.gentleUnlocked ?? false}
            movies={movies}
            processingQueue={processingQueue}
            setSelectedMovieId={setSelectedMovieId}
            setActivePage={(page) => setActivePage(page)}
            onSubtitleGenerated={() => refreshMovies()}
          />
        </PageSlot>

        <MovieDetailOverlay
          actressIndex={movieActressIndex}
          gentleUnlocked={appState?.gentleUnlocked ?? false}
          isScanning={isScanning}
          labelFields={appState.movieLabelFields}
          movie={detailMovie}
          onClose={() => setDetailMovieId(null)}
          onOpenActress={openActressProfile}
          onOpenInPlayer={(movie) => { void loadMovieIntoPlayer(movie); setPlayerPopupOpen(true); }}
          onPlay={(movie) => { void loadMovieIntoPlayer(movie); setPlayerPopupOpen(true); }}
          onRegeneratePoster={(movieId) => void handleRefreshSelectedPosters([movieId])}
          onRemove={(movieId, action) => void removeMovies([movieId], action)}
          onMoveToMode={(movieId, mode) => void moveIds([movieId], mode)}
          onSaveTitles={(movieId, titles) =>
            desktopApi.setMovieTitles(movieId, titles).then(() => refreshMoviesRef.current())
          }
        />

        {activePage === "player" && playerPageElement}

        <PageSlot active={activePage === "settings"} name="settings">
          <SettingsPage
            appState={appState}
            selectedMovieIds={selectedIds}
            metadataDraft={metadataDraft}
            setMetadataDraft={setMetadataDraft}
            onSaveMetadataSettings={handleSaveMetadataSettings}
            onBackfillPosters={handleBackfillPosters}
            organizationDraft={organizationDraft}
            setOrganizationDraft={setOrganizationDraft}
            themeModeDraft={themeModeDraft}
            setThemeModeDraft={setThemeModeDraft}
            onSaveThemeMode={handleSaveThemeMode}
            onSaveMovieLabelFields={async (fields: MovieLabelField[]) => {
              const nextState = await desktopApi.setMovieLabelFields(fields);
              setAppState(nextState);
              setStatusMessage(`Movie tile labels saved: ${fields.length} field${fields.length === 1 ? "" : "s"}.`);
            }}
            organizationPreview={organizationPreview}
            onSaveOrganizationSettings={handleSaveOrganizationSettings}
            applyOrganizationPreset={applyOrganizationPreset}
            insertOrganizationToken={insertOrganizationToken}
            setFocusedOrganizationField={setFocusedOrganizationField}
            playerSettings={playerSettings}
            setPlayerSettings={setPlayerSettings}
            setPlayerVolume={setPlayerVolume}
            onSavePlayerSettings={handleSavePlayerSettings}
            subtitleScanRunning={subtitleScanRunning}
            subtitleScanResult={subtitleScanResult}
            onAddSubtitleDir={handleAddSubtitleDir}
            onRemoveSubtitleDir={handleRemoveSubtitleDir}
            onRunSubtitleScan={handleRunSubtitleScan}
            onPickLibraryFolder={handlePickLibraryFolder}
          />
        </PageSlot>
      </main>

      {activePage !== "player" && playerPopupOpen && playerMovieId && (
        <PlayerPopup
          title={playerPopupMovie?.title ?? ""}
          onClose={handleClosePlayerPopup}
          onSeek={handlePopupSeek}
        >
          {playerPageElement}
        </PlayerPopup>
      )}

      {showScanOptionsPrompt && (
        <ScanOptionsDialog
          pendingScanMode={pendingScanMode}
          organizationDraft={organizationDraft}
          scanOptionsDraft={scanOptionsDraft}
          scanSourceMode={scanSourceMode}
          onChangeScanOption={(key, value) => {
            setScanOptionsDraft((current) => {
              const next = { ...current, [key]: value };
              // mutual exclusion for library mode
              if (key === "addToNormalModeLibrary" && value === true) next.addToGentleModeLibrary = false;
              if (key === "addToGentleModeLibrary" && value === true) next.addToNormalModeLibrary = false;
              return next;
            });
          }}
          onChangeScanSource={setScanSourceMode}
          onConfirm={() => void handleConfirmScanOptions()}
          onClose={() => setShowScanOptionsPrompt(false)}
        />
      )}

      {selectionBox && (
        <div
          className="selection-box"
          style={{
            height: selectionBox.height,
            left: selectionBox.left,
            top: selectionBox.top,
            width: selectionBox.width
          }}
        />
      )}

      {contextMenu && (
        <ContextMenu
          contextMenu={contextMenu}
          isSelected={selectedIdSet.has(contextMenu.movie.id)}
          onClose={() => setContextMenu(null)}
          onOpenInPlayer={() => {
            void loadMovieIntoPlayer(contextMenu.movie);
            setPlayerPopupOpen(true);
            setContextMenu(null);
          }}
          onOpenExternal={() => { void desktopApi?.openFile(contextMenu.movie.sourcePath); setContextMenu(null); }}
          onOpenWithEmby={() => { void desktopApi?.openWithPlayer("emby", contextMenu.movie.sourcePath); setContextMenu(null); }}
          onOpenWithKodi={() => { void desktopApi?.openWithPlayer("kodi", contextMenu.movie.sourcePath); setContextMenu(null); }}
          onShowInFolder={() => { void desktopApi?.showInFolder(contextMenu.movie.sourcePath); setContextMenu(null); }}
          onRefreshPoster={() => { void handleRefreshSelectedPosters([contextMenu.movie.id]); setContextMenu(null); }}
          onMove={() => {
            const target = contextMenu.movie.libraryMode === "normal" ? "gentle" : "normal";
            void handleMoveOne(contextMenu.movie.id, target);
            setContextMenu(null);
          }}
          onMoveToFolder={() => { void moveIdsToFolder([contextMenu.movie.id]); setContextMenu(null); }}
          onToggleSelect={() => { toggleSelected(contextMenu.movie.id); setContextMenu(null); }}
          onRemoveLibrary={() => void removeMovies([contextMenu.movie.id], "library")}
          onTrashFile={() => void removeMovies([contextMenu.movie.id], "trash")}
          onDeletePermanently={() => void removeMovies([contextMenu.movie.id], "delete-permanently")}
          onRenameFile={() => void renameMovieFile(contextMenu.movie.id, "rename")}
          onAutoRename={() => void renameMovieFile(contextMenu.movie.id, "javdatabase")}
          onRenameAndMove={() => void renameMovieFile(contextMenu.movie.id, "move")}
          selectedCount={selectedIdSet.size}
          onTrashSelection={selectedIdSet.size > 1 && selectedIdSet.has(contextMenu.movie.id)
            ? () => void removeMovies([...selectedIdSet], "trash")
            : undefined}
          onCopyPath={() => { void navigator.clipboard.writeText(contextMenu.movie.sourcePath); setContextMenu(null); }}
          onCopyVideoId={contextMenu.movie.videoId ? () => { void navigator.clipboard.writeText(contextMenu.movie.videoId!); setContextMenu(null); } : undefined}
          onEditDisplayName={() => {
            setDisplayNameDialog({ movie: contextMenu.movie });
            setContextMenu(null);
          }}
          onTrimMovie={() => {
            setTrimDialog({ movie: contextMenu.movie });
            setContextMenu(null);
          }}
        />
      )}

      {trimDialog && (
        <TrimMovieDialog
          movie={trimDialog.movie}
          onClose={() => setTrimDialog(null)}
          onTrim={async (options) => {
            if (!desktopApi) throw new Error("Unavailable outside the app.");
            const result = await desktopApi.trimMovie(trimDialog.movie.id, options);
            await refreshMovies();
            return result;
          }}
        />
      )}

      {displayNameDialog && (
        <DisplayNameDialog
          movie={displayNameDialog.movie}
          onClose={() => setDisplayNameDialog(null)}
          onSave={(name) => void setMovieDisplayName(displayNameDialog.movie.id, name)}
        />
      )}

      {actressContextMenu && (
        <ActressContextMenu
          menu={actressContextMenu}
          onClose={() => setActressContextMenu(null)}
          onSetPhoto={async () => {
            if (!desktopApi) return;
            const updated = await desktopApi.actressSetPhoto(actressContextMenu.name);
            setActressPhotos(updated);
            const photos = await desktopApi.actressListPhotos(actressContextMenu.name);
            setSelectedActressPhotos(photos);
            setActressContextMenu(null);
          }}
          onRemovePhoto={async () => {
            if (!desktopApi) return;
            const updated = await desktopApi.actressRemovePhoto(actressContextMenu.name);
            setActressPhotos(updated);
            setSelectedActressPhotos([]);
            setActressContextMenu(null);
          }}
          onViewTitles={() => {
            setSelectedActress(actressContextMenu.name);
            setActressContextMenu(null);
          }}
        />
      )}

      {/* Floating scan progress bar — bottom-left corner */}
      {scanProgress && (
        <ScanToast
          scanProgress={scanProgress}
          isScanning={isScanning}
          progressPercent={progressPercent}
          scanStageLabel={scanStageLabel}
          onCancel={() => void desktopApi?.cancelScan()}
          onDismiss={() => setScanProgress(null)}
        />
      )}

      {showPinPrompt && desktopApi && !appState?.gentleUnlocked && (
        <PinPromptDialog
          pinInput={pinInput}
          onPinChange={setPinInput}
          onUnlock={async () => {
            const result = await desktopApi.verifyGentlePin(pinInput.trim());
            setStatusMessage(result.message);
            if (!result.ok) {
              return;
            }

            const nextState = await desktopApi.getAppState();
            setAppState(nextState);
            initFromAppState(nextState);
            setActivePage("library");
            setShowPinPrompt(false);
          }}
          onClose={() => setShowPinPrompt(false)}
        />
      )}

      {/* Duplicate resolution modal */}
      {duplicateGroups.length > 0 && !isScanning && (
        <DuplicateResolutionModal
          duplicateGroups={duplicateGroups}
          duplicateSelections={duplicateSelections}
          onSelectFile={(groupKey, filePath) =>
            setDuplicateSelections((s) => ({ ...s, [groupKey]: filePath }))
          }
          onResolveGroup={(groupKey) => void handleResolveGroup(groupKey)}
          onResolveAll={() => void handleResolveAll()}
          onSkipAll={handleSkipAllDuplicates}
        />
      )}
    </div>
    </UiPreferencesContext.Provider>
  );
}
