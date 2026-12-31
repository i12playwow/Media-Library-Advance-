/** Library sort orders. Lives in shared so the page component, the state
 *  hook, and future callers (tests, other pages) agree on one catalog. */
export type SortMode =
  | "actress"
  | "import-date"
  | "dvd-id"
  | "studio"
  | "tag"
  | "actress-age"
  | "recent-add"
  | "oldest"
  | "newest"
  | "new-to-old"
  | "actress-unknown-first"
  | "import-new-to-old"
  | "random";

export const SORT_MODES: SortMode[] = [
  "actress",
  "studio",
  "tag",
  "import-date",
  "dvd-id",
  "actress-age",
  "recent-add",
  "oldest",
  "newest",
  // Explicit forms requested for the paged library grid. Unlike the older
  // entries these are also applied by the database before pagination, so
  // "newest" means newest in the whole library, not just on this page.
  "new-to-old",
  "actress-unknown-first",
  "import-new-to-old",
  "random",
];

/** Library filter that separates MP4 files from all other containers. */
export type VideoFormatFilter = "all" | "mp4" | "other";

export function isMp4Path(sourcePath: string | null | undefined): boolean {
  return Boolean(sourcePath && /\.mp4$/i.test(sourcePath));
}

export const SORT_LABELS: Record<SortMode, string> = {
  actress: "Actress A–Z",
  studio: "Studio",
  tag: "Tag",
  "import-date": "Import Date",
  "dvd-id": "DVD ID",
  "actress-age": "Actress Age",
  "recent-add": "Recent Add",
  oldest: "Oldest",
  newest: "Newest",
  "new-to-old": "New → old",
  "actress-unknown-first": "Actress (unknown first)",
  "import-new-to-old": "Import date (new → old)",
  random: "Random",
};

/** Catalogue key per sort order, so the dock label follows the UI language
 *  while `SORT_LABELS` stays the stable English fallback. */
export const SORT_LABEL_KEYS: Record<SortMode, string> = {
  actress: "sort.actress",
  studio: "sort.studio",
  tag: "sort.tag",
  "import-date": "sort.importDate",
  "dvd-id": "sort.dvdId",
  "actress-age": "sort.actressAge",
  "recent-add": "sort.recentAdd",
  oldest: "sort.oldest",
  newest: "sort.newest",
  "new-to-old": "sort.newToOld",
  "actress-unknown-first": "sort.actressUnknownFirst",
  "import-new-to-old": "sort.importNewToOld",
  random: "sort.random",
};
