// Drives the real batch "Convert selected to MP4" handler in App.tsx through
// the rendered app: select tiles, click the button, and check what the handler
// queues, says in the status note, and does with the selection.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { MediaProcessingQueueState, MovieRecord } from "../../../shared/contracts";
import { App } from "../App";

function tileMovie(id: string, fileName: string, updatedAt: string): MovieRecord {
  return {
    id,
    title: fileName.replace(/\.[^.]+$/, ""),
    displayName: null,
    titleEn: null,
    titleZh: null,
    year: null,
    videoId: null,
    sourcePath: `C:/media/${fileName}`,
    folderPath: "C:/media",
    libraryMode: "normal",
    resolution: "Unknown",
    posterUrl: null,
    posterSource: "none",
    actresses: [],
    keywords: [],
    subtitles: [],
    updatedAt,
  };
}

const movies: MovieRecord[] = [
  tileMovie("mp4-1", "Alpha.mp4", "2026-12-31T00:00:03.000Z"),
  tileMovie("mkv-1", "Beta.mkv", "2026-12-31T00:00:02.000Z"),
  tileMovie("avi-1", "Gamma.avi", "2026-12-31T00:00:01.000Z"),
];

const EMPTY_QUEUE: MediaProcessingQueueState = { jobs: [], running: false, paused: true };
const STATUS_NOTE = ".status-note";

function queuedJob(movieId: string, index: number) {
  return {
    id: `job-${movieId}`,
    movieId,
    movieTitle: movies.find((movie) => movie.id === movieId)?.title ?? movieId,
    kind: "convert-mp4" as const,
    status: "queued" as const,
    progress: 0,
    message: "Queued",
    error: null,
    createdAt: `2026-12-31T00:00:0${index}.000Z`,
    updatedAt: `2026-12-31T00:00:0${index}.000Z`,
  };
}

function makeDesktopApi() {
  const processingEnqueueMovie = vi.fn(async (movieId: string) => ({
    jobs: [queuedJob(movieId, 1)],
    running: false,
    paused: true,
  }));
  const api = {
    getAppState: async () => ({
      themeMode: "dark",
      gentleUnlocked: false,
      roots: { normal: [], gentle: [] },
      version: "2.5.7",
      organizationSettings: {},
      metadataSettings: {},
      movieLabelFields: [],
      titleLanguage: "en",
      uiLanguage: "en",
    }),
    getLibraryViewMode: () => "all",
    setLibraryViewMode: () => {},
    listMovies: async () => movies,
    countMovies: async () => movies.length,
    countMoviesByMode: async () => ({ total: 3, normal: 3, gentle: 0 }),
    listAllMovies: async () => movies,
    getActressPhotos: async () => ({}),
    getActressAliases: async () => ({}),
    ensureMoviePosters: async () => ({ requested: 0, updated: 0, skipped: 0, errors: [] }),
    playerGetSettings: async () => ({
      defaultVolume: 1,
      subtitleFontSize: 24,
      subtitleColor: "#ffffff",
      autoPlayNext: false,
      rememberPosition: false,
      seekDuration: 10,
      videoFilterPreset: "none",
      videoFilterStrength: 0,
    }),
    librarySummary: async () => ({ cataloged: 3, available: 3, missing: 0, normal: 3, gentle: null, scope: "normal" }),
    processingGetState: async () => EMPTY_QUEUE,
    processingEnqueueMovie,
    onProcessingChanged: () => () => {},
    getGentleShortcut: async () => "Ctrl+Alt+D",
    onGentleUnlockResult: () => () => {},
    onScanProgress: () => () => {},
  };
  return { api, processingEnqueueMovie };
}

function installDesktopApi(api: object): void {
  const asyncNoop = async () => undefined;
  window.desktopApi = new Proxy(api, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      if (String(prop).startsWith("on")) return () => () => {};
      return asyncNoop;
    },
  }) as never;
}

/** Boot the app with the seeded movies, open the Library page, return the root element. */
async function openLibrary(api: object): Promise<HTMLElement> {
  installDesktopApi(api);
  const { container } = render(<App />);
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Library" }).length).toBeGreaterThan(0));
  const libraryNav = screen.getAllByRole("button", { name: "Library" })[0] as HTMLButtonElement;
  await waitFor(() => expect(libraryNav.disabled).toBe(false));
  fireEvent.click(libraryNav);
  await waitFor(() =>
    expect(container.querySelectorAll('[data-page-slot="library"] [data-movie-id]')).toHaveLength(3)
  );
  return container;
}

function selectTile(container: HTMLElement, movieId: string): void {
  const tile = container.querySelector(`[data-movie-id="${movieId}"]`);
  expect(tile, `tile for ${movieId}`).toBeTruthy();
  fireEvent.click(within(tile as HTMLElement).getByRole("checkbox"));
}

function convertButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Convert selected to MP4" }) as HTMLButtonElement;
}

function selectionBar(): HTMLElement | null {
  return screen.queryByRole("group", { name: "Selection actions" });
}

function statusNoteText(): string {
  return document.querySelector(STATUS_NOTE)?.textContent ?? "";
}

afterEach(() => {
  delete (window as unknown as { desktopApi?: unknown }).desktopApi;
});

describe("batch convert selected movies to MP4", () => {
  it("queues only the non-MP4 selected movies, then clears the selection", async () => {
    const { api, processingEnqueueMovie } = makeDesktopApi();
    const container = await openLibrary(api);

    selectTile(container, "mkv-1");
    selectTile(container, "avi-1");
    selectTile(container, "mp4-1");
    await waitFor(() => expect(screen.getByText("3 selected")).toBeTruthy());

    fireEvent.click(convertButton());

    await waitFor(() =>
      expect(statusNoteText()).toBe(
        "Queued 2 movie(s) for MP4 conversion. Press Resume in Subtitles to start."
      )
    );
    expect(processingEnqueueMovie.mock.calls).toEqual([["mkv-1"], ["avi-1"]]);
    expect(processingEnqueueMovie).not.toHaveBeenCalledWith("mp4-1");
    await waitFor(() => expect(selectionBar()).toBeNull());
  });

  it("says nothing was queued when every selected movie is already MP4", async () => {
    const { api, processingEnqueueMovie } = makeDesktopApi();
    const container = await openLibrary(api);

    selectTile(container, "mp4-1");
    await waitFor(() => expect(screen.getByText("1 selected")).toBeTruthy());

    fireEvent.click(convertButton());

    await waitFor(() => expect(statusNoteText()).toBe("Selected movies are already MP4 files."));
    expect(processingEnqueueMovie).not.toHaveBeenCalled();
    // Nothing was queued, so the selection stays as the user left it.
    expect(selectionBar()).not.toBeNull();
    expect(screen.getByText("1 selected")).toBeTruthy();
  });

  it("shows the error and keeps the selection when a queue request fails", async () => {
    const { api, processingEnqueueMovie } = makeDesktopApi();
    processingEnqueueMovie.mockImplementation(async (movieId: string) => {
      if (movieId === "avi-1") throw new Error("MP4 conversion is not available.");
      return { jobs: [queuedJob(movieId, 1)], running: false, paused: true };
    });
    const container = await openLibrary(api);

    selectTile(container, "mkv-1");
    selectTile(container, "avi-1");
    await waitFor(() => expect(screen.getByText("2 selected")).toBeTruthy());

    fireEvent.click(convertButton());

    await waitFor(() => expect(statusNoteText()).toBe("MP4 conversion is not available."));
    expect(processingEnqueueMovie.mock.calls).toEqual([["mkv-1"], ["avi-1"]]);
    expect(selectionBar()).not.toBeNull();
    expect(screen.getByText("2 selected")).toBeTruthy();
  });
});
