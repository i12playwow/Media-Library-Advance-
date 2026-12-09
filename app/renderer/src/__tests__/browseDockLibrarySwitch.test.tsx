import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { BrowseDock } from "../components/BrowseDock";

const filter = {
  changeGridColumns: () => {},
  density: "icons" as const,
  gridColumns: 6,
  groupCopies: false,
  libraryMode: { gentleUnlocked: true },
  matchCount: 120,
  setDensity: () => {},
  setGroupCopies: () => {},
  setSortMode: (() => {}) as (value: never) => void,
  shownCount: 80,
  sortMode: "date",
  sortOptions: [{ value: "date", label: "Date" }],
  view: "library" as const,
};

describe("BrowseDock library switch", () => {
  afterEach(() => {
    delete (window as unknown as { desktopApi?: unknown }).desktopApi;
  });

  it("is available from the filter panel and stays in sync with the chosen mode", () => {
    let mode: "normal" | "gentle" = "normal";
    (window as unknown as { desktopApi: unknown }).desktopApi = {
      getLibraryViewMode: () => mode,
      setLibraryViewMode: (next: "normal" | "gentle") => { mode = next; },
    };
    const { container } = render(<BrowseDock view="library" filter={filter} />);
    const trigger = container.querySelector<HTMLButtonElement>(".browse-filter-trigger");
    expect(trigger).toBeTruthy();
    fireEvent.click(trigger!);

    const group = screen.getByRole("group", { name: "Switch library" });
    const gentle = screen.getByRole("button", { name: "Gentle library" });
    expect(gentle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(gentle);
    expect(gentle.getAttribute("aria-pressed")).toBe("true");
    expect(group.contains(gentle)).toBe(true);
  });
});
