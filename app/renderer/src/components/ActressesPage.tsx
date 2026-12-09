import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ActressMetadataRescanSummary, AppPage, LibraryMode, MovieLabelField, MovieRecord } from "../../../shared/contracts";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";
import { MovieTile } from "./MovieTile";
import { facesForMovie, type MovieActressIndex } from "../hooks/useMovieActressIndex";

interface ActressEntry {
  name: string;
  count: number;
  posterUrl: string | null;
  movieIds: string[];
  modes: LibraryMode[];
  studio: string;
  tag: string;
  region: string;
}

interface ActressesPageProps {
  onRescanMetadata?: () => Promise<ActressMetadataRescanSummary>;
  onAssignMovies?: (name: string, ids: string[]) => Promise<void>;
  onPlayMovie?: (movie: MovieRecord) => void;
  /** Opens the shared movie detail panel. */
  onOpenDetails?: (movieId: string) => void;
  actressDirectory: ActressEntry[];
  selectedActress: string | null;
  setSelectedActress: (name: string | null) => void;
  actressGridCols: number;
  actressModeFilter: "all" | LibraryMode;
  setActressModeFilter: (mode: "all" | LibraryMode) => void;
  gentleUnlocked: boolean;
  setActressSortMode: (mode: "count" | "studio" | "tag") => void;
  isRefreshingActressPhotos: boolean;
  setIsRefreshingActressPhotos: (v: boolean) => void;
  actressPhotos: Record<string, string>;
  setActressPhotos: (photos: Record<string, string>) => void;
  allMoviesPool: MovieRecord[];
  movies: MovieRecord[];
  selectedMovieId: string | null;
  setSelectedMovieId: (id: string) => void;
  setActivePage: (page: AppPage) => void;
  setContextMenu: (menu: { movie: MovieRecord; x: number; y: number } | null) => void;
  setActressContextMenu: (menu: { name: string; x: number; y: number } | null) => void;
  selectedActressPhotos: string[];
  selectedActressRegion: string;
  setSelectedActressRegion: (value: string) => void;
  onAddActressPhoto: (name: string) => Promise<void>;
  onRemoveActressPhoto: (name: string, photoUrl?: string) => Promise<void>;
  onSetPrimaryActressPhoto: (name: string, photoUrl: string) => Promise<void>;
  onSaveActressRegion: (name: string, region: string) => Promise<void>;
  onRefreshActressPhotos: () => Promise<void>;
  movieLabelFields: MovieLabelField[];
  /** Directory filter state, owned by the Browse dock. */
  query: string;
  setQuery: (value: string) => void;
  region: string;
  setRegion: (value: string) => void;
  order: string;
  /** movie id → cast faces, so profile movie cards carry the same badges. */
  actressIndex?: MovieActressIndex;
}

const ACTRESS_REGIONS = ['Japan', 'Chinese', 'America', 'Spain', 'Korea', 'France', 'Germany', 'Italy', 'Unknown'];

const REGION_LABELS_ZH: Record<string, string> = {
  Japan: "日本",
  Chinese: "中国",
  America: "美国",
  Spain: "西班牙",
  Korea: "韩国",
  France: "法国",
  Germany: "德国",
  Italy: "意大利",
  Unknown: "未知"
};

export function ActressesPage({
  actressDirectory,
  selectedActress,
  setSelectedActress,
  actressGridCols,
  actressModeFilter,
  setActressModeFilter,
  gentleUnlocked,
  isRefreshingActressPhotos,
  allMoviesPool,
  movies,
  selectedMovieId,
  setSelectedMovieId,
  setActivePage,
  setContextMenu,
  setActressContextMenu,
  selectedActressPhotos,
  selectedActressRegion,
  setSelectedActressRegion,
  onAddActressPhoto,
  onRemoveActressPhoto,
  onSetPrimaryActressPhoto,
  onSaveActressRegion,
  onRefreshActressPhotos,
  onAssignMovies,
  onPlayMovie,
  onOpenDetails,
  onRescanMetadata,
  movieLabelFields,
  query,
  setQuery,
  region,
  setRegion,
  order,
  actressIndex,
  setActressSortMode
}: ActressesPageProps) {
  const { uiLanguage, titleLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  const regionLabel = (value: string) => (uiLanguage === "zh" ? REGION_LABELS_ZH[value] ?? value : value);
  // Both titles are searchable so a user filtering in either language finds the profile.
  const movieSearchText = (movie: MovieRecord) => [movie.title, movie.titleEn ?? "", movie.titleZh ?? "", movie.videoId || ""];
  const [rescanning, setRescanning] = useState(false);
  const [rescanNotice, setRescanNotice] = useState("");
  async function rescanMetadata() {
    if (!onRescanMetadata || rescanning) return;
    setRescanning(true);
    setRescanNotice("");
    try {
      const result = await onRescanMetadata();
      setRescanNotice(
        tr("actress.rescanSummary", {
          checked: result.checked,
          updated: result.updated,
          unknown: result.unknown
        }) + (result.unreadable ? tr("actress.rescanUnreadable", { count: result.unreadable }) : "")
      );
    } catch (error) {
      setRescanNotice(error instanceof Error ? error.message : tr("actress.rescanFailed"));
    } finally {
      setRescanning(false);
    }
  }
  const rescanButton = onRescanMetadata && (
    <button className="ghost-button" type="button" disabled={rescanning} onClick={() => void rescanMetadata()}>
      {rescanning ? tr("actress.rescanning") : tr("actress.rescan")}
    </button>
  );
  const [browserLimit, setBrowserLimit] = useState(80);
  const [movieQuery, setMovieQuery] = useState("");
  const [movieLimit, setMovieLimit] = useState(60);
  const actressSentinelRef = useRef<HTMLDivElement | null>(null);
  const movieSentinelRef = useRef<HTMLDivElement | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkName, setLinkName] = useState("");
  const [linkQuery, setLinkQuery] = useState("");
  const [linkIds, setLinkIds] = useState<Set<string>>(new Set());
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState("");
  useEffect(() => {
    setMovieQuery("");
    setMovieLimit(60);
  }, [selectedActress]);
  useEffect(() => {
    setBrowserLimit(80);
  }, [query, region, order, actressModeFilter]);
  // The dock edits the browse order; keep the directory's sort mode in step so
  // the profile list and the cards agree.
  useEffect(() => {
    if (order === "count" || order === "studio" || order === "tag") setActressSortMode(order);
  }, [order, setActressSortMode]);
  const visiblePool = useMemo(
    () =>
      (allMoviesPool.length ? allMoviesPool : movies).filter(
        (movie) =>
          (gentleUnlocked || movie.libraryMode !== "gentle") &&
          (actressModeFilter === "all" || movie.libraryMode === actressModeFilter)
      ),
    [allMoviesPool, movies, gentleUnlocked, actressModeFilter]
  );
  const active = selectedActress ? actressDirectory.find((entry) => entry.name === selectedActress) : undefined;
  const regions = useMemo(
    () => [...new Set(actressDirectory.map((entry) => entry.region || "Unknown"))].sort(),
    [actressDirectory]
  );
  const directory = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const result = actressDirectory.filter(
      (entry) =>
        (!needle || [entry.name, entry.studio, entry.tag].some((value) => value.toLocaleLowerCase().includes(needle))) &&
        (region === "all" || entry.region === region)
    );
    if (order === "name") result.sort((a, b) => a.name.localeCompare(b.name));
    if (order === "count") result.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return result;
  }, [actressDirectory, query, region, order]);
  const actressMovies = useMemo(() => {
    const ids = new Set(active?.movieIds || []);
    const needle = movieQuery.trim().toLocaleLowerCase();
    return visiblePool.filter(
      (movie) => ids.has(movie.id) && (!needle || movieSearchText(movie).some((value) => value.toLocaleLowerCase().includes(needle)))
    );
  }, [active, visiblePool, movieQuery]);
  const linkMovies = useMemo(() => {
    const needle = linkQuery.trim().toLocaleLowerCase();
    return visiblePool.filter(
      (movie) => !needle || [...movieSearchText(movie), movie.sourcePath].some((value) => value.toLocaleLowerCase().includes(needle))
    );
  }, [visiblePool, linkQuery]);
  useEffect(() => {
    const sentinel = actressSentinelRef.current;
    if (selectedActress || directory.length <= browserLimit || !sentinel || typeof IntersectionObserver === "undefined") return;
    const root = sentinel.closest<HTMLElement>(".content");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setBrowserLimit((limit) => Math.min(limit + 80, directory.length));
      },
      { root, rootMargin: "500px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [selectedActress, directory.length, browserLimit]);
  useEffect(() => {
    const sentinel = movieSentinelRef.current;
    if (!selectedActress || actressMovies.length <= movieLimit || !sentinel || typeof IntersectionObserver === "undefined") return;
    const root = sentinel.closest<HTMLElement>(".content");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setMovieLimit((limit) => Math.min(limit + 60, actressMovies.length));
      },
      { root, rootMargin: "500px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [selectedActress, actressMovies.length, movieLimit]);
  const linked = (movie: MovieRecord) => movie.actresses.some((name) => name.toLocaleLowerCase() === linkName.trim().toLocaleLowerCase());
  function openLinker(name: string) {
    setLinkName(name);
    setLinkQuery("");
    setLinkIds(new Set());
    setLinkError("");
    setLinkOpen(true);
  }
  function play(movie: MovieRecord) {
    if (onPlayMovie) onPlayMovie(movie);
    else {
      setSelectedMovieId(movie.id);
      setActivePage("library");
    }
  }
  async function saveLinks() {
    if (!onAssignMovies) {
      setLinkError(tr("actress.linkUnavailable"));
      return;
    }
    setLinkBusy(true);
    setLinkError("");
    try {
      const canonical =
        actressDirectory.find((entry) => entry.name.toLocaleLowerCase() === linkName.trim().toLocaleLowerCase())?.name || linkName.trim();
      await onAssignMovies(canonical, [...linkIds]);
      setLinkOpen(false);
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : tr("actress.linkFailed"));
    } finally {
      setLinkBusy(false);
    }
  }
  const linker = linkOpen && (
    <div
      className="modal-backdrop actress-link-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !linkBusy) setLinkOpen(false);
      }}
    >
      <section
        className="modal-card actress-link-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="actress-link-title"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !linkBusy) setLinkOpen(false);
          if (event.key === "Tab") {
            const items = event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled]),select:not([disabled])");
            const first = items[0],
              last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <div className="panel-header">
          <div>
            <h3 id="actress-link-title">{tr("actress.linkTitle")}</h3>
            <p className="subtle">{tr("actress.linkHelp")}</p>
          </div>
          <button className="ghost-button" type="button" disabled={linkBusy} onClick={() => setLinkOpen(false)}>
            {tr("actress.cancelLinking")}
          </button>
        </div>
        <label className="form-field">
          <span>{tr("actress.name")}</span>
          <input
            className="search-input"
            autoFocus
            maxLength={120}
            list="actress-known-names"
            value={linkName}
            disabled={linkBusy}
            onChange={(event) => setLinkName(event.target.value)}
          />
          <datalist id="actress-known-names">
            {actressDirectory.map((entry) => (
              <option key={entry.name} value={entry.name} />
            ))}
          </datalist>
        </label>
        <label className="form-field">
          <span>{tr("actress.findLibraryMovies")}</span>
          <input
            className="search-input"
            value={linkQuery}
            disabled={linkBusy}
            placeholder={tr("actress.searchPlaceholder")}
            onChange={(event) => setLinkQuery(event.target.value)}
          />
        </label>
        <div className="inline-actions actress-link-selection">
          <span aria-live="polite">{tr("actress.selectedMatching", { selected: linkIds.size, matching: linkMovies.length })}</span>
          <button
            className="ghost-button"
            type="button"
            disabled={linkBusy}
            onClick={() =>
              setLinkIds(
                (current) => new Set([...current, ...linkMovies.slice(0, 60).filter((movie) => !linked(movie)).map((movie) => movie.id)])
              )
            }
          >
            {tr("actress.selectShown")}
          </button>
          <button className="ghost-button" type="button" disabled={linkBusy || !linkIds.size} onClick={() => setLinkIds(new Set())}>
            {tr("actress.clearSelection")}
          </button>
        </div>
        <div className="actress-link-list">
          {linkMovies.slice(0, 60).map((movie) => (
            <label className="actress-link-row" key={movie.id}>
              <input
                type="checkbox"
                checked={linked(movie) || linkIds.has(movie.id)}
                disabled={linkBusy || linked(movie)}
                onChange={() =>
                  setLinkIds((current) => {
                    const next = new Set(current);
                    next.has(movie.id) ? next.delete(movie.id) : next.add(movie.id);
                    return next;
                  })
                }
              />
              <span>
                <strong>{resolveMovieTitle(movie, titleLanguage)}</strong>
                <small>
                  {movie.videoId || tr("actress.noMovieCode")} · {tr(movie.libraryMode === "normal" ? "library.normal" : "library.gentle")}
                  {linked(movie) ? ` · ${tr("actress.alreadyLinked")}` : ""}
                </small>
                <small className="actress-link-path">{movie.sourcePath}</small>
              </span>
            </label>
          ))}
          {!linkMovies.length && <p className="subtle">{tr("actress.noMatchingMovies")}</p>}
        </div>
        {linkMovies.length > 60 && <p className="subtle">{tr("actress.showFirst")}</p>}
        {linkError && (
          <p role="alert" className="actress-flow-error">
            {linkError}
          </p>
        )}
        <button
          className="primary-button"
          type="button"
          disabled={linkBusy || !linkName.trim() || !linkIds.size}
          onClick={() => void saveLinks()}
        >
          {linkBusy ? tr("actress.savingLinks") : tr("actress.saveActressMovies")}
        </button>
      </section>
    </div>
  );

  return (
    <section className="page actresses-page actress-flow">
      {rescanNotice && (
        <p className="subtle" role="status">
          {rescanNotice}
        </p>
      )}
      {active ? (
        <div className="panel actresses-detail-panel">
          <div className="panel-header">
            <div className="actress-detail-hero">
              <button className="ghost-button" type="button" onClick={() => setSelectedActress(null)}>
                {tr("actress.allActresses")}
              </button>
              <div className="actress-avatar">
                {active.posterUrl ? (
                  <img className="actress-avatar-img" src={active.posterUrl} alt={active.name} />
                ) : (
                  <div className="actress-avatar-fallback actress-avatar-fallback-detail">{active.name.slice(0, 2).toUpperCase()}</div>
                )}
              </div>
              <div className="actress-detail-copy">
                <div className="actress-detail-title-row">
                  <h3>{active.name}</h3>
                  <span
                    className="actress-detail-count"
                    title={tr("actress.libraryTitles", { count: active.count })}
                  >
                    {active.count} {tr(active.count === 1 ? "actress.moviesOne" : "actress.moviesMany", { count: active.count })}
                  </span>
                </div>
                <p className="subtle">
                  {regionLabel(active.region)} · {active.studio}
                </p>
                <div className="actress-detail-chips">
                  {active.name === "Unknown" && <span>{tr("actress.noNameMetadata")}</span>}
                  {active.modes.map((mode) => (
                    <span key={mode}>{tr(mode === "normal" ? "library.normal" : "library.gentle")}</span>
                  ))}
                </div>
              </div>
            </div>
            <div className="inline-actions">
              {active.name === "Unknown" && rescanButton}
              <button
                className="primary-button"
                type="button"
                onClick={() => openLinker(active.name === "Unknown" ? "" : active.name)}
              >
                {active.name === "Unknown" ? tr("actress.linkMovies") : tr("actress.linkMoreMovies")}
              </button>
              {active.name !== "Unknown" && (
                <button className="secondary-button" type="button" onClick={() => void onAddActressPhoto(active.name)}>
                  {tr("actress.addPhoto")}
                </button>
              )}
            </div>
          </div>
          <div className="actress-profile-tools">
            <label className="form-field">
              <span>{tr("actress.region")}</span>
              <input
                className="search-input"
                list="actress-region-options"
                value={selectedActressRegion}
                onChange={(event) => setSelectedActressRegion(event.target.value)}
              />
              <datalist id="actress-region-options">
                {ACTRESS_REGIONS.map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
            </label>
            <button className="ghost-button" type="button" onClick={() => void onSaveActressRegion(active.name, selectedActressRegion)}>
              {tr("actress.saveRegion")}
            </button>
            <button
              className="ghost-button"
              type="button"
              disabled={!selectedActressPhotos.length}
              onClick={() => void onRemoveActressPhoto(active.name)}
            >
              {tr("actress.removeProfilePhotos")}
            </button>
          </div>
          {selectedActressPhotos.length > 0 && (
            <div className="actress-gallery">
              {selectedActressPhotos.map((photo, index) => (
                <div className="actress-gallery-card" key={photo}>
                  <button
                    className={`actress-gallery-item${index === 0 ? " primary" : ""}`}
                    type="button"
                    aria-label={tr(index === 0 ? "actress.primaryPhoto" : "actress.setPrimaryPhoto", {
                      name: active.name,
                      index: index + 1
                    })}
                    onClick={() => void onSetPrimaryActressPhoto(active.name, photo)}
                  >
                    <img src={photo} alt={`${active.name} ${index + 1}`} loading="lazy" />
                  </button>
                  <button className="ghost-button" type="button" onClick={() => void onRemoveActressPhoto(active.name, photo)}>
                    {tr("actress.removePhotoNumbered", { index: index + 1 })}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="actress-profile-movies-header">
            <h4>{tr("actress.moviesLibrary")}</h4>
            <label className="form-field">
              <span>{tr("actress.findInProfile")}</span>
              <input
                className="search-input"
                value={movieQuery}
                placeholder={tr("actress.titleCode")}
                onChange={(event) => {
                  setMovieQuery(event.target.value);
                  setMovieLimit(60);
                }}
              />
            </label>
          </div>
          <div className="movie-grid actress-title-grid" style={{ "--cols": 4 } as React.CSSProperties}>
            {actressMovies.slice(0, movieLimit).map((movie) => (
              <MovieTile
                key={movie.id}
                movie={movie}
                labelFields={movieLabelFields}
                isActive={movie.id === selectedMovieId}
                separator="dot"
                faces={actressIndex ? facesForMovie(actressIndex, movie) : undefined}
                onOpenActress={(name) => setSelectedActress(name)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setContextMenu({ movie, x: event.clientX, y: event.clientY });
                }}
                onClick={() => (onOpenDetails ? onOpenDetails(movie.id) : play(movie))}
                onPlay={() => play(movie)}
              />
            ))}
          </div>
          {!actressMovies.length && <p className="subtle">{tr("actress.noMoviesHelp")}</p>}
          {actressMovies.length > movieLimit && (
            <div className="load-more-bar" ref={movieSentinelRef}>
              <span className="load-more-count">
                {tr("actress.showingMovies", { shown: Math.min(movieLimit, actressMovies.length), total: actressMovies.length })}
              </span>
              <button
                className="ghost-button"
                type="button"
                onClick={() => setMovieLimit((current) => Math.min(current + 60, actressMovies.length))}
              >
                {tr("actress.loadMovies")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="panel actresses-overview-panel">
          <div className="panel-header">
            <div>
              <h3>{tr("actress.title")}</h3>
              <p className="subtle">{tr("actress.profileSummary", { profiles: actressDirectory.length, movies: visiblePool.length })}</p>
            </div>
            <div className="inline-actions">
              {rescanButton}
              <button className="primary-button" type="button" onClick={() => openLinker("")}>
                {tr("actress.addToMovies")}
              </button>
              <button
                className="ghost-button"
                type="button"
                disabled={isRefreshingActressPhotos}
                onClick={() => void onRefreshActressPhotos()}
              >
                {isRefreshingActressPhotos ? tr("actress.fetchingPhotos") : tr("actress.refreshPhotos")}
              </button>
            </div>
          </div>
          <div className="actress-mode-tabs">
            {(["all", "normal", ...(gentleUnlocked ? ["gentle"] : [])] as const).map((mode) => (
              <button
                className={`actress-mode-tab${actressModeFilter === mode ? " active" : ""}`}
                type="button"
                key={mode}
                onClick={() => {
                  setActressModeFilter(mode as "all" | LibraryMode);
                  setBrowserLimit(80);
                }}
              >
                {mode === "all" ? tr("actress.allAccessible") : tr(mode === "normal" ? "library.normal" : "library.gentle")}
              </button>
            ))}
          </div>
          <p className="subtle" aria-live="polite">
            {tr("actress.matchingRegions", { count: directory.length, regions: regions.length })}
          </p>
          <div className="actress-grid" style={{ "--actress-cols": actressGridCols } as React.CSSProperties}>
            {directory.slice(0, browserLimit).map((entry) => (
              <button
                className="actress-card"
                type="button"
                key={entry.name}
                onClick={() => setSelectedActress(entry.name)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setActressContextMenu({ name: entry.name, x: event.clientX, y: event.clientY });
                }}
                aria-label={tr("actress.openProfile", { name: entry.name })}
              >
                <div className="actress-photo">
                  <span
                    className="actress-total-badge"
                    title={tr("actress.libraryTitles", { count: entry.count })}
                  >
                    {entry.count} {tr(entry.count === 1 ? "actress.moviesOne" : "actress.moviesMany", { count: entry.count })}
                  </span>
                  <div className="actress-avatar">
                    {entry.posterUrl ? (
                      <img className="actress-avatar-img" src={entry.posterUrl} alt={entry.name} loading="lazy" decoding="async" />
                    ) : (
                      <div className="actress-avatar-fallback">
                        {entry.name
                          .split(" ")
                          .map((word) => word[0])
                          .slice(0, 2)
                          .join("")
                          .toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="actress-overlay">
                    <strong className="actress-name">{entry.name}</strong>
                    <span className="actress-card-meta" title={tr("actress.libraryTitles", { count: entry.count })}>
                      {[
                        entry.name === "Unknown"
                          ? tr("actress.noNameMetadata")
                          : entry.region !== "Unknown"
                            ? regionLabel(entry.region)
                            : "",
                        entry.studio && !/^(?:unknown|unknown studio)$/i.test(entry.studio) ? entry.studio : "",
                        entry.tag && !/^(?:unknown|normal|gentle)$/i.test(entry.tag) ? entry.tag : "",
                      ].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {!directory.length && (
            <div className="actress-flow-empty">
              <h4>{query || region !== "all" ? tr("actress.noMatches") : tr("actress.startProfile")}</h4>
              <p className="subtle">
                {query || region !== "all" ? tr("actress.changeFilter") : tr("actress.useAddHelp")}
              </p>
              {(query || region !== "all") && (
                <button
                  className="ghost-button"
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setRegion("all");
                  }}
                >
                  {tr("actress.clearFilters")}
                </button>
              )}
            </div>
          )}
          {directory.length > browserLimit && (
            <div className="load-more-bar" ref={actressSentinelRef}>
              <span className="load-more-count">
                {tr("actress.showingActresses", { shown: Math.min(browserLimit, directory.length), total: directory.length })}
              </span>
              <button
                className="ghost-button"
                type="button"
                onClick={() => setBrowserLimit((current) => Math.min(current + 80, directory.length))}
              >
                {tr("actress.loadMore")}
              </button>
            </div>
          )}
        </div>
      )}
      {linker}
    </section>
  );
}
