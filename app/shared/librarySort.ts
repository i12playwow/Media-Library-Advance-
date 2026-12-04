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
  | "newest";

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
];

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
};
