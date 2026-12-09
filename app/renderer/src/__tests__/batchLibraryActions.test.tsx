import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { LibraryPage } from "../components/LibraryPage";

function baseProps() {
  return {
    movies: [],
    sortedMovies: [],
    movieTotalCount: 0,
    gridColumns: 6,
    selectedMovieId: null,
    selectedIdSet: new Set(["a", "b"]),
    isScanning: false,
    gridRef: { current: null },
    handleGridMouseDown: () => {},
    handleTileClick: () => {},
    toggleSelected: () => {},
    setContextMenu: () => {},
    onOpenDetails: () => {},
    gentleUnlocked: false,
    handleBatchMove: async () => {},
    PAGE_SIZE: 200,
    onPlayMovie: () => {},
    movieLabelFields: [],
    density: "icons" as const,
    groupCopies: false,
    onBatchRelink: vi.fn(async () => {}),
    onBatchReject: vi.fn(async () => {}),
    onBatchRename: vi.fn(async () => {}),
  };
}

describe("LibraryPage batch actions", () => {
  it("calls batch relink with the current selection", async () => {
    const props = baseProps();
    render(<LibraryPage {...props} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Batch relink…" }));
    });
    expect(props.onBatchRelink).toHaveBeenCalledWith(["a", "b"]);
  });

  it("offers reject or rename and dispatches the chosen action", async () => {
    const props = baseProps();
    render(<LibraryPage {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Reject / rename…" }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Rename from JAV metadata" }));
    });
    expect(props.onBatchRename).toHaveBeenCalledWith(["a", "b"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
