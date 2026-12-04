import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LibraryDropPanel } from "../components/LibraryDropPanel";

// Covers the interactive contract of the library drag panel: it only shows
// with a selection or an active tile drag, clicks act on the selection, the
// Gentle zone is inert while locked, and a tile drop prefers the dragged ids
// over the current selection.

const baseProps = {
  gentleUnlocked: true,
  isScanning: false,
  onMoveIds: vi.fn().mockResolvedValue(undefined),
  onMoveIdsToFolder: vi.fn().mockResolvedValue(undefined),
  onRemoveIds: vi.fn().mockResolvedValue(undefined),
};

describe("<LibraryDropPanel />", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  it("renders nothing when there is no selection and no drag is active", () => {
    const { container } = render(<LibraryDropPanel {...baseProps} selectedIds={[]} />);
    expect(container.querySelector(".drop-panel")).toBeNull();
  });

  it("shows the zones for a selection and click actions act on the selection", () => {
    render(<LibraryDropPanel {...baseProps} selectedIds={["a", "b"]} />);
    expect(screen.getByText("Move to Normal")).toBeTruthy();
    expect(screen.getByText("Move to Gentle")).toBeTruthy();
    expect(screen.getByText("Remove from library")).toBeTruthy();
    expect(screen.getByText("Move to folder…")).toBeTruthy();

    fireEvent.click(screen.getByText("Move to Normal").closest(".drop-zone")!);
    expect(baseProps.onMoveIds).toHaveBeenCalledWith(["a", "b"], "normal");
    fireEvent.click(screen.getByText("Move to folder…").closest(".drop-zone")!);
    expect(baseProps.onMoveIdsToFolder).toHaveBeenCalledWith(["a", "b"]);
    fireEvent.click(screen.getByText("Remove from library").closest(".drop-zone")!);
    expect(baseProps.onRemoveIds).toHaveBeenCalledWith(["a", "b"]);
  });

  it("does not move titles to Gentle while the mode is locked", () => {
    render(<LibraryDropPanel {...baseProps} selectedIds={["a"]} gentleUnlocked={false} />);
    fireEvent.click(screen.getByText("Move to Gentle").closest(".drop-zone")!);
    expect(baseProps.onMoveIds).not.toHaveBeenCalled();
    expect(screen.getByText(/Locked — unlock Gentle first/)).toBeTruthy();
  });

  it("prefers the dragged tile ids over the current selection on drop", () => {
    render(<LibraryDropPanel {...baseProps} selectedIds={["sel-1"]} />);
    const dataTransfer = {
      dropEffect: "move",
      getData: (type: string) => (type === "application/x-mla-movie-ids" ? JSON.stringify(["drag-1", "drag-2"]) : ""),
    };
    fireEvent.drop(screen.getByText("Move to Normal").closest(".drop-zone")!, { dataTransfer });
    expect(baseProps.onMoveIds).toHaveBeenCalledWith(["drag-1", "drag-2"], "normal");
    expect(baseProps.onMoveIds).not.toHaveBeenCalledWith(["sel-1"], "normal");
  });
});
