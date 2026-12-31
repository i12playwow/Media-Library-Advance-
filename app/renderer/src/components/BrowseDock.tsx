// Shared Browse filter types and the density preference helpers. The filter
// bar itself lives in JavBossFilterBar; the old BrowseDock panel is gone.
import type { LibraryMode } from "../../../shared/contracts";
import type { VideoFormatFilter } from "../../../shared/librarySort";

export type BrowseDensity = "icons" | "cards";
export type BrowseView = "library" | "actresses";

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

/** Tile density is a user preference that outlives the session. */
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
