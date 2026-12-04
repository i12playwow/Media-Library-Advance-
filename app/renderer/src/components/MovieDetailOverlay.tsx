import React, { useEffect, useRef, useState } from "react";
import type { LibraryMode, MovieLabelField, MovieRecord } from "../../../shared/contracts";
import { DEFAULT_MOVIE_LABEL_FIELDS, MOVIE_LABEL_FIELDS, buildMovieLabel } from "../../../shared/movieLabels";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { t } from "../../../shared/uiStrings";
import { PosterVisual } from "./PosterVisual";
import { ActressBadgeRow } from "./ActressBadgeRow";
import { useUiPreferences } from "../hooks/useUiPreferences";
import { facesForMovie, type MovieActressIndex } from "../hooks/useMovieActressIndex";

export interface MovieDetailOverlayProps {
  movie: MovieRecord | null;
  onClose: () => void;
  labelFields?: MovieLabelField[];
  actressIndex?: MovieActressIndex;
  onOpenActress?: (name: string) => void;
  onPlay: (movie: MovieRecord) => void;
  onOpenInPlayer?: (movie: MovieRecord) => void;
  onRegeneratePoster?: (movieId: string) => void;
  onMoveToMode?: (movieId: string, mode: LibraryMode) => void;
  onRemove?: (movieId: string, action: "library" | "trash" | "delete-permanently") => void;
  /** Persists the bilingual titles; the parent refreshes the movie record. */
  onSaveTitles?: (movieId: string, titles: { titleEn: string; titleZh: string }) => Promise<void>;
  gentleUnlocked: boolean;
  isScanning: boolean;
}

/**
 * The "full panel" behind a movie icon: poster, every configured metadata
 * field, the cast strip, subtitle list, and the actions that would otherwise
 * be buried in a right-click menu.
 *
 * Rendered as a modal dialog with the same Escape + focus-trap contract as the
 * actress linker (`ActressesPage`), because both are opened over a grid the
 * user expects to come back to unchanged.
 */
export function MovieDetailOverlay({
  movie,
  onClose,
  labelFields,
  actressIndex,
  onOpenActress,
  onPlay,
  onOpenInPlayer,
  onRegeneratePoster,
  onMoveToMode,
  onRemove,
  onSaveTitles,
  gentleUnlocked,
  isScanning,
}: MovieDetailOverlayProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const movieId = movie?.id ?? null;
  const { titleLanguage, uiLanguage } = useUiPreferences();
  const [titleEnDraft, setTitleEnDraft] = useState("");
  const [titleZhDraft, setTitleZhDraft] = useState("");
  const [titlesStatus, setTitlesStatus] = useState("");

  // Re-seed the bilingual title drafts whenever another movie opens.
  useEffect(() => {
    setTitleEnDraft(movie?.titleEn ?? "");
    setTitleZhDraft(movie?.titleZh ?? "");
    setTitlesStatus("");
  }, [movieId, movie?.titleEn, movie?.titleZh]);

  useEffect(() => {
    if (!movieId) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      // Return focus to the tile that opened the panel, without scrolling.
      previous?.focus?.({ preventScroll: true });
    };
  }, [movieId]);

  if (!movie) return null;

  const fields = labelFields ?? DEFAULT_MOVIE_LABEL_FIELDS;
  const { primary, details } = buildMovieLabel(fields, movie, titleLanguage);
  const headline = movie.displayName || primary || resolveMovieTitle(movie, titleLanguage);
  const faces = actressIndex ? facesForMovie(actressIndex, movie) : [];
  const allFieldRows = MOVIE_LABEL_FIELDS.filter((entry) => fields.includes(entry.field))
    .map((entry) => {
      const row = details.find((item) => item.field === entry.field);
      return row ? { ...row, hint: entry.hint } : null;
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  const showPath = fields.includes("folder-path");
  const folderPath = movie.sourcePath.split(/[\\/]/).slice(0, -1).join("\\");

  return (
    <div
      className="modal-backdrop movie-detail-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="movie-detail-title"
        aria-modal="true"
        className="modal-card movie-detail-card"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
            return;
          }
          if (event.key !== "Tab" || !cardRef.current) return;
          const items = cardRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]',
          );
          if (!items.length) return;
          const first = items[0];
          const last = items[items.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        ref={cardRef}
        role="dialog"
      >
        <header className="movie-detail-header">
          <div>
            <p className="eyebrow">{movie.videoId || "No movie code"}</p>
            <h3 id="movie-detail-title">{headline}</h3>
          </div>
          <button aria-label={t("detail.closeFull", uiLanguage)} className="ghost-button" onClick={onClose} ref={closeRef} type="button">
            ✕ Close
          </button>
        </header>

        <div className="movie-detail-body">
          <div className="movie-detail-poster">
            <PosterVisual movie={movie} detail />
            <span className="mode-pill" data-library-mode={movie.libraryMode}>
              <span className={`mode-icon mode-icon-${movie.libraryMode}`} aria-hidden="true" />
              {movie.libraryMode === "gentle" ? "Gentle" : "Normal"}
            </span>
            {movie.sourceMissing && <span className="movie-detail-warning">{t("detail.fileMissing", uiLanguage)}</span>}
          </div>

          <div className="movie-detail-meta">
            {allFieldRows.length > 0 ? (
              <dl className="movie-detail-fields">
                {allFieldRows.map((row) => (
                  <div className="movie-detail-field" key={row.field} title={row.hint}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="subtle">{t("detail.noFieldsEnabled", uiLanguage)}</p>
            )}

            <div className="movie-detail-titles">
              <h4>{t("detail.titlesHeading", uiLanguage)}</h4>
              <label className="movie-detail-title-row">
                <span>{t("detail.titleEn", uiLanguage)}</span>
                <input
                  onChange={(event) => setTitleEnDraft(event.target.value)}
                  placeholder={t("detail.titlePlaceholder", uiLanguage)}
                  type="text"
                  value={titleEnDraft}
                />
              </label>
              <label className="movie-detail-title-row">
                <span>{t("detail.titleZh", uiLanguage)}</span>
                <input
                  onChange={(event) => setTitleZhDraft(event.target.value)}
                  placeholder={t("detail.titlePlaceholder", uiLanguage)}
                  type="text"
                  value={titleZhDraft}
                />
              </label>
              <div className="movie-detail-title-actions">
                <button
                  className="ghost-button"
                  disabled={isScanning}
                  onClick={() => {
                    if (!onSaveTitles || !movieId) return;
                    setTitlesStatus("…");
                    void onSaveTitles(movieId, { titleEn: titleEnDraft.trim(), titleZh: titleZhDraft.trim() })
                      .then(() => setTitlesStatus("✓"))
                      .catch(() => setTitlesStatus("✕"));
                  }}
                  type="button"
                >
                  Save titles
                </button>
                {titlesStatus && <span className="subtle" role="status">{titlesStatus}</span>}
              </div>
            </div>

            <div className="movie-detail-cast">
              <h4>{t("detail.actresses", uiLanguage)}</h4>
              {faces.length > 0 ? (
                <>
                  <ActressBadgeRow faces={faces} max={faces.length} onOpenActress={onOpenActress} size="md" />
                  <div className="movie-detail-cast-list">
                    {faces.map((face) => (
                      <button
                        className="movie-detail-cast-item"
                        key={face.name}
                        onClick={() => onOpenActress?.(face.name)}
                        type="button"
                      >
                        {face.name}
                        <small>{face.count} {face.count === 1 ? "title" : "titles"}</small>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="subtle">{t("detail.noActressLinked", uiLanguage)}</p>
              )}
            </div>

            <div className="movie-detail-subs">
              <h4>{t("detail.subtitles", uiLanguage)}</h4>
              {movie.subtitles.length > 0 ? (
                <ul>
                  {movie.subtitles.map((subtitle) => (
                    <li key={subtitle.id}>
                      <span className="movie-detail-sub-lang">{subtitle.language || "und"}</span>
                      <code title={subtitle.path}>{subtitle.path.split(/[\\/]/).pop()}</code>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="subtle">No subtitle files. Generate one from Sub-Gen.</p>
              )}
            </div>

            <div className="movie-detail-path">
              <h4>{showPath ? t("detail.folder", uiLanguage) : t("detail.sourceFile", uiLanguage)}</h4>
              <code title={movie.sourcePath}>{showPath ? folderPath : movie.sourcePath}</code>
            </div>
          </div>
        </div>

        <footer className="movie-detail-actions">
          <button className="primary-button" onClick={() => onPlay(movie)} type="button">
            ▶ Play
          </button>
          {onOpenInPlayer && (
            <button className="secondary-button" onClick={() => onOpenInPlayer(movie)} type="button">
              Open in player window
            </button>
          )}
          {onRegeneratePoster && (
            <button className="ghost-button" disabled={isScanning} onClick={() => onRegeneratePoster(movie.id)} type="button">
              Regenerate poster
            </button>
          )}
          {onMoveToMode && (
            <button
              className="ghost-button"
              disabled={isScanning || (movie.libraryMode === "normal" ? !gentleUnlocked : false)}
              onClick={() => onMoveToMode(movie.id, movie.libraryMode === "normal" ? "gentle" : "normal")}
              title={t(movie.libraryMode === "normal" ? "detail.moveToGentleTitle" : "detail.moveToNormalTitle", uiLanguage)}
              type="button"
            >
              Move to {movie.libraryMode === "normal" ? "Gentle" : "Normal"}…
            </button>
          )}
          {onRemove && (
            <span className="movie-detail-remove">
              <button
                className="ghost-button danger"
                disabled={isScanning}
                onClick={() => onRemove(movie.id, "library")}
                type="button"
              >
                Remove from library…
              </button>
              <button
                className="ghost-button danger"
                disabled={isScanning}
                onClick={() => onRemove(movie.id, "trash")}
                type="button"
              >
                Delete file…
              </button>
            </span>
          )}
        </footer>
      </section>
    </div>
  );
}
