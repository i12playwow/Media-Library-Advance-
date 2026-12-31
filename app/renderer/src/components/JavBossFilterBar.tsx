import React, { useEffect, useRef, useState } from "react";
import type { LibraryMode } from "../../../shared/contracts";
import type { BrowseDockFilterProps } from "./BrowseDock";
import type { VideoFormatFilter } from "../../../shared/librarySort";
import { LibraryModeSwitch } from "./LibraryModeSwitch";
import { useT } from "../hooks/useT";

type Menu = "tags" | "display" | null;

interface JavBossFilterBarProps extends BrowseDockFilterProps {
  searchInput: string;
  onSearchChange: (value: string) => void;
  keywordOptions: string[];
  actressOptions: string[];
}

interface Chip {
  key: string;
  label: string;
  onRemove: () => void;
}

/**
 * JavBoss-style inline filter bar. Replaces the old hidden filter dropdown:
 * active conditions stay visible as removable chips, common controls stay on
 * one row, and the legacy display/actress controls live in a small popover so
 * existing display preferences remain reachable.
 */
export function JavBossFilterBar({
  actressFilters,
  actressOptions,
  changeGridColumns,
  density,
  formatFilter,
  gridColumns,
  groupCopies,
  keywordOptions,
  libraryMode,
  matchCount,
  onSearchChange,
  searchInput,
  setDensity,
  setFormatFilter,
  setGroupCopies,
  setSortMode,
  shownCount,
  sortMode,
  sortOptions,
  view,
}: JavBossFilterBarProps) {
    const tr = useT();
  const [menu, setMenu] = useState<Menu>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menu]);

  const chips: Chip[] = [];
  const trimmedSearch = searchInput.trim();
  if (trimmedSearch) {
    chips.push({
      key: "search",
      label: `${tr("dock.search")}: ${trimmedSearch}`,
      onRemove: () => onSearchChange(""),
    });
  }
  if (!actressFilters && setFormatFilter && formatFilter && formatFilter !== "all") {
    chips.push({
      key: "format",
      label: `${tr("dock.format")}: ${tr(formatFilter === "mp4" ? "dock.formatMp4" : "dock.formatOther")}`,
      onRemove: () => setFormatFilter("all"),
    });
  }
  if (actressFilters) {
    const actressQuery = actressFilters.query.trim();
    if (actressQuery) {
      chips.push({
        key: "actress-query",
        label: `${tr("dock.findActress")}: ${actressQuery}`,
        onRemove: () => actressFilters.setQuery(""),
      });
    }
    if (actressFilters.region !== "all") {
      chips.push({
        key: "actress-region",
        label: `${tr("dock.region")}: ${actressFilters.region}`,
        onRemove: () => actressFilters.setRegion("all"),
      });
    }
    if (actressFilters.modeFilter !== "all") {
      chips.push({
        key: "actress-mode",
        label: `${tr("dock.libraryMode")}: ${tr(actressFilters.modeFilter === "gentle" ? "library.gentle" : "library.normal")}`,
        onRemove: () => actressFilters.setModeFilter("all"),
      });
    }
  }

  const clearAll = () => {
    onSearchChange("");
    if (actressFilters) {
      actressFilters.setQuery("");
      actressFilters.setRegion("all");
      actressFilters.setModeFilter("all");
      actressFilters.setOrder("count");
    } else if (setFormatFilter) {
      setFormatFilter("all");
    }
    setMenu(null);
  };

  const optionLabels = actressFilters ? actressOptions : keywordOptions;
  const onPickOption = (value: string) => {
    if (actressFilters) actressFilters.setQuery(value);
    else onSearchChange(value);
    setMenu(null);
  };

  const displayPanel = (
    <div className="browse-filter-panel jav-display-panel" role="region" aria-label={tr("dock.display")}>
      <div className="browse-dock-field">
        <span className="browse-dock-label">{tr("dock.view")}</span>
        <div aria-label={tr("dock.density")} className="browse-dock-segment" role="group">
          <button aria-pressed={density === "icons"} onClick={() => setDensity("icons")} type="button">
            {tr("dock.icons")}
          </button>
          <button aria-pressed={density === "cards"} onClick={() => setDensity("cards")} type="button">
            {tr("dock.cards")}
          </button>
        </div>
      </div>
      <div className="browse-dock-field">
        <span className="browse-dock-label">{tr("dock.columns")}</span>
        <div className="zoom-control">
          <button
            className="zoom-btn"
            disabled={gridColumns <= 3}
            onClick={() => changeGridColumns(gridColumns - 1)}
            title={tr("dock.zoomIn")}
            type="button"
          >
            +
          </button>
          <span className="zoom-pct">{gridColumns}</span>
          <button
            className="zoom-btn"
            disabled={gridColumns >= 12}
            onClick={() => changeGridColumns(gridColumns + 1)}
            title={tr("dock.zoomOut")}
            type="button"
          >
            −
          </button>
        </div>
      </div>
      <label className="browse-dock-check">
        <input checked={groupCopies} onChange={(event) => setGroupCopies(event.target.checked)} type="checkbox" />
        <span>{tr("dock.groupCopies")}</span>
      </label>
      {actressFilters && (
        <div className="browse-dock-actress">
          <p className="eyebrow">{tr("dock.actressFilters")}</p>
          <label className="browse-dock-field">
            <span className="browse-dock-label">{tr("dock.findActress")}</span>
            <input
              aria-label={tr("dock.findActress")}
              className="search-input"
              onChange={(event) => actressFilters.setQuery(event.target.value)}
              placeholder={tr("dock.nameStudioTag")}
              value={actressFilters.query}
            />
          </label>
          <label className="browse-dock-field">
            <span className="browse-dock-label">{tr("dock.region")}</span>
            <select
              className="filter-select"
              onChange={(event) => actressFilters.setRegion(event.target.value)}
              value={actressFilters.region}
            >
              <option value="all">{tr("dock.allRegions")}</option>
              {actressFilters.regions.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="browse-dock-field">
            <span className="browse-dock-label">{tr("dock.browseOrder")}</span>
            <select
              className="filter-select"
              onChange={(event) => actressFilters.setOrder(event.target.value)}
              value={actressFilters.order}
            >
              <option value="count">{tr("dock.mostMovies")}</option>
              <option value="name">{tr("dock.nameAZ")}</option>
              <option value="studio">{tr("dock.studio")}</option>
              <option value="tag">{tr("dock.tag")}</option>
            </select>
          </label>
          <div aria-label={tr("dock.libraryMode")} className="browse-dock-segment" role="group">
            {(["all", "normal", ...(actressFilters.gentleUnlocked ? ["gentle"] : [])] as const).map((mode) => (
              <button
                aria-pressed={actressFilters.modeFilter === mode}
                key={mode}
                onClick={() => actressFilters.setModeFilter(mode as "all" | LibraryMode)}
                type="button"
              >
                {tr(mode === "all" ? "dock.all" : mode === "normal" ? "library.normal" : "library.gentle")}
              </button>
            ))}
          </div>
        </div>
      )}
      <p aria-live="polite" className="browse-dock-count">
        <strong>{shownCount.toLocaleString()}</strong> {tr("dock.shownOf")}{" "}
        <strong>{matchCount.toLocaleString()}</strong> {tr("dock.matching")}
      </p>
    </div>
  );

  return (
    <div className="jav-filter-bar" ref={rootRef}>
      <div aria-label={tr("dock.activeFilters")} className="jav-filter-bar__chips">
        {chips.length === 0 ? (
          <span className="jav-filter-bar__empty">{tr("dock.noActiveFilters")}</span>
        ) : chips.map((chip) => (
          <span className="filter-chip" key={chip.key} title={chip.label}>
            <span className="filter-chip__label">{chip.label}</span>
            <button
              aria-label={tr("dock.removeFilter", { label: chip.label })}
              className="filter-chip__remove"
              onClick={chip.onRemove}
              type="button"
            >
              ×
            </button>
          </span>
        ))}
      </div>

      <div className="jav-filter-bar__controls">
        {libraryMode && <LibraryModeSwitch compact gentleUnlocked={libraryMode.gentleUnlocked} />}
        {!actressFilters && setFormatFilter && (
          <div aria-label={tr("dock.format")} className="browse-dock-segment" role="group">
            {(["all", "mp4", "other"] as const).map((value: VideoFormatFilter) => (
              <button
                aria-pressed={(formatFilter ?? "all") === value}
                key={value}
                onClick={() => setFormatFilter(value)}
                type="button"
              >
                {tr(value === "all" ? "dock.formatAll" : value === "mp4" ? "dock.formatMp4" : "dock.formatOther")}
              </button>
            ))}
          </div>
        )}
        <button
          aria-expanded={menu === "tags"}
          aria-label={actressFilters ? tr("dock.actressNames") : tr("dock.tags")}
          className={`jav-filter-action${menu === "tags" ? " active" : ""}`}
          onClick={() => setMenu(menu === "tags" ? null : "tags")}
          type="button"
        >
          <span aria-hidden="true">#</span>
          {actressFilters ? tr("dock.findActress") : tr("dock.tags")}
        </button>
        <button
          aria-label={tr("dock.random")}
          className={`jav-filter-action${sortMode === "random" ? " active" : ""}`}
          onClick={() => setSortMode("random" as never)}
          title={tr("dock.random")}
          type="button"
        >
          <span aria-hidden="true">⤨</span>
          {tr("dock.random")}
        </button>
        <label className="jav-filter-sort">
          <span>{tr("dock.sort")}</span>
          <select
            className="filter-select"
            onChange={(event) => setSortMode(event.target.value as never)}
            value={sortMode}
          >
            {sortOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.labelKey ? tr(option.labelKey) : option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          aria-expanded={menu === "display"}
          aria-haspopup="true"
          className={`browse-filter-trigger${menu === "display" ? " active" : ""}`}
          onClick={() => setMenu(menu === "display" ? null : "display")}
          type="button"
        >
          <span aria-hidden="true">☰</span>
          {tr("dock.display")}
        </button>
        {chips.length > 0 && (
          <button className="jav-filter-clear" onClick={clearAll} type="button">
            {tr("dock.clear")}
          </button>
        )}
      </div>

      {menu === "tags" && (
        <div className="jav-filter-menu" role="region" aria-label={tr("dock.tags")}>
          <p className="eyebrow">{actressFilters ? tr("dock.actressNames") : tr("dock.filterByTag")}</p>
          {optionLabels.length === 0 ? (
            <p className="jav-filter-menu__empty">{tr("dock.noTags")}</p>
          ) : (
            <div className="jav-filter-menu__options">
              {optionLabels.slice(0, 80).map((value) => (
                <button key={value} onClick={() => onPickOption(value)} type="button">
                  {value}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {menu === "display" && displayPanel}
    </div>
  );
}
