import { useState } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MovieRecord } from "../../../shared/contracts";
import { useLibraryActions } from "../hooks/useLibraryActions";
import { useMediaActions } from "../hooks/useMediaActions";

type LibraryProps = Parameters<typeof useLibraryActions>[0];
type MediaProps = Parameters<typeof useMediaActions>[0];

function movie(id: string, posterUrl: string | null = null): MovieRecord {
  return {
    id, title: id, displayName: null, year: 2026, videoId: null,
    sourcePath: `C:/fixture/${id}.mp4`, folderPath: "C:/fixture",
    libraryMode: "normal", resolution: "1080p", posterUrl,
    posterSource: posterUrl ? "local" : "none", actresses: [], keywords: [],
    subtitles: [], updatedAt: "2026-11-30T00:00:00.000Z",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function selectionProps(overrides: Partial<LibraryProps> = {}): LibraryProps {
  return {
    desktopApi: { listAllMovies: vi.fn().mockResolvedValue([]) } as unknown as LibraryProps["desktopApi"],
    movies: [], selectedIds: [], setSelectedIds: vi.fn(), deferredSearch: "",
    refreshMovies: vi.fn().mockResolvedValue(undefined), initFromAppState: vi.fn(),
    setAppState: vi.fn(), setStatusMessage: vi.fn(), ...overrides,
  };
}

function regenerationProps(overrides: Partial<MediaProps> = {}): MediaProps {
  return {
    desktopApi: {
      refreshMoviePosters: vi.fn().mockResolvedValue({ requested: 1, updated: 1, skipped: 0, errors: [] }),
    } as unknown as MediaProps["desktopApi"],
    selectedIds: ["selected"], deferredSearch: "",
    playerSettings: {
      defaultVolume: 75, subtitleFontSize: 24, subtitleColor: "#ffffff",
      autoPlayNext: false, rememberPosition: true, seekDuration: 10,
      videoFilterPreset: "none", videoFilterStrength: 0,
    },
    refreshMovies: vi.fn().mockResolvedValue(undefined),
    refreshPostersOnly: vi.fn().mockResolvedValue(undefined), setMovies: vi.fn(),
    setActressPhotos: vi.fn(), setAllMoviesPool: vi.fn(), setStatusMessage: vi.fn(),
    setSubtitleScanRunning: vi.fn(), setSubtitleScanResult: vi.fn(),
    setAppState: vi.fn(), setIsRefreshingActressPhotos: vi.fn(), ...overrides,
  };
}

afterEach(cleanup);

describe("select missing posters", () => {
  it("selects unloaded titles beyond the first 200 and excludes existing posters", async () => {
    const all = Array.from({ length: 205 }, (_, index) => movie(`movie-${index}`, index % 2 ? "poster.jpg" : null));
    const props = selectionProps({ movies: all.slice(0, 200), deferredSearch: "filtered grid" });
    vi.mocked(props.desktopApi.listAllMovies).mockResolvedValue(all);
    const { result } = renderHook(() => useLibraryActions(props));

    await act(() => result.current.selectMissingPosterTitles());

    const expected = all.filter(record => !record.posterUrl).map(record => record.id);
    expect(props.setSelectedIds).toHaveBeenCalledWith(expected);
    expect(expected).toContain("movie-204");
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("103 titles without posters selected across the library.");
  });

  it("selects catalog rows whose source file is gone, and reports why they cannot be regenerated", async () => {
    const presentNoPoster = movie("present");
    const gone = { ...movie("gone"), sourceMissing: true };
    const props = selectionProps();
    vi.mocked(props.desktopApi.listAllMovies).mockResolvedValue([presentNoPoster, gone]);
    const { result } = renderHook(() => useLibraryActions(props));

    await act(() => result.current.selectMissingPosterTitles());

    expect(props.setSelectedIds).toHaveBeenCalledWith(["present", "gone"]);
    expect(props.setStatusMessage).toHaveBeenLastCalledWith(
      "2 titles without posters selected across the library. 1 of them has a missing source file."
    );
  });

  it("does not claim the library is complete when every posterless row has a missing source", async () => {
    const archived = Array.from({ length: 3 }, (_, index) => ({
      ...movie(`archived-${index}`),
      sourceMissing: true,
    }));
    const props = selectionProps();
    vi.mocked(props.desktopApi.listAllMovies).mockResolvedValue(archived);
    const { result } = renderHook(() => useLibraryActions(props));

    await act(() => result.current.selectMissingPosterTitles());

    expect(props.setSelectedIds).toHaveBeenCalledWith(["archived-0", "archived-1", "archived-2"]);
    expect(props.setStatusMessage).toHaveBeenLastCalledWith(
      "3 titles without posters selected across the library. 3 of them have a missing source file."
    );
  });

  it("clears the previous selection when every returned title has a poster", async () => {
    const props = selectionProps({ selectedIds: ["old"] });
    vi.mocked(props.desktopApi.listAllMovies).mockResolvedValue([movie("ready", "poster.jpg")]);
    const { result } = renderHook(() => useLibraryActions(props));
    await act(() => result.current.selectMissingPosterTitles());
    expect(props.setSelectedIds).toHaveBeenCalledWith([]);
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("Every title already has a poster.");
  });

  it("preserves the selection when the library lookup fails", async () => {
    const props = selectionProps({ selectedIds: ["old"] });
    vi.mocked(props.desktopApi.listAllMovies).mockRejectedValue(new Error("Library unavailable"));
    const { result } = renderHook(() => useLibraryActions(props));
    await act(() => result.current.selectMissingPosterTitles());
    expect(props.setSelectedIds).not.toHaveBeenCalled();
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("Library unavailable");
  });

  it.each(["success", "failure"])("ignores an older lookup %s after a newer mode selection", async outcome => {
    const pending = deferred<MovieRecord[]>();
    const props = selectionProps();
    vi.mocked(props.desktopApi.listAllMovies).mockReturnValue(pending.promise);
    props.desktopApi.selectMovieModeIds = vi.fn().mockResolvedValue(["new-mode-title"]);
    const { result } = renderHook(() => useLibraryActions(props));
    let oldRequest!: Promise<void>;
    act(() => { oldRequest = result.current.selectMissingPosterTitles(); });
    await act(() => result.current.selectAllMode("normal"));
    await act(async () => {
      if (outcome === "success") pending.resolve([movie("stale")]);
      else pending.reject(new Error("Stale lookup failure"));
      await oldRequest;
    });
    expect(props.setSelectedIds).toHaveBeenCalledTimes(1);
    expect(props.setSelectedIds).toHaveBeenLastCalledWith(["new-mode-title"]);
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("1 Normal videos selected across the library.");
  });
});

describe("regenerate selected posters", () => {
  it("passes the whole-library missing selection to regeneration, including unloaded IDs", async () => {
    const all = [movie("loaded"), movie("ready", "poster.jpg"), movie("unloaded")];
    const props = selectionProps({ movies: all.slice(0, 2) });
    vi.mocked(props.desktopApi.listAllMovies).mockResolvedValue(all);
    const media = regenerationProps({ desktopApi: {
      ...props.desktopApi,
      refreshMoviePosters: vi.fn().mockResolvedValue({ requested: 2, updated: 2, skipped: 0, errors: [] }),
    } as MediaProps["desktopApi"] });
    const { result } = renderHook(() => {
      const [selectedIds, setSelectedIds] = useState<string[]>([]);
      return {
        selection: useLibraryActions({ ...props, selectedIds, setSelectedIds }),
        media: useMediaActions({ ...media, selectedIds }),
      };
    });
    await act(() => result.current.selection.selectMissingPosterTitles());
    await act(() => result.current.media.handleRefreshSelectedPosters());
    expect(media.desktopApi.refreshMoviePosters).toHaveBeenCalledWith(["loaded", "unloaded"]);
    expect(media.refreshPostersOnly).toHaveBeenCalledTimes(1);
  });

  it("deduplicates IDs and clears only affected visible posters while the job runs", async () => {
    const pending = deferred<{ requested: number; updated: number; skipped: number; errors: string[] }>();
    const props = regenerationProps({ selectedIds: ["selected", "selected", "", "off-page"] });
    vi.mocked(props.desktopApi.refreshMoviePosters).mockReturnValue(pending.promise);
    const { result } = renderHook(() => {
      const [movies, setMovies] = useState([movie("selected", "old.jpg"), movie("other", "keep.jpg")]);
      return { movies, actions: useMediaActions({ ...props, setMovies }) };
    });
    let job!: Promise<void>;
    act(() => { job = result.current.actions.handleRefreshSelectedPosters(); });
    expect(props.desktopApi.refreshMoviePosters).toHaveBeenCalledWith(["selected", "off-page"]);
    expect(result.current.movies.map(record => record.posterUrl)).toEqual([null, "keep.jpg"]);
    await act(async () => {
      pending.resolve({ requested: 2, updated: 2, skipped: 0, errors: [] });
      await job;
    });
    expect(props.refreshPostersOnly).toHaveBeenCalledTimes(1);
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("Poster regeneration finished. 2 posters refreshed, 0 skipped.");
  });

  it("uses the context-menu target instead of unrelated selected titles", async () => {
    const props = regenerationProps({ selectedIds: ["unrelated"] });
    const { result } = renderHook(() => useMediaActions(props));
    await act(() => result.current.handleRefreshSelectedPosters(["context-target"]));
    expect(props.desktopApi.refreshMoviePosters).toHaveBeenCalledWith(["context-target"]);
  });

  it("requires a selection before invoking regeneration", async () => {
    const props = regenerationProps({ selectedIds: [] });
    const { result } = renderHook(() => useMediaActions(props));
    await act(() => result.current.handleRefreshSelectedPosters());
    expect(props.desktopApi.refreshMoviePosters).not.toHaveBeenCalled();
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("Select at least one movie before regenerating posters.");
  });

  it("reloads posters and reports a regeneration failure", async () => {
    const props = regenerationProps();
    vi.mocked(props.desktopApi.refreshMoviePosters).mockRejectedValue(new Error("Poster lookup failed"));
    const { result } = renderHook(() => useMediaActions(props));
    await act(() => result.current.handleRefreshSelectedPosters());
    expect(props.refreshPostersOnly).toHaveBeenCalledTimes(1);
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("Poster lookup failed");
  });

  it("reports the original error even when reloading posters also fails", async () => {
    const props = regenerationProps();
    vi.mocked(props.desktopApi.refreshMoviePosters).mockRejectedValue(new Error("Poster lookup failed"));
    vi.mocked(props.refreshPostersOnly).mockRejectedValue(new Error("Library reload failed"));
    const { result } = renderHook(() => useMediaActions(props));
    await act(() => result.current.handleRefreshSelectedPosters());
    expect(props.setStatusMessage).toHaveBeenLastCalledWith("Poster lookup failed");
  });
});
