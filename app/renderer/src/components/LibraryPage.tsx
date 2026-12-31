import { LibraryModeSwitch } from "./LibraryModeSwitch";
import { LibraryCounts } from "./LibraryCounts";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { LibraryMode, MovieLabelField, MovieModeCounts, MovieRecord } from "../../../shared/contracts";
import { distinctPosterMovies } from "../distinctPosterMovies";
import { MovieTile } from "./MovieTile";
import { MovieIconTile } from "./MovieIconTile";
import { LibraryDropPanel } from "./LibraryDropPanel";
import { BatchRejectRenameDialog } from "./BatchRejectRenameDialog";
import { facesForMovie, type MovieActressIndex } from "../hooks/useMovieActressIndex";
import type { BrowseDensity } from "./BrowseDock";
import { useT } from "../hooks/useT";

interface LibraryPageProps {
  movies: MovieRecord[];
  sortedMovies: MovieRecord[];
  movieTotalCount: number;
  /** Filtered counts per library mode for the current search and format filter. */
  modeCounts?: MovieModeCounts;
  gridColumns: number;
  selectedMovieId: string | null;
  selectedIdSet: Set<string>;
  isScanning: boolean;
  gridRef: React.RefObject<HTMLDivElement | null>;
  handleGridMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  handleTileClick: (movie: MovieRecord, event: React.MouseEvent) => void;
  toggleSelected: (movieId: string) => void;
  setContextMenu: (menu: { movie: MovieRecord; x: number; y: number } | null) => void;
  /** Opens the full movie panel for one id. */
  onOpenDetails: (movieId: string) => void;
  gentleUnlocked: boolean;
  handleBatchMove: (mode: LibraryMode) => Promise<void>;
  /** Move an explicit id list between library modes (drag panel). */
  onMoveIds?: (ids: string[], mode: LibraryMode) => Promise<void>;
  /** Move an explicit id list into a user-picked folder (drag panel). */
  onMoveIdsToFolder?: (ids: string[]) => Promise<void>;
  onRemoveMovies?: (ids: string[], action: "library" | "trash" | "delete-permanently") => Promise<void>;
  loadMoreMovies: () => Promise<void>;
  PAGE_SIZE: number;
  onPlayMovie: (movie: MovieRecord) => void;
  movieLabelFields: MovieLabelField[];
  /** Icons (compact) or Cards (full metadata). Defaults to icons. */
  density: BrowseDensity;
  /** Group duplicate copies before rendering. Owned by the Filter dock. */
  groupCopies: boolean;
  /** movie id → cast faces, so each card can show its actress badges. */
  actressIndex?: MovieActressIndex;
  onOpenActress?: (name: string) => void;
  /** Select all titles without a poster across the whole library. */
  onSelectMissingPosters?: () => void;
  /** Regenerate posters for the currently selected titles. */
  onRegenerateSelectedPosters?: () => void;
  /** Whether poster regeneration is allowed right now. */
  canRegeneratePosters?: boolean;
  /** Relink selected missing movies, then auto-resolve affected duplicates. */
  onBatchRelink?: (ids: string[]) => Promise<void>;
  /** Reject selected movies, then auto-resolve affected duplicates. */
  onBatchReject?: (ids: string[]) => Promise<void>;
  /** JAV-rename selected movies, then auto-resolve duplicates. */
  onBatchRename?: (ids: string[]) => Promise<void>;
  /** Queue selected movies for MP4 conversion. */
  onBatchConvertToMp4?: (ids: string[]) => Promise<void>;
}

export function LibraryPage({
  movies,
  sortedMovies,
  movieTotalCount,
  modeCounts,
  gridColumns,
  selectedMovieId,
  selectedIdSet,
  isScanning,
  gridRef,
  handleGridMouseDown,
  handleTileClick,
  toggleSelected,
  setContextMenu,
  onOpenDetails,
  gentleUnlocked,
  handleBatchMove,
  onMoveIds,
  onMoveIdsToFolder,
  onRemoveMovies,
  loadMoreMovies,
  PAGE_SIZE,
  onPlayMovie,
  movieLabelFields,
  density,
  groupCopies,
  actressIndex,
  onOpenActress,
  onSelectMissingPosters,
  onRegenerateSelectedPosters,
  canRegeneratePosters = false,
  onBatchRelink,
  onBatchReject,
  onBatchRename,
  onBatchConvertToMp4,
}: LibraryPageProps) {
    const tr = useT();
  const selectedIds = [...selectedIdSet];
  const posterMovies = distinctPosterMovies(
    sortedMovies.filter((movie) => gentleUnlocked || movie.libraryMode !== "gentle"),
    groupCopies,
  );

  // Dragging a tile carries the whole selection (or just that tile if it is
  // not selected) so the drop panel can act on the dragged ids.
  const handleTileDragStart = (movie: MovieRecord, event: React.DragEvent) => {
    const ids = selectedIdSet.has(movie.id) ? selectedIds : [movie.id];
    try {
      event.dataTransfer.setData("application/x-mla-movie-ids", JSON.stringify(ids));
      event.dataTransfer.setData("text/plain", movie.title);
      event.dataTransfer.effectAllowed = "move";
    } catch {
      /* dataTransfer can be unavailable for synthetic events */
    }
    window.dispatchEvent(new CustomEvent("mla-tiles-drag", { detail: ids.length }));
  };
  const hasMoreMovies = movies.length < movieTotalCount;
  const loadMoreRef = useRef(loadMoreMovies);
  loadMoreRef.current = loadMoreMovies;
  const loadingMoreRef = useRef(false);
  const loadMoreBarRef = useRef<HTMLDivElement | null>(null);

  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [rejectRenameOpen, setRejectRenameOpen] = useState(false);

  async function runBatch(action: (() => Promise<void> | void) | undefined) {
    if (!action || batchBusy) return;
    setBatchBusy(true);
    try { await action(); }
    finally { setBatchBusy(false); }
  }
  async function loadNextPage() {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadError(false);
    try { await loadMoreRef.current(); }
    catch { setLoadError(true); }
    finally { loadingMoreRef.current = false; setLoadingMore(false); }
  }

  // Load the next page before the sentinel reaches the visible edge of the
  // app's actual scrolling container. The button remains as a retry fallback.
  useEffect(() => {
    const bar = loadMoreBarRef.current;
    if (!hasMoreMovies || loadError || !bar || typeof IntersectionObserver === "undefined") return;
    const scrollRoot = bar.closest<HTMLElement>(".content");
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting && entry.target.isConnected) || loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
        setLoadError(false);
        void loadMoreRef.current()
          .catch(() => setLoadError(true))
          .finally(() => {
            loadingMoreRef.current = false;
            setLoadingMore(false);
          });
      },
      { root: scrollRoot, rootMargin: "600px 0px" },
    );
    observer.observe(bar);
    return () => observer.disconnect();
  }, [hasMoreMovies, movies.length, groupCopies, loadError]);

  return (
    <section className="page library-page">
      <div className="panel">
        <div className="panel-header library-panel-header">
          <LibraryModeSwitch gentleUnlocked={gentleUnlocked} modeCounts={modeCounts} />
          {onSelectMissingPosters && (
            <button
              className="ghost-button"
              disabled={isScanning}
              onClick={onSelectMissingPosters}
              type="button"
            >
              {tr("library.selectMissingPosters")}
            </button>
          )}
          {onRegenerateSelectedPosters && (
            <button
              className="ghost-button"
              disabled={isScanning || !canRegeneratePosters}
              onClick={onRegenerateSelectedPosters}
              type="button"
            >
              {tr("library.regenerateSelectedPosters")}
            </button>
          )}
        </div>

        <LibraryCounts
          gentleUnlocked={gentleUnlocked}
          loaded={movies.length}
          shown={posterMovies.length}
          matched={movieTotalCount}
          grouped={groupCopies}
        />

        <div
          className={`movie-grid movie-grid-${density}`}
          data-density={density}
          onMouseDown={handleGridMouseDown}
          ref={gridRef}
          style={{ "--cols": gridColumns, marginTop: "0.55rem" } as React.CSSProperties}
        >
          {posterMovies.map((movie) =>
            density === "icons" ? (
              <MovieIconTile
                key={movie.id}
                actressIndex={actressIndex}
                isActive={movie.id === selectedMovieId}
                isSelected={selectedIdSet.has(movie.id)}
                labelFields={movieLabelFields}
                movie={movie}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ movie, x: e.clientX, y: e.clientY });
                }}
                onClick={(event) => handleTileClick(movie, event)}
                onOpenActress={onOpenActress}
                onOpenDetails={() => onOpenDetails(movie.id)}
                onPlay={() => onPlayMovie(movie)}
                onDragStartMovie={handleTileDragStart}
                onToggleSelect={() => toggleSelected(movie.id)}
                showCheckbox
              />
            ) : (
              <MovieTile
                key={movie.id}
                movie={movie}
                faces={actressIndex ? facesForMovie(actressIndex, movie) : undefined}
                labelFields={movieLabelFields}
                isActive={movie.id === selectedMovieId}
                isSelected={selectedIdSet.has(movie.id)}
                showCheckbox
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ movie, x: e.clientX, y: e.clientY });
                }}
                onClick={(event) => handleTileClick(movie, event)}
                onOpenActress={onOpenActress}
                onToggleSelect={() => toggleSelected(movie.id)}
                onPlay={() => onPlayMovie(movie)}
                onDragStartMovie={handleTileDragStart}
              />
            ),
          )}
        </div>
        {hasMoreMovies && (
          <div className="load-more-bar" ref={loadMoreBarRef}>
            <span className="load-more-count">{tr("library.loadCount", { loaded: movies.length, total: movieTotalCount })}</span>
            <button
              className="ghost-button"
              disabled={loadingMore}
              onClick={() => void loadNextPage()}
              type="button"
            >
              {loadingMore ? tr("library.loadingMore") : loadError ? tr("library.retryLoading") : tr("library.loadMore", { count: Math.min(PAGE_SIZE, movieTotalCount - movies.length) })}
            </button>
          </div>
        )}

        {selectedIdSet.size > 0 && (
          <div className="library-selection-bar" role="group" aria-label={tr("library.selectionActions")}>
            <span className="library-selection-count">{tr("library.selected", { count: selectedIdSet.size })}</span>
            {onBatchRelink && (
              <button
                className="ghost-button"
                disabled={isScanning || batchBusy}
                onClick={() => void runBatch(() => onBatchRelink(selectedIds))}
                title={tr("library.batchRelinkHelp")}
                type="button"
              >
                {tr("library.batchRelink")}
              </button>
            )}
            {onBatchConvertToMp4 && (
              <button
                className="ghost-button"
                disabled={isScanning || batchBusy}
                onClick={() => void runBatch(() => onBatchConvertToMp4(selectedIds))}
                type="button"
              >
                {tr("library.convertToMp4")}
              </button>
            )}
            {(onBatchRename || onBatchReject || onRemoveMovies) && (
              <button
                className="ghost-button"
                disabled={isScanning || batchBusy}
                onClick={() => setRejectRenameOpen(true)}
                type="button"
              >
                {tr("library.batchRejectRename")}
              </button>
            )}
            {onRemoveMovies && (
              <>
                <button className="ghost-button danger" type="button" disabled={isScanning} onClick={() => void onRemoveMovies([...selectedIdSet], "library")}>{tr("library.removeSelected")}</button>
                <button className="ghost-button danger" type="button" disabled={isScanning} onClick={() => void onRemoveMovies([...selectedIdSet], "trash")}>{tr("library.deleteSelected", { count: selectedIdSet.size })}</button>
                <button className="ghost-button danger" type="button" disabled={isScanning} onClick={() => void onRemoveMovies([...selectedIdSet], "delete-permanently")} title={tr("library.permanentWarning")}>{tr("library.deletePermanently")}</button>
              </>
            )}
            {onMoveIdsToFolder && (
              <button
                className="ghost-button"
                disabled={isScanning}
                onClick={() => void onMoveIdsToFolder([...selectedIdSet])}
                title={tr("library.moveFolderHelp")}
                type="button"
              >
                {tr("library.moveFolder")}
              </button>
            )}
            <button className="ghost-button" disabled={isScanning} onClick={() => void handleBatchMove("normal")} type="button">
              {tr("library.moveNormal")}
            </button>
            <button
              className="ghost-button"
              disabled={isScanning || !gentleUnlocked}
              onClick={() => void handleBatchMove("gentle")}
              title={gentleUnlocked ? tr("library.moveGentleTitle") : tr("library.unlockGentle")}
              type="button"
            >
              {tr("library.moveGentle")}
            </button>
          </div>
        )}

        {rejectRenameOpen && (
          <BatchRejectRenameDialog
            busy={batchBusy}
            count={selectedIdSet.size}
            onClose={() => setRejectRenameOpen(false)}
            onReject={() => {
              setRejectRenameOpen(false);
              void runBatch(() => onBatchReject
                ? onBatchReject(selectedIds)
                : onRemoveMovies?.(selectedIds, "library"));
            }}
            onRename={() => {
              setRejectRenameOpen(false);
              void runBatch(() => onBatchRename?.(selectedIds));
            }}
          />
        )}

        {onMoveIds && onMoveIdsToFolder && onRemoveMovies && (
          <LibraryDropPanel
            selectedIds={selectedIds}
            gentleUnlocked={gentleUnlocked}
            isScanning={isScanning}
            onMoveIds={onMoveIds}
            onMoveIdsToFolder={onMoveIdsToFolder}
            onRemoveIds={(ids) => onRemoveMovies(ids, "library")}
          />
        )}
      </div>
    </section>
  );
}
