import React from "react";
import { PageSlot } from "./PageSlot";
import { GoToTopButton } from "./GoToTopButton";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

export type BrowseView = "library" | "actresses";

interface BrowsePanelProps {
  active: boolean;
  view: BrowseView;
  onViewChange: (view: BrowseView) => void;
  libraryCount: number;
  actressCount: number;
  /** Filter menu (and optional scan panel). Sits in the tab bar when it is a dropdown. */
  dock: React.ReactNode;
  libraryView: React.ReactNode;
  actressesView: React.ReactNode;
}

/** The one header row that sits above the posters, for both views. */
function BrowseTabs({
  view,
  onViewChange,
  libraryCount,
  actressCount,
}: Pick<BrowsePanelProps, "view" | "onViewChange" | "libraryCount" | "actressCount">) {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string) => t(key, uiLanguage);
  return (
    <div className="browse-tabs" role="tablist" aria-label={tr("browse.view")}>
      <button
        aria-selected={view === "library"}
        className={`browse-tab${view === "library" ? " active" : ""}`}
        onClick={(e) => { onViewChange("library"); (e.currentTarget as HTMLButtonElement).blur(); }}
        role="tab"
        tabIndex={-1}
        type="button"
      >
        <span aria-hidden="true" className="browse-tab-icon">▦</span>
        {tr("browse.library")}
        <small>{libraryCount.toLocaleString()}</small>
      </button>
      <button
        aria-selected={view === "actresses"}
        className={`browse-tab${view === "actresses" ? " active" : ""}`}
        onClick={(e) => { onViewChange("actresses"); (e.currentTarget as HTMLButtonElement).blur(); }}
        role="tab"
        tabIndex={-1}
        type="button"
      >
        <span aria-hidden="true" className="browse-tab-icon">◍</span>
        {tr("browse.actresses")}
        <small>{actressCount.toLocaleString()}</small>
      </button>
    </div>
  );
}

/**
 * Library and Actresses are two views of the same panel, sharing one header
 * row (the tab switch) and one Scan + Filter dock. Before this, each page had
 * its own copy of the toolbar and the sidebar listed them as unrelated pages.
 *
 * Both children stay mounted through `PageSlot`, so switching tabs does not
 * throw away a 200-tile grid, the actress search, or either scroll offset.
 */
export function BrowsePanel({
  active,
  view,
  onViewChange,
  libraryCount,
  actressCount,
  dock,
  libraryView,
  actressesView,
}: BrowsePanelProps) {
  return (
    <PageSlot active={active} name="browse">
      <section className="page browse-page" data-browse-view={view}>
        <div className="browse-bar">
          <BrowseTabs view={view} onViewChange={onViewChange} libraryCount={libraryCount} actressCount={actressCount} />
          {dock}
        </div>
        <div className="browse-body">
          <div className="browse-views">
            <PageSlot active={view === "library"} name="library">
              {libraryView}
            </PageSlot>
            <PageSlot active={view === "actresses"} name="actresses">
              {actressesView}
            </PageSlot>
          </div>
        </div>
        <GoToTopButton />
      </section>
    </PageSlot>
  );
}
