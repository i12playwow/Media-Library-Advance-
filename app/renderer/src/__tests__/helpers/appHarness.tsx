// Shared harness for App-level tests: a fake desktopApi that serves three
// seeded movies (one MP4, one MKV, one AVI), and helpers to open the Library
// page and select tiles. The fake honours the format argument, so tests see
// the same filtered rows the real database query returns.
import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { vi } from "vitest";
import type { MediaProcessingQueueState, MovieRecord } from "../../../../shared/contracts";
import type { VideoFormatFilter } from "../../../../shared/librarySort";
import { App } from "../../App";

export function tileMovie(id: string, fileName: string, updatedAt: string): MovieRecord {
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

export const seededMovies: MovieRecord[] = [
  tileMovie("mp4-1", "Alpha.mp4", "2026-12-31T00:00:03.000Z"),
  tileMovie("mkv-1", "Beta.mkv", "2026-12-31T00:00:02.000Z"),
  tileMovie("avi-1", "Gamma.avi", "2026-12-31T00:00:01.000Z"),
];

export function moviesForFormat(format?: VideoFormatFilter): MovieRecord[] {
  if (format === "mp4") return seededMovies.filter((movie) => /\.mp4$/i.test(movie.sourcePath));
  if (format === "other") return seededMovies.filter((movie) => !/\.mp4$/i.test(movie.sourcePath));
  return seededMovies;
}

export const EMPTY_QUEUE: MediaProcessingQueueState = { jobs: [], running: false, paused: true };

export function queuedJob(movieId: string, index = 1) {
  return {
    id: `job-${movieId}`,
    movieId,
    movieTitle: seededMovies.find((movie) => movie.id === movieId)?.title ?? movieId,
    kind: "convert-mp4" as const,
    status: "queued" as const,
    progress: 0,
    message: "Queued",
    error: null,
    createdAt: `2026-12-31T00:00:0${index}.000Z`,
    updatedAt: `2026-12-31T00:00:0${index}.000Z`,
  };
}

export function makeDesktopApi() {
  const processingEnqueueMovie = vi.fn(async (movieId: string) => ({
    jobs: [queuedJob(movieId)],
    running: false,
    paused: true,
  }));
  const listMovies = vi.fn(async (
    _query?: string,
    _limit?: number,
    _offset?: number,
    _sortMode?: string,
    _shuffleSeed?: number,
    format?: VideoFormatFilter
  ) => moviesForFormat(format));
  const countMoviesByMode = vi.fn(async (_query?: string, format?: VideoFormatFilter) => {
    const rows = moviesForFormat(format);
    return { total: rows.length, normal: rows.length, gentle: 0 };
  });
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
    listMovies,
    countMovies: async (_query?: string, format?: VideoFormatFilter) => moviesForFormat(format).length,
    countMoviesByMode,
    listAllMovies: async () => seededMovies,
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
  return { api, processingEnqueueMovie, listMovies, countMoviesByMode };
}

export function installDesktopApi(api: object): void {
  const asyncNoop = async () => undefined;
  window.desktopApi = new Proxy(api, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      if (String(prop).startsWith("on")) return () => () => {};
      return asyncNoop;
    },
  }) as never;
}

/** Boot the app with the seeded movies and open the Library page. */
export async function openLibrary(api: object): Promise<HTMLElement> {
  installDesktopApi(api);
  const { container } = render(<App />);
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Library" }).length).toBeGreaterThan(0));
  const libraryNav = screen.getAllByRole("button", { name: "Library" })[0] as HTMLButtonElement;
  await waitFor(() => expect(libraryNav.disabled).toBe(false));
  fireEvent.click(libraryNav);
  await waitFor(() =>
    expect(container.querySelectorAll('[data-page-slot="library"] [data-movie-id]').length).toBeGreaterThan(0)
  );
  return container;
}

export function selectTile(container: HTMLElement, movieId: string): void {
  const tile = container.querySelector(`[data-movie-id="${movieId}"]`);
  expect(tile, `tile for ${movieId}`).toBeTruthy();
  fireEvent.click(within(tile as HTMLElement).getByRole("checkbox"));
}

export function tileIds(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-page-slot="library"] [data-movie-id]'))
    .map((tile) => tile.dataset.movieId ?? "");
}
