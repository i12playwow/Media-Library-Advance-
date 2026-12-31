// Drives the "Video format" buttons in the real Library dock through the
// rendered app: the choice must reach listMovies and countMoviesByMode, filter
// the shown tiles, and persist under localStorage key mla-format-filter.
import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { makeDesktopApi, openLibrary, selectTile, tileIds } from "./helpers/appHarness";

// happy-dom on Node 26 exposes no localStorage unless --localstorage-file is
// passed; the app reads and writes it for the format filter.
const storage = new Map<string, string>();
Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, String(value)); },
    removeItem: (key: string) => { storage.delete(key); },
  },
});

const FORMAT_KEY = "mla-format-filter";

function formatGroup(): HTMLElement {
  return screen.getByRole("group", { name: "Video format" });
}

function formatButton(name: "All formats" | "MP4" | "Non-MP4"): HTMLButtonElement {
  return within(formatGroup()).getByRole("button", { name }) as HTMLButtonElement;
}

function lastFormatArg(mock: { mock: { calls: unknown[][] } }): unknown {
  return mock.mock.calls.at(-1)?.[5];
}

function lastCountFormatArg(mock: { mock: { calls: unknown[][] } }): unknown {
  return mock.mock.calls.at(-1)?.[1];
}

beforeEach(() => {
  storage.clear();
});

afterEach(() => {
  delete (window as unknown as { desktopApi?: unknown }).desktopApi;
});

describe("video format filter in the Library dock", () => {
  it("filters the grid through the database query and saves each choice", async () => {
    const { api, listMovies, countMoviesByMode } = makeDesktopApi();
    const container = await openLibrary(api);
    expect(tileIds(container).sort()).toEqual(["avi-1", "mkv-1", "mp4-1"]);

    fireEvent.click(formatButton("MP4"));
    await waitFor(() => expect(lastFormatArg(listMovies)).toBe("mp4"));
    await waitFor(() => expect(lastCountFormatArg(countMoviesByMode)).toBe("mp4"));
    expect(formatButton("MP4").getAttribute("aria-pressed")).toBe("true");
    expect(storage.get(FORMAT_KEY)).toBe("mp4");
    expect(screen.getByText("Video format: MP4")).toBeTruthy();
    await waitFor(() => expect(tileIds(container)).toEqual(["mp4-1"]));

    fireEvent.click(formatButton("Non-MP4"));
    await waitFor(() => expect(lastFormatArg(listMovies)).toBe("other"));
    await waitFor(() => expect(lastCountFormatArg(countMoviesByMode)).toBe("other"));
    expect(storage.get(FORMAT_KEY)).toBe("other");
    expect(screen.getByText("Video format: Non-MP4")).toBeTruthy();
    await waitFor(() => expect(tileIds(container).sort()).toEqual(["avi-1", "mkv-1"]));

    fireEvent.click(formatButton("All formats"));
    await waitFor(() => expect(lastFormatArg(listMovies)).toBe("all"));
    await waitFor(() => expect(lastCountFormatArg(countMoviesByMode)).toBe("all"));
    expect(storage.get(FORMAT_KEY)).toBe("all");
    expect(screen.queryByRole("button", { name: /Remove filter Video format/ })).toBeNull();
    await waitFor(() => expect(tileIds(container).sort()).toEqual(["avi-1", "mkv-1", "mp4-1"]));
  });

  it("clears the selection when a format switch hides the selected tile", async () => {
    const { api } = makeDesktopApi();
    const container = await openLibrary(api);

    selectTile(container, "mp4-1");
    await waitFor(() => expect(screen.getByText("1 selected")).toBeTruthy());

    fireEvent.click(formatButton("Non-MP4"));

    await waitFor(() => expect(screen.queryByRole("group", { name: "Selection actions" })).toBeNull());
    await waitFor(() => expect(tileIds(container).sort()).toEqual(["avi-1", "mkv-1"]));
  });

  it("restores the saved MP4 choice on start", async () => {
    storage.set(FORMAT_KEY, "mp4");
    const { api, listMovies, countMoviesByMode } = makeDesktopApi();
    const container = await openLibrary(api);

    await waitFor(() => expect(lastFormatArg(listMovies)).toBe("mp4"));
    await waitFor(() => expect(lastCountFormatArg(countMoviesByMode)).toBe("mp4"));
    expect(formatButton("MP4").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Video format: MP4")).toBeTruthy();
    await waitFor(() => expect(tileIds(container)).toEqual(["mp4-1"]));
  });

  it("falls back to All formats when the saved value is unknown", async () => {
    storage.set(FORMAT_KEY, "garbage");
    const { api, listMovies } = makeDesktopApi();
    const container = await openLibrary(api);

    await waitFor(() => expect(lastFormatArg(listMovies)).toBe("all"));
    expect(formatButton("All formats").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /Remove filter Video format/ })).toBeNull();
    await waitFor(() => expect(tileIds(container).sort()).toEqual(["avi-1", "mkv-1", "mp4-1"]));
  });
});
