// Drives the real batch "Convert selected to MP4" handler in App.tsx through
// the rendered app: select tiles, click the button, and check what the handler
// queues, says in the status note, and does with the selection.
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { makeDesktopApi, openLibrary, queuedJob, selectTile } from "./helpers/appHarness";

const STATUS_NOTE = ".status-note";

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

  it("reports how many were queued when a later queue request fails", async () => {
    const { api, processingEnqueueMovie } = makeDesktopApi();
    processingEnqueueMovie.mockImplementation(async (movieId: string) => {
      if (movieId === "avi-1") throw new Error("MP4 conversion is not available.");
      return { jobs: [queuedJob(movieId)], running: false, paused: true };
    });
    const container = await openLibrary(api);

    selectTile(container, "mkv-1");
    selectTile(container, "avi-1");
    await waitFor(() => expect(screen.getByText("2 selected")).toBeTruthy());

    fireEvent.click(convertButton());

    await waitFor(() =>
      expect(statusNoteText()).toBe(
        "Queued 1 of 2 movie(s) before the error. MP4 conversion is not available."
      )
    );
    expect(processingEnqueueMovie.mock.calls).toEqual([["mkv-1"], ["avi-1"]]);
    expect(selectionBar()).not.toBeNull();
    expect(screen.getByText("2 selected")).toBeTruthy();
  });

  it("shows only the error and keeps the selection when the first queue request fails", async () => {
    const { api, processingEnqueueMovie } = makeDesktopApi();
    processingEnqueueMovie.mockRejectedValue(new Error("Queue is offline."));
    const container = await openLibrary(api);

    selectTile(container, "mkv-1");
    await waitFor(() => expect(screen.getByText("1 selected")).toBeTruthy());

    fireEvent.click(convertButton());

    await waitFor(() => expect(statusNoteText()).toBe("Queue is offline."));
    expect(processingEnqueueMovie.mock.calls).toEqual([["mkv-1"]]);
    expect(selectionBar()).not.toBeNull();
    expect(screen.getByText("1 selected")).toBeTruthy();
  });
});
