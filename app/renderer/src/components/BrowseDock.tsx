import React, { useEffect, useRef, useState } from "react";
import type { LibraryMode } from "../../../shared/contracts";
import type { VideoFormatFilter } from "../../../shared/librarySort";
import { useT } from "../hooks/useT";
import { LibraryModeSwitch } from "./LibraryModeSwitch";

export type BrowseDensity = "icons" | "cards";
export type BrowseView = "library" | "actresses";

export interface BrowseDockScanProps {
  isScanning: boolean;
  scanStageLabel: string;
  processedFiles: number;
  totalFiles: number;
  imported: number;
  currentFile?: string | null;
  lastScanSummary?: {
    imported?: number;
    updated?: number;
    invalidFiles?: Array<unknown>;
  } | null;
  onScan: (mode: LibraryMode) => void;
  onCancelScan: () => void;
  gentleUnlocked: boolean;
}

export interface ActressFilterProps {
  query: string;
  setQuery: (value: string) => void;
  region: string;
  setRegion: (value: string) => void;
  regions: string[];
  order: string;
  setOrder: (value: string) => void;
  modeFilter: "all" | LibraryMode;
  setModeFilter: (value: "all" | LibraryMode) => void;
  gentleUnlocked: boolean;
  profileCount: number;
}

export interface BrowseDockFilterProps {
  view: BrowseView;
  density: BrowseDensity;
  setDensity: (value: BrowseDensity) => void;
  sortMode: string;
  sortOptions: Array<{ value: string; label: string; labelKey?: string }>;
  setSortMode: (value: never) => void;
  gridColumns: number;
  changeGridColumns: (cols: number) => void;
  groupCopies: boolean;
  setGroupCopies: (value: boolean) => void;
  /** Optional MP4 / non-MP4 separation for the library grid. */
  formatFilter?: VideoFormatFilter;
  setFormatFilter?: (value: VideoFormatFilter) => void;
  matchCount: number;
  shownCount: number;
  /** Normal/gentle library switch. Present in both Browse views. */
  libraryMode?: { gentleUnlocked: boolean };
  /** Present only while the Actresses view is showing. */
  actressFilters?: ActressFilterProps;
}

interface BrowseDockProps {
  view: BrowseView;
  /** Optional. Scan now lives in the sidebar; the dock only renders it when passed. */
  scan?: BrowseDockScanProps;
  filter: BrowseDockFilterProps;
}

type CollapsedMap = { scan: boolean; filter: boolean };

const STATE_KEY = "mla.browseDock.collapsed";

function readCollapsed(view: BrowseView): CollapsedMap {
  try {
    const raw = JSON.parse(window.localStorage.getItem(`${STATE_KEY}.${view}`) ?? "{}") as Partial<CollapsedMap>;
    return { scan: Boolean(raw.scan), filter: Boolean(raw.filter) };
  } catch {
    return { scan: false, filter: false };
  }
}

function writeCollapsed(view: BrowseView, value: CollapsedMap): void {
  try {
    window.localStorage.setItem(`${STATE_KEY}.${view}`, JSON.stringify(value));
  } catch {
    /* storage can be unavailable in tests and in locked profiles */
  }
}

/**
 * Right-hand dock for the Browse panel: the two things that used to be eleven
 * buttons crammed into the panel header.
 *
 * Each section collapses on its own and the choice is remembered per view, so
 * someone who scans rarely can keep Scan folded and live in Filter. The dock is
 * sticky inside `main.content` (the app's scroll container) — not `fixed` —
 * so it travels with the panel and never floats over the sidebar.
 */
export function BrowseDock({ view, scan, filter }: BrowseDockProps) {
    const tr = useT();
  const [collapsed, setCollapsed] = useState<CollapsedMap>(() => readCollapsed(view));
  useEffect(() => {
    setCollapsed(readCollapsed(view));
  }, [view]);
  const toggle = (section: keyof CollapsedMap) =>
    setCollapsed((current) => {
      const next = { ...current, [section]: !current[section] };
      writeCollapsed(view, next);
      return next;
    });
  const scanPercent =
    scan && scan.totalFiles > 0 ? Math.min(100, Math.round((scan.processedFiles / scan.totalFiles) * 100)) : 0;
  const actress = filter.actressFilters;
  const [filterOpen, setFilterOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!filterOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setFilterOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFilterOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [filterOpen]);

  const filterBody = (
    <div className="browse-dock-body">
      <div className="browse-dock-field">
        <span className="browse-dock-label">{tr("dock.view")}</span>
        <div aria-label={tr("dock.density")} className="browse-dock-segment" role="group">
          <button aria-pressed={filter.density === "icons"} onClick={() => filter.setDensity("icons")} type="button">
            {tr("dock.icons")}
          </button>
          <button aria-pressed={filter.density === "cards"} onClick={() => filter.setDensity("cards")} type="button">
            {tr("dock.cards")}
          </button>
        </div>
      </div>
      {filter.libraryMode && (
        <div className="browse-dock-field">
          <span className="browse-dock-label">{tr("library.switch")}</span>
          <LibraryModeSwitch compact gentleUnlocked={filter.libraryMode.gentleUnlocked} />
        </div>
      )}
      <label className="browse-dock-field">
        <span className="browse-dock-label">{tr("dock.sort")}</span>
        <select
          className="filter-select"
          onChange={(event) => filter.setSortMode(event.target.value as never)}
          value={filter.sortMode}
        >
          {filter.sortOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.labelKey ? tr(option.labelKey) : option.label}</option>
          ))}
        </select>
      </label>
      <div className="browse-dock-field">
        <span className="browse-dock-label">{tr("dock.columns")}</span>
        <div className="zoom-control">
          <button
            className="zoom-btn"
            disabled={filter.gridColumns <= 3}
            onClick={() => filter.changeGridColumns(filter.gridColumns - 1)}
            title={tr("dock.zoomIn")}
            type="button"
          >
            +
          </button>
          <span className="zoom-pct">{filter.gridColumns}</span>
          <button
            className="zoom-btn"
            disabled={filter.gridColumns >= 12}
            onClick={() => filter.changeGridColumns(filter.gridColumns + 1)}
            title={tr("dock.zoomOut")}
            type="button"
          >
            −
          </button>
        </div>
      </div>
      <label className="browse-dock-check">
        <input
          checked={filter.groupCopies}
          onChange={(event) => filter.setGroupCopies(event.target.checked)}
          type="checkbox"
        />
        <span>{tr("dock.groupCopies")}</span>
      </label>
      {filter.setFormatFilter && (
        <div className="browse-dock-field">
          <span className="browse-dock-label">{tr("dock.format")}</span>
          <div aria-label={tr("dock.format")} className="browse-dock-segment" role="group">
            {(["all", "mp4", "other"] as const).map((value) => (
              <button
                aria-pressed={(filter.formatFilter ?? "all") === value}
                key={value}
                onClick={() => filter.setFormatFilter?.(value)}
                type="button"
              >
                {tr(value === "all" ? "dock.formatAll" : value === "mp4" ? "dock.formatMp4" : "dock.formatOther")}
              </button>
            ))}
          </div>
        </div>
      )}
      <p aria-live="polite" className="browse-dock-count">
        <strong>{filter.shownCount.toLocaleString()}</strong> {tr("dock.shownOf")}{" "}
        <strong>{filter.matchCount.toLocaleString()}</strong> {tr("dock.matching")}
      </p>

      {actress && (
        <div className="browse-dock-actress">
          <p className="eyebrow">{tr("dock.actressFilters")}</p>
          <label className="browse-dock-field">
            <span className="browse-dock-label">{tr("dock.findActress")}</span>
            <input
              aria-label={tr("dock.findActress")}
              className="search-input"
              onChange={(event) => actress.setQuery(event.target.value)}
              placeholder={tr("dock.nameStudioTag")}
              value={actress.query}
            />
          </label>
          <label className="browse-dock-field">
            <span className="browse-dock-label">{tr("dock.region")}</span>
            <select
              className="filter-select"
              onChange={(event) => actress.setRegion(event.target.value)}
              value={actress.region}
            >
              <option value="all">{tr("dock.allRegions")}</option>
              {actress.regions.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="browse-dock-field">
            <span className="browse-dock-label">{tr("dock.browseOrder")}</span>
            <select
              className="filter-select"
              onChange={(event) => actress.setOrder(event.target.value)}
              value={actress.order}
            >
              <option value="count">{tr("dock.mostMovies")}</option>
              <option value="name">{tr("dock.nameAZ")}</option>
              <option value="studio">{tr("dock.studio")}</option>
              <option value="tag">{tr("dock.tag")}</option>
            </select>
          </label>
          <div aria-label={tr("dock.libraryMode")} className="browse-dock-segment" role="group">
            {(["all", "normal", ...(actress.gentleUnlocked ? ["gentle"] : [])] as const).map((mode) => (
              <button
                aria-pressed={actress.modeFilter === mode}
                key={mode}
                onClick={() => actress.setModeFilter(mode as "all" | LibraryMode)}
                type="button"
              >
                {tr(mode === "all" ? "dock.all" : mode === "normal" ? "library.normal" : "library.gentle")}
              </button>
            ))}
          </div>
          <p className="browse-dock-count">
            <strong>{actress.profileCount.toLocaleString()}</strong> {tr("dock.matchingProfiles")}
          </p>
        </div>
      )}
    </div>
  );

  if (!scan) {
    return (
      <div className="browse-filter-menu" ref={menuRef}>
        <button
          aria-expanded={filterOpen}
          aria-haspopup="true"
          className="browse-filter-trigger"
          onClick={() => setFilterOpen((open) => !open)}
          type="button"
        >
          <span aria-hidden="true">☰</span>
          {tr("dock.filter")}
        </button>
        {filterOpen && (
          <div className="browse-filter-panel" role="region" aria-label={tr("dock.filter")}>
            {filterBody}
          </div>
        )}
      </div>
    );
  }

  return (
    <aside aria-label={tr("dock.filter")} className="browse-dock">
      {scan && (
      <section className={`browse-dock-section${collapsed.scan ? " collapsed" : ""}`} data-dock-section="scan">
        <button
          aria-expanded={!collapsed.scan}
          className="browse-dock-head"
          onClick={() => toggle("scan")}
          type="button"
        >
          <span aria-hidden="true" className="browse-dock-icon">⟳</span>
          <span className="browse-dock-title">{tr("dock.scan")}</span>
          {scan.isScanning && <span aria-hidden="true" className="browse-dock-live" />}
          <span aria-hidden="true" className="browse-dock-chevron">{collapsed.scan ? "‹" : "›"}</span>
        </button>
        {!collapsed.scan && (
          <div className="browse-dock-body">
            <button
              className="secondary-button"
              disabled={scan.isScanning}
              onClick={() => scan.onScan("normal")}
              type="button"
            >
              <span aria-hidden="true" className="mode-icon mode-icon-normal" /> {tr("dock.scanNormal")}
            </button>
            <button
              className="secondary-button"
              disabled={scan.isScanning || !scan.gentleUnlocked}
              onClick={() => scan.onScan("gentle")}
              title={scan.gentleUnlocked ? tr("dock.scanGentleHelp") : tr("library.unlockGentle")}
              type="button"
            >
              <span aria-hidden="true" className="mode-icon mode-icon-gentle" /> {tr("dock.scanGentle")}
            </button>
            {scan.isScanning ? (
              <div className="browse-dock-progress" role="status">
                <div className="browse-dock-progress-row">
                  <span>{scan.scanStageLabel || tr("dock.scanning")}</span>
                  <strong>{scanPercent}%</strong>
                </div>
                <div aria-hidden="true" className="browse-dock-bar">
                  <span style={{ width: `${scanPercent}%` }} />
                </div>
                <small>
                  {tr("dock.filesAdded", { processed: scan.processedFiles, total: scan.totalFiles, added: scan.imported })}
                </small>
                {scan.currentFile && (
                  <code className="browse-dock-current" title={scan.currentFile}>{scan.currentFile}</code>
                )}
                <button className="scan-stop-btn" onClick={scan.onCancelScan} title={tr("dock.stopScanTitle")} type="button">
                  ⏹ {tr("dock.stopScan")}
                </button>
              </div>
            ) : scan.lastScanSummary ? (
              <div className="browse-dock-summary">
                <p className="eyebrow">{tr("dock.lastScan")}</p>
                <p>
                  {tr("dock.addedUpdated", { added: scan.lastScanSummary.imported ?? 0, updated: scan.lastScanSummary.updated ?? 0 })}
                  {scan.lastScanSummary.invalidFiles?.length
                    ? ` ${tr("dock.blocked", { count: scan.lastScanSummary.invalidFiles.length })}`
                    : ""}
                </p>
              </div>
            ) : (
              <p className="browse-dock-hint">{tr("dock.noScan")}</p>
            )}
          </div>
        )}
      </section>
      )}

      <section className={`browse-dock-section${collapsed.filter ? " collapsed" : ""}`} data-dock-section="filter">
        <button
          aria-expanded={!collapsed.filter}
          className="browse-dock-head"
          onClick={() => toggle("filter")}
          type="button"
        >
          <span aria-hidden="true" className="browse-dock-icon">☰</span>
          <span className="browse-dock-title">{tr("dock.filter")}</span>
          <span aria-hidden="true" className="browse-dock-chevron">{collapsed.filter ? "‹" : "›"}</span>
        </button>
        {!collapsed.filter && filterBody}
      </section>
    </aside>
  );
}

/** Tile density is a user preference and outlives the session. */
export function readDensity(): BrowseDensity {
  try {
    return window.localStorage.getItem("mla.browseDensity") === "cards" ? "cards" : "icons";
  } catch {
    return "icons";
  }
}

export function writeDensity(value: BrowseDensity): void {
  try {
    window.localStorage.setItem("mla.browseDensity", value);
  } catch {
    /* ignore */
  }
}
