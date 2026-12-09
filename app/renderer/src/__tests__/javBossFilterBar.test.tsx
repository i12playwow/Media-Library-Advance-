import React, { type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JavBossFilterBar } from "../components/JavBossFilterBar";

type Props = ComponentProps<typeof JavBossFilterBar>;

function baseProps(overrides: Partial<Props> = {}): Props {
  return {
    actressOptions: ["Aoi", "Hana"],
    actressFilters: undefined,
    changeGridColumns: vi.fn(),
    density: "icons",
    gridColumns: 6,
    groupCopies: true,
    keywordOptions: ["OL", "Creampie"],
    libraryMode: undefined,
    matchCount: 120,
    onSearchChange: vi.fn(),
    searchInput: "",
    setDensity: vi.fn(),
    setGroupCopies: vi.fn(),
    setSortMode: vi.fn(),
    shownCount: 40,
    sortMode: "recent-add",
    sortOptions: [{ value: "recent-add", label: "Recent Add" }, { value: "random", labelKey: "sort.random" }],
    view: "library",
    ...overrides,
  };
}

afterEach(cleanup);

describe("JavBoss-style filter bar", () => {
  it("shows search as a removable chip", () => {
    const onSearchChange = vi.fn();
    render(<JavBossFilterBar {...baseProps({ onSearchChange, searchInput: "KTB-050" })} />);

    expect(screen.getByText("Search: KTB-050")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove filter Search: KTB-050" }));
    expect(onSearchChange).toHaveBeenCalledWith("");
  });

  it("filters by a tag from the inline tag menu", () => {
    const onSearchChange = vi.fn();
    render(<JavBossFilterBar {...baseProps({ onSearchChange })} />);

    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    fireEvent.click(screen.getByRole("button", { name: "OL" }));

    expect(onSearchChange).toHaveBeenCalledWith("OL");
  });

  it("keeps the legacy display controls reachable", () => {
    render(<JavBossFilterBar {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: /Display/ }));
    expect(document.querySelector(".browse-dock-check input[type=checkbox]")).not.toBeNull();
    expect(screen.getByText("Group duplicate copies")).toBeTruthy();
  });

  it("clears search and actress filters together", () => {
    const onSearchChange = vi.fn();
    const setQuery = vi.fn();
    const setRegion = vi.fn();
    const setModeFilter = vi.fn();
    const setOrder = vi.fn();
    render(<JavBossFilterBar {...baseProps({
      actressFilters: {
        gentleUnlocked: true,
        modeFilter: "gentle",
        order: "name",
        profileCount: 12,
        query: "Hana",
        region: "JP",
        regions: ["JP", "US"],
        setModeFilter,
        setOrder,
        setQuery,
        setRegion,
      },
      onSearchChange,
      searchInput: "KTB",
      view: "actresses",
    })} />);

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));

    expect(onSearchChange).toHaveBeenCalledWith("");
    expect(setQuery).toHaveBeenCalledWith("");
    expect(setRegion).toHaveBeenCalledWith("all");
    expect(setModeFilter).toHaveBeenCalledWith("all");
    expect(setOrder).toHaveBeenCalledWith("count");
  });
});
