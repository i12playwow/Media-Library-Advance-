import { useLibraryCounts } from "./LibraryCounts";
import React, { memo } from "react";
import styles from './AppSidebar.module.css';
import type { AppPage, LibraryMode, MovieRecord } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface PageEntry {
  id: AppPage;
  label: string;
}

interface AppSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  width: number;
  onResizeStart: (e: React.MouseEvent) => void;
  pages: PageEntry[];
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onOpenBrowser?: () => void;
  isScanning?: boolean;
  onOpenScanOptions?: (mode: LibraryMode) => void;
  onCancelScan?: () => void;
  gentleUnlocked?: boolean;
  movies: MovieRecord[];
  /** Full library total for the current filter — computed over the whole DB, not the loaded page. */
  totalMovies: number;
  normalCount: number;
  gentleCount: number;
  statusMessage: string;
}

export const AppSidebar = memo(function AppSidebar({
  collapsed,
  onToggleCollapse,
  width,
  onResizeStart,
  pages,
  activePage,
  onNavigate,
  onOpenBrowser,
  isScanning = false,
  onOpenScanOptions,
  onCancelScan,
  movies,
  totalMovies,
  gentleUnlocked = false,
  normalCount,
  gentleCount,
  statusMessage,
}: AppSidebarProps) {
  const libraryTotals=useLibraryCounts(gentleUnlocked,movies.length);
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string) => t(key, uiLanguage);
  return (
    <>
      <aside
        className={`${collapsed ? "sidebar collapsed" : "sidebar"} ${styles.dynamicWidth}`}
        style={{ '--sidebarWidth': `${width}px` } as React.CSSProperties}

      >
        <button
          aria-label={collapsed ? tr("sidebar.expand") : tr("sidebar.collapse")}
          className="sidebar-toggle"
          onClick={onToggleCollapse}
          type="button"
        >
          {collapsed ? "›" : "‹"}
        </button>
        <div className="sidebar-inner">
          <div>
            <p className="eyebrow">{tr("sidebar.eyebrow")}</p>
            <h1>MLA+</h1>
            <p className="sidebar-copy">
              {tr("sidebar.copy")}
            </p>
          </div>

          <nav className="nav">
            {pages.map((page) => {
              const requiresLibrary = page.id === "library" || page.id === "generation";
              const isDisabled = requiresLibrary && movies.length === 0 && (libraryTotals?.available ?? libraryTotals?.cataloged ?? 0) === 0;
              // Library and Actresses are two views of one Browse panel, so a
              // Browse entry is not "active" unless its own view is showing.
              const isBrowseSibling = page.id === "actresses" && activePage === "library";
              const isActive = page.id === activePage;
              return (
                <button
                  key={page.id}
                  aria-current={isActive ? "page" : undefined}
                  className={`nav-link${isActive ? " active" : ""}${isBrowseSibling ? " browse-sibling" : ""}`}
                  onClick={() => { if (!isDisabled) onNavigate(page.id); }}
                  disabled={isDisabled}
                  title={isDisabled ? tr("sidebar.scanFirst") : undefined}
                  type="button"
                >
                  {page.label}
                </button>
              );
            })}
            {onOpenBrowser && (
              <button className="nav-link" onClick={onOpenBrowser} type="button">
                {tr("nav.browser")}
              </button>
            )}
            {onOpenScanOptions && (
              <div className="sidebar-scan">
                <label className="sidebar-scan-row">
                  <span className="sidebar-scan-icon" aria-hidden="true">⟳</span>
                  <select
                    aria-label={tr("sidebar.scanOptions")}
                    className="filter-select"
                    defaultValue=""
                    disabled={isScanning}
                    onChange={(event) => {
                      const mode = event.target.value as LibraryMode;
                      event.target.value = "";
                      if (mode === "normal" || mode === "gentle") onOpenScanOptions(mode);
                    }}
                  >
                    <option value="">{isScanning ? tr("sidebar.scanning") : tr("sidebar.scan")}</option>
                    <option value="normal">{tr("sidebar.scanNormal")}</option>
                    <option value="gentle" disabled={!gentleUnlocked}>
                      {tr("sidebar.scanGentle")}
                    </option>
                  </select>
                </label>
                {isScanning && onCancelScan && (
                  <button
                    aria-label={tr("sidebar.stopScan")}
                    className="sidebar-scan-stop"
                    onClick={onCancelScan}
                    title={tr("sidebar.stopScanHint")}
                    type="button"
                  >
                    ⏹
                  </button>
                )}
              </div>
            )}
          </nav>

          <div className="sidebar-footer">
            <p className="status-note">{statusMessage}</p>
            <div className="sidebar-showcase"><div className="sidebar-showcase-header"><span>{tr("sidebar.movies")}</span><strong data-count-key="cataloged">{libraryTotals?.cataloged.toLocaleString() ?? "—"}</strong></div></div>
          </div>
        </div>
      </aside>

      <div
        className={`sidebar-resize-handle${collapsed ? " hidden" : ""}`}
        onMouseDown={onResizeStart}
        title={tr("sidebar.resize")}
      />
    </>
  );
});
