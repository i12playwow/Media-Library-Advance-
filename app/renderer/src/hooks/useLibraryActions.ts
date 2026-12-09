import { useRef, type Dispatch, type SetStateAction } from "react";
import type { AppShellState, LibraryMode, MovieRecord } from "../../../shared/contracts";

interface UseLibraryActionsProps {
  desktopApi: typeof window.desktopApi;
  movies: MovieRecord[];
  selectedIds: string[];
  setSelectedIds: Dispatch<SetStateAction<string[]>>;
  deferredSearch: string;
  refreshMovies: (query?: string) => Promise<void>;
  initFromAppState: (state: AppShellState) => void;
  setAppState: Dispatch<SetStateAction<AppShellState | null>>;
  setStatusMessage: (msg: string) => void;
}

export function useLibraryActions({
  desktopApi,
  movies,
  selectedIds,
  setSelectedIds,
  deferredSearch,
  refreshMovies,
  initFromAppState,
  setAppState,
  setStatusMessage,
}: UseLibraryActionsProps) {
  const selectionRequest = useRef(0);
  async function selectAllMode(mode: LibraryMode): Promise<void> {
    if (!desktopApi) return;
    const request = ++selectionRequest.current;
    try {
      const ids = await desktopApi.selectMovieModeIds(mode);
      if (request !== selectionRequest.current) return;
      setSelectedIds(ids);
      setStatusMessage(`${ids.length} ${mode === "gentle" ? "Gentle" : "Normal"} videos selected across the library.`);
    } catch (error) {
      if (request !== selectionRequest.current) return;
      setStatusMessage(error instanceof Error ? error.message : "Could not select this library mode.");
    }
  }
  async function moveSelection(ids: string[], mode: LibraryMode, bulk: boolean): Promise<void> {
    if (!desktopApi || ids.length === 0) return;
    try {
      const result = bulk ? await desktopApi.moveMovies(ids, mode) : await desktopApi.moveMovie(ids[0], mode);
      if (result.cancelled) return;
      if (bulk) {
        const moved = new Set(result.moved);
        setSelectedIds(current => current.filter(id => !moved.has(id)));
      }
      await refreshMovies(deferredSearch);
      setStatusMessage(`${result.moved.length} moved to ${mode === "gentle" ? "Gentle" : "Normal"} · ${result.skipped} already there · ${result.failed.length} failed.`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not move the selected movies.");
    }
  }

  function handleMoveOne(movieId: string, mode: LibraryMode): Promise<void> {
    return moveSelection([movieId], mode, false);
  }

  function handleBatchMove(mode: LibraryMode): Promise<void> {
    return moveSelection(selectedIds, mode, true);
  }

  /** Move an explicit id list between library modes (used by the drag panel). */
  function moveIds(ids: string[], mode: LibraryMode): Promise<void> {
    return moveSelection(ids, mode, ids.length > 1);
  }

  /** Move an explicit id list into a user-picked folder (used by the drag panel). */
  async function moveIdsToFolder(ids: string[]): Promise<void> {
    if (!desktopApi || ids.length === 0 || !desktopApi.moveMoviesToFolder) return;
    try {
      const result = await desktopApi.moveMoviesToFolder(ids);
      if (result.cancelled) return;
      const moved = new Set(result.moved);
      setSelectedIds(current => current.filter(id => !moved.has(id)));
      await refreshMovies(deferredSearch);
      setStatusMessage(
        `${result.moved.length} moved to folder${result.skipped ? ` · ${result.skipped} already there` : ""}${result.failed.length ? ` · ${result.failed.length} failed` : ""}.`
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Could not move the selected movies.");
    }
  }

  // Covers the whole library, not just the page currently loaded into the grid.
  // The grid is paged, so reading `movies` alone silently misses every title
  // past the first page.
  async function selectMissingPosterTitles(): Promise<void> {
    if (!desktopApi) return;
    const request = ++selectionRequest.current;
    try {
      const all = await desktopApi.listAllMovies();
      if (request !== selectionRequest.current) return;
      // A missing source file is still a catalog row with no poster. Filtering
      // those rows out made "Select missing posters" report "Every title already
      // has a poster" for libraries whose un-postered entries are all archived
      // (source_missing = 1). Select every posterless row; regeneration will
      // still skip unavailable files, but the user can now see and act on them.
      const posterless = all.filter((movie) => !movie.posterUrl);
      const missingIds = posterless.map((movie) => movie.id);
      const unavailableCount = posterless.filter((movie) => movie.sourceMissing).length;
      setSelectedIds(missingIds);
      setStatusMessage(
        missingIds.length > 0
          ? `${missingIds.length} title${missingIds.length === 1 ? "" : "s"} without posters selected across the library.` +
            (unavailableCount > 0
              ? ` ${unavailableCount} of them ${unavailableCount === 1 ? "has" : "have"} a missing source file.`
              : "")
          : "Every title already has a poster."
      );
    } catch (error) {
      if (request !== selectionRequest.current) return;
      setStatusMessage(error instanceof Error ? error.message : "Could not look up titles without posters.");
    }
  }

  async function handlePickLibraryFolder(): Promise<string | undefined> {
    if (!desktopApi) return undefined;
    const result = await desktopApi.pickLibraryFolder();
    return result ?? undefined;
  }

  return {
    selectAllMode,
    handleMoveOne,
    handleBatchMove,
    moveIds,
    moveIdsToFolder,
    selectMissingPosterTitles,
    handlePickLibraryFolder,
  };
}
