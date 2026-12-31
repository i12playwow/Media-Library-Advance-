import { distinctPosterMovies } from "../distinctPosterMovies";
import {
  startTransition,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { AppPage, LibraryMode, MovieModeCounts, MovieRecord } from "../../../shared/contracts";
import { buildActressAliasIndex, normalizeActressNameKey, parseActressNameVariants } from "../../../shared/actressNames";
import { SORT_MODES, type SortMode, type VideoFormatFilter } from "../../../shared/librarySort";
import { deriveRegionLabel, deriveStudioName, deriveTagLabel } from "../utils";

const SORT_MODE_STORAGE_KEY = "mla-sort-mode";

function loadSavedSortMode(): SortMode {
  try {
    const saved = localStorage.getItem(SORT_MODE_STORAGE_KEY);
    if (saved && (SORT_MODES as string[]).includes(saved)) return saved as SortMode;
  } catch {
    // localStorage unavailable (tests, privacy mode) — fall through to default
  }
  return "recent-add";
}

const PAGE_SIZE = 200;

function leadActress(movie: MovieRecord): string {
  return (movie.actresses?.[0] ?? "").trim();
}

function isUnknownActress(name: string): boolean {
  return name.length === 0 || /unknown/i.test(name);
}

interface UseLibraryOptions {
  desktopApi: typeof window.desktopApi | undefined;
  /** Separates MP4 files from non-MP4 containers in the library grid. */
  formatFilter?: VideoFormatFilter;
  /** Triggers a movie-list re-fetch when the gentle-unlock status changes. */
  gentleUnlocked: boolean | undefined;
  /** Whether a scan is currently active (controls poster warmup effect). */
  isScanning: boolean;
  setActivePage: Dispatch<SetStateAction<AppPage>>;
  actressRegions: Record<string, string>;
  /** canonical name → other spellings of the same actress. */
  actressAliases: Record<string, string[]>;
}

export function useLibrary({
  desktopApi,
  formatFilter = "all",
  gentleUnlocked,
  isScanning,
  setActivePage,
  actressRegions,
  actressAliases,
}: UseLibraryOptions) {
  const [movies, setMovies] = useState<MovieRecord[]>([]);
  const [movieTotalCount, setMovieTotalCount] = useState(0);
  const [movieModeCounts, setMovieModeCounts] = useState<MovieModeCounts>({ total: 0, normal: 0, gentle: 0 });
  const [movieLoadOffset, setMovieLoadOffset] = useState(0);
  const [sortMode, setSortMode] = useState<SortMode>(loadSavedSortMode);
  const [selectedMovieId, setSelectedMovieId] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [allMoviesPool, setAllMoviesPool] = useState<MovieRecord[]>([]);
  const [actressPhotos, setActressPhotos] = useState<Record<string, string>>({});
  const [selectedActress, setSelectedActress] = useState<string | null>(null);
  const [actressModeFilter, setActressModeFilter] = useState<"all" | "normal" | "gentle">("all");
  const [actressSortMode, setActressSortMode] = useState<"count" | "studio" | "tag">("count");
  const [actressGridCols, setActressGridCols] = useState(() => {
    // localStorage unavailable (tests, privacy mode) — default is fine
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("mla-actress-cols") : null;
    return saved ? Math.max(2, Math.min(9, Number(saved))) : 5;
  });
  const [gridColumns, setGridColumns] = useState(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem("mla-grid-cols") : null;
    return saved ? Math.max(3, Math.min(8, Number(saved))) : 4;
  });

  const deferredSearch = useDeferredValue(searchInput);

  const moviesRef = useRef(movies);
  moviesRef.current = movies;
  const selectedMovieIdRef = useRef(selectedMovieId);
  selectedMovieIdRef.current = selectedMovieId;
  const gridColumnsRef = useRef(gridColumns);
  gridColumnsRef.current = gridColumns;
  const isScanningRef = useRef(isScanning);
  isScanningRef.current = isScanning;
  const gentleUnlockedRef = useRef(gentleUnlocked);
  gentleUnlockedRef.current = gentleUnlocked;
  const wasScanningRef = useRef(isScanning);
  const posterWarmupRef = useRef<Set<string>>(new Set());
  const deferredSearchRef = useRef(deferredSearch);
  deferredSearchRef.current = deferredSearch;
  const sortModeRef = useRef(sortMode);
  sortModeRef.current = sortMode;
  const formatFilterRef = useRef(formatFilter);
  formatFilterRef.current = formatFilter;
  // Seed for the random sort: one shuffle session per selection. The database
  // derives a stable order from (movie id, seed), so page 2 never repeats
  // page 1; picking Random again rolls a new seed and a fresh shuffle.
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const shuffleSeedRef = useRef(shuffleSeed);
  shuffleSeedRef.current = shuffleSeed;

  const libraryRequest = useRef(0);
  const libraryLoading = useRef(false);
  const libraryAppending = useRef(false);
  const libraryOffset = useRef(0);
  useEffect(() => {
    const change = () => { libraryRequest.current++; setMovieTotalCount(0); setMovieLoadOffset(0); setMovies([]); setSelectedMovieId(null); void refreshMovies(deferredSearchRef.current); };
    window.addEventListener('mla-library-mode',change);
    return () => window.removeEventListener('mla-library-mode',change);
  },[desktopApi]);
  useEffect(() => { if (!gentleUnlocked && desktopApi?.getLibraryViewMode?.() === 'gentle') {desktopApi.setLibraryViewMode('normal');window.dispatchEvent(new CustomEvent('mla-library-mode',{detail:'normal'}));} },[desktopApi,gentleUnlocked]);

  const sortedMovies = useMemo(
    () =>
      [...movies].sort((a, b) => {
        switch (sortMode) {
          case "actress":
            return (a.actresses[0] ?? "").localeCompare(b.actresses[0] ?? "");
          case "actress-age":
            return (b.actresses[0] ?? "").localeCompare(a.actresses[0] ?? "");
          case "import-date":
            return a.updatedAt.localeCompare(b.updatedAt);
          case "recent-add":
            return b.updatedAt.localeCompare(a.updatedAt);
          case "dvd-id":
            return (a.videoId ?? "").localeCompare(b.videoId ?? "");
          case "studio":
            return deriveStudioName(a).localeCompare(deriveStudioName(b));
          case "tag":
            return deriveTagLabel(a).localeCompare(deriveTagLabel(b));
          case "oldest":
            return (a.year ?? 9999) - (b.year ?? 9999);
          case "newest":
            return (b.year ?? 0) - (a.year ?? 0);
          case "new-to-old":
            // Same key as movieOrderBy() in database.ts: the database sorts
            // before pagination, this only keeps the current page stable.
            return (b.year ?? -1) - (a.year ?? -1) || a.title.localeCompare(b.title);
          case "actress-unknown-first": {
            const aName = leadActress(a);
            const bName = leadActress(b);
            const aUnknown = isUnknownActress(aName);
            const bUnknown = isUnknownActress(bName);
            if (aUnknown !== bUnknown) return aUnknown ? -1 : 1;
            return aName.localeCompare(bName, undefined, { sensitivity: "base" }) || a.title.localeCompare(b.title);
          }
          case "import-new-to-old":
            return b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title);
          case "random":
            // SQLite already shuffled the full page before LIMIT/OFFSET;
            // re-sorting it here would destroy that shuffle.
            return 0;
          default:
            return 0;
        }
      }),
    [movies, sortMode]
  );

  const actressDirectory = useMemo(() => {
    const raw = allMoviesPool.length > 0 ? allMoviesPool : movies;
    // When gentle mode is locked, exclude gentle-library movies entirely
    const pool = gentleUnlocked ? raw : raw.filter((m) => m.libraryMode !== "gentle");
    const filtered =
      actressModeFilter === "all"
        ? pool
        : pool.filter((m) => m.libraryMode === actressModeFilter);
    const aliasIndex = buildActressAliasIndex(actressAliases, actressPhotos);
    type ActressAggregate = {
      name: string;
      count: number;
      posterUrl: string | null;
      movieIds: string[];
      modes: Set<LibraryMode>;
      studios: Map<string, number>;
      tags: Map<string, number>;
      regions: Map<string, number>;
      /** every spelling seen in the cast, so photos and regions still resolve. */
      names: Set<string>;
    };
    const data = new Map<string, ActressAggregate>();
    function getDominantLabel(values: Map<string, number>): string {
      let winner = "Unknown";
      let winnerCount = -1;
      for (const [label, count] of values.entries()) {
        if (count > winnerCount || (count === winnerCount && label.localeCompare(winner) < 0)) {
          winner = label;
          winnerCount = count;
        }
      }
      return winner;
    }
    for (const movie of filtered) {
      const actresses = new Map<string, { name: string; names: string[] }>();
      for (const rawName of movie.actresses) {
        const cleaned = rawName.trim().replace(/\s+/g, " ");
        const parsed = parseActressNameVariants(cleaned);
        const key = normalizeActressNameKey(cleaned);
        const primaryKey = normalizeActressNameKey(parsed.primary);
        if (!key || /^(?:unknown(?: (?:actress|actor|cast))?|unknow|n\/a|none|uncredited|(?:test )?fixtures?|[-–—])$/.test(key)) continue;
        // Catalog codes and release names can appear in older cast metadata.
        if (/^[a-z]{2,12}[-_]\d{2,8}(?:[-_ .].*)?$/.test(key)) continue;
        const canonical = aliasIndex.get(key) ?? aliasIndex.get(primaryKey) ?? parsed.primary;
        const groupKey = normalizeActressNameKey(canonical);
        if (!groupKey) continue;
        const variants = [cleaned, parsed.primary, ...parsed.aliases, canonical].filter(Boolean);
        const current = actresses.get(groupKey);
        if (current) {
          for (const variant of variants) current.names.push(variant);
        } else {
          actresses.set(groupKey, { name: canonical.trim().replace(/\s+/g, " "), names: variants });
        }
      }
      if (!actresses.size) actresses.set("unknown", { name: "Unknown", names: ["Unknown"] });
      for (const [key, actress] of actresses) {
        const entry: ActressAggregate = data.get(key) ?? {
          name: actress.name,
          count: 0,
          posterUrl: null,
          movieIds: [],
          modes: new Set<LibraryMode>(),
          studios: new Map<string, number>(),
          tags: new Map<string, number>(),
          regions: new Map<string, number>(),
          names: new Set<string>(),
        };
        entry.count += 1;
        entry.movieIds.push(movie.id);
        entry.modes.add(movie.libraryMode);
        const studio = deriveStudioName(movie);
        entry.studios.set(studio, (entry.studios.get(studio) ?? 0) + 1);
        const tag = deriveTagLabel(movie);
        entry.tags.set(tag, (entry.tags.get(tag) ?? 0) + 1);
        const region = deriveRegionLabel(movie);
        entry.regions.set(region, (entry.regions.get(region) ?? 0) + 1);
        for (const variant of actress.names) entry.names.add(variant);
        if (key !== "unknown") {
          let dedicatedPhoto: string | null = null;
          for (const variant of entry.names) {
            if (actressPhotos[variant]) {
              dedicatedPhoto = actressPhotos[variant];
              break;
            }
          }
          entry.posterUrl = dedicatedPhoto ?? entry.posterUrl ?? movie.posterUrl ?? null;
        }
        data.set(key, entry);
      }
    }
    return Array.from(data.values())
      .map(info => {
        let savedRegion: string | undefined;
        for (const variant of info.names) {
          if (actressRegions[variant]) {
            savedRegion = actressRegions[variant];
            break;
          }
        }
        return {
          name: info.name,
          count: info.count,
          posterUrl: info.posterUrl,
          movieIds: info.movieIds,
          modes: Array.from(info.modes) as LibraryMode[],
          region: info.name === "Unknown" ? "Unknown" : savedRegion ?? getDominantLabel(info.regions),
          studio: getDominantLabel(info.studios),
          tag: getDominantLabel(info.tags),
        };
      })
      .sort((a, b) => {
        switch (actressSortMode) {
          case "studio":
            return a.studio.localeCompare(b.studio) || a.name.localeCompare(b.name);
          case "tag":
            return a.tag.localeCompare(b.tag) || a.name.localeCompare(b.name);
          case "count":
          default:
            return b.count - a.count || a.name.localeCompare(b.name);
        }
      });
  }, [allMoviesPool, movies, actressModeFilter, actressPhotos, actressRegions, actressAliases, gentleUnlocked, actressSortMode]);

  // Reset pagination and refresh when search or gentle-lock status changes
  useEffect(() => {
    if (!desktopApi) return;
    setMovieLoadOffset(0);
    void refreshMovies(deferredSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktopApi, gentleUnlocked, deferredSearch, formatFilter]);

  // Poster warmup: back-fill posters for movies that are missing one.
  // Runs after each list refresh/append instead of in a mount-only effect,
  // because the first render happens before the library rows arrive.
  function warmupMissingPosters(nextMovies: MovieRecord[]): void {
    if (!desktopApi || isScanningRef.current) return;
    const missingPosterIds = nextMovies
      .filter((movie) =>
        !movie.posterUrl &&
        (gentleUnlockedRef.current || movie.libraryMode !== "gentle") &&
        !posterWarmupRef.current.has(movie.id))
      .map((movie) => movie.id);

    if (missingPosterIds.length === 0) return;

    for (const movieId of missingPosterIds) {
      posterWarmupRef.current.add(movieId);
    }

    void desktopApi
      .ensureMoviePosters(missingPosterIds)
      .then(async (summary) => {
        if (summary.updated > 0) {
          await refreshPostersOnly();
        }
        // Let movies that did not get a poster (locked Gentle mode, temporary
        // failure) retry on the next refresh instead of staying blank forever.
        for (const movieId of missingPosterIds) {
          const movie = moviesRef.current.find((item) => item.id === movieId);
          if (!movie?.posterUrl) posterWarmupRef.current.delete(movieId);
        }
      })
      .catch(() => {
        for (const movieId of missingPosterIds) posterWarmupRef.current.delete(movieId);
      });
  }

  // Poster warm-up is skipped while a scan runs; run it once the scan ends.
  useEffect(() => {
    if (wasScanningRef.current && !isScanning) {
      warmupMissingPosters(moviesRef.current);
    }
    wasScanningRef.current = isScanning;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isScanning]);

  async function refreshMovies(query?: string, append = false): Promise<void> {
    if (!desktopApi) return;

    if (append && (libraryLoading.current || libraryAppending.current)) return;
    const request = append ? libraryRequest.current : ++libraryRequest.current;
    if (append) libraryAppending.current = true; else {libraryLoading.current = true; libraryOffset.current = 0;}
    const viewMode = desktopApi.getLibraryViewMode?.() ?? 'all';
    const offset = append ? libraryOffset.current : 0;
    try {
    const [nextMovies, modeCounts] = await Promise.all([
      desktopApi.listMovies(query, PAGE_SIZE, offset, sortModeRef.current, shuffleSeedRef.current, formatFilterRef.current),
      append ? Promise.resolve(null) : desktopApi.countMoviesByMode(query, formatFilterRef.current),
    ]);
    if (request === libraryRequest.current) libraryOffset.current = offset + nextMovies.length;

    warmupMissingPosters(nextMovies);

    startTransition(() => {
      setMovies((prev) => distinctPosterMovies(append ? [...prev, ...nextMovies] : nextMovies, false));
      if (!append) {
        if (modeCounts) {
          setMovieTotalCount(viewMode === "all" ? modeCounts.total : modeCounts[viewMode]);
          setMovieModeCounts(modeCounts);
        }
        setMovieLoadOffset(nextMovies.length);
      } else {
        setMovieLoadOffset((prev) => prev + nextMovies.length);
      }
      if (!selectedMovieIdRef.current && nextMovies.length > 0) {
        setSelectedMovieId(nextMovies[0].id);
      }
      if (!append && nextMovies.length === 0 && !isScanningRef.current && viewMode === "all") {
        const libraryPages = new Set(["library", "search", "generation"]);
        setActivePage((current) =>
          libraryPages.has(current) ? "home" : current
        );
      }
    });
    } finally {if(request===libraryRequest.current){libraryLoading.current=false;libraryAppending.current=false;}}
  }

  async function loadMoreMovies(): Promise<void> {
    if (!desktopApi) return;
    await refreshMovies(deferredSearchRef.current, true);
  }

  async function refreshPostersOnly(): Promise<void> {
    if (!desktopApi) return;
    const movieIds = moviesRef.current.map((m) => m.id);
    if (movieIds.length === 0) return;
    const nextMovies = await desktopApi.listMovies(
      deferredSearchRef.current,
      movieIds.length,
      0,
      sortModeRef.current,
      shuffleSeedRef.current,
      formatFilterRef.current
    );
    const posterMap = new Map(nextMovies.map((m) => [m.id, m.posterUrl]));
    const updated = moviesRef.current.map((movie) =>
      posterMap.has(movie.id)
        ? { ...movie, posterUrl: posterMap.get(movie.id) ?? null }
        : movie
    );
    moviesRef.current = updated;
    startTransition(() => setMovies(updated));
  }

  function changeGridColumns(cols: number): void {
    const clamped = Math.max(3, Math.min(8, cols));
    setGridColumns(clamped);
    try { localStorage.setItem("mla-grid-cols", String(clamped)); } catch { /* localStorage unavailable */ }
  }

  function changeSortMode(mode: SortMode): void {
    setSortMode(mode);
    sortModeRef.current = mode;
    // Re-picking Random starts a new shuffle session: a fresh seed changes
    // the database's stable (id, seed) ordering, so the user sees a new
    // arrangement instead of the same one from the previous session.
    if (mode === "random") {
      const nextSeed = Math.floor(Math.random() * 2 ** 31);
      setShuffleSeed(nextSeed);
      shuffleSeedRef.current = nextSeed;
    }
    // Sorting happens in the database before LIMIT/OFFSET, so changing the
    // order must reload page 1 — keeping the old page would show an arbitrary
    // slice of the new order.
    void refreshMovies(deferredSearchRef.current);
    try {
      localStorage.setItem(SORT_MODE_STORAGE_KEY, mode);
    } catch {
      // localStorage unavailable — session-only persistence is fine
    }
  }

  function changeActressGridCols(cols: number): void {
    const clamped = Math.max(2, Math.min(9, cols));
    setActressGridCols(clamped);
    try { localStorage.setItem("mla-actress-cols", String(clamped)); } catch { /* localStorage unavailable */ }
  }

  return {
    movies,
    setMovies,
    movieTotalCount,
    setMovieTotalCount,
    movieModeCounts,
    movieLoadOffset,
    setMovieLoadOffset,
    sortMode,
    setSortMode: changeSortMode,
    selectedMovieId,
    setSelectedMovieId,
    searchInput,
    setSearchInput,
    allMoviesPool,
    setAllMoviesPool,
    actressPhotos,
    setActressPhotos,
    selectedActress,
    setSelectedActress,
    actressModeFilter,
    setActressModeFilter,
    actressSortMode,
    setActressSortMode,
    actressGridCols,
    changeActressGridCols,
    gridColumns,
    changeGridColumns,
    sortedMovies,
    actressDirectory,
    deferredSearch,
    moviesRef,
    selectedMovieIdRef,
    gridColumnsRef,
    posterWarmupRef,
    refreshMovies,
    loadMoreMovies,
    refreshPostersOnly,
  };
}
