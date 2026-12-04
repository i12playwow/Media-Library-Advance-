import { memo } from "react";
import type { MovieLabelField, MovieRecord } from "../../../shared/contracts";
import { DEFAULT_MOVIE_LABEL_FIELDS, buildMovieLabel } from "../../../shared/movieLabels";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { PosterVisual } from "./PosterVisual";
import { ActressBadgeRow } from "./ActressBadgeRow";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";
import { facesForMovie, type MovieActressIndex } from "../hooks/useMovieActressIndex";

/**
 * Chrome focuses a button and then reveals it; tile grids scroll their own
 * panel, so that reveal nudges the grid under the pointer. Block a plain press
 * only — modifier clicks and drag-to-move keep their native behaviour.
 */
function blockFocusScroll(node: HTMLButtonElement | null): void {
  node?.addEventListener("mousedown", (event) => {
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
    }
  });
}

export interface MovieIconTileProps {
  movie: MovieRecord;
  isActive: boolean;
  isSelected?: boolean;
  showCheckbox?: boolean;
  /** Cast index for the badge strip under the poster. */
  actressIndex?: MovieActressIndex;
  onOpenActress?: (name: string) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  /** Selects the tile, exactly like the full card. */
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** Opens the full movie panel (details, cast, play, actions). */
  onOpenDetails: () => void;
  onToggleSelect?: () => void;
  onPlay?: () => void;
  labelFields?: MovieLabelField[];
  onDragStartMovie?: (movie: MovieRecord, event: React.DragEvent) => void;
}

/**
 * Compact movie tile: a poster, one identification line, and the cast strip.
 * The heavy metadata lives in the detail overlay (`MovieDetailOverlay`), which
 * opens from the expand button, a double-click, or Enter on the tile.
 *
 * The root keeps the `movie-tile` class so grid selectors, scroll-margin and
 * `.movie-tile[data-movie-id]` targeting keep working for both densities.
 */
function MovieIconTileComponent({
  movie,
  isActive,
  isSelected = false,
  showCheckbox = false,
  actressIndex,
  onOpenActress,
  onContextMenu,
  onClick,
  onOpenDetails,
  onToggleSelect,
  onPlay,
  labelFields,
  onDragStartMovie,
}: MovieIconTileProps) {
  const { titleLanguage, uiLanguage } = useUiPreferences();
  const { primary, details } = buildMovieLabel(labelFields ?? DEFAULT_MOVIE_LABEL_FIELDS, movie, titleLanguage, uiLanguage);
  const headline = primary ?? resolveMovieTitle(movie, titleLanguage);
  // First detail row is normally the DVD ID — the one line that identifies a
  // title at icon size. Falls back to the first configured row that has text.
  const idLine = details.find((row) => row.field === "dvd-id")?.value ?? details[0]?.value ?? "";
  const faces = actressIndex ? facesForMovie(actressIndex, movie) : EMPTY_FACES;
  return (
    <article
      className={["movie-tile", "movie-icon-tile", isActive ? "active" : "", isSelected ? "selected" : ""]
        .filter(Boolean)
        .join(" ")}
      data-movie-id={movie.id}
      onContextMenu={onContextMenu}
    >
      <div className="movie-icon-poster">
        {showCheckbox && onToggleSelect && (
          <label className="tile-check">
            <input checked={isSelected} onChange={onToggleSelect} type="checkbox" />
            <span />
          </label>
        )}
        {onPlay && (
          <button
            aria-label={`${uiLanguage === "zh" ? "播放" : "Play"} ${resolveMovieTitle(movie, titleLanguage)}`}
            className="tile-play"
            onClick={(event) => {
              event.stopPropagation();
              onPlay();
            }}
            onMouseDown={(event) => {
              event.stopPropagation();
            }}
            title={uiLanguage === "zh" ? "播放" : "Play"}
            type="button"
          >
            <span aria-hidden="true">▶</span>
          </button>
        )}
        <button
          aria-label={uiLanguage === "zh" ? `打开 ${resolveMovieTitle(movie, titleLanguage)} 的详情` : `Open details for ${resolveMovieTitle(movie, titleLanguage)}`}
          className="tile-expand"
          onClick={(event) => {
            event.stopPropagation();
            onOpenDetails();
          }}
          onMouseDown={(event) => {
            event.stopPropagation();
          }}
          title={uiLanguage === "zh" ? "打开完整面板" : "Open full panel"}
          type="button"
        >
          <span aria-hidden="true">⤢</span>
        </button>
        <button
          className="tile-body"
          draggable={Boolean(onDragStartMovie)}
          onClick={onClick}
          onDoubleClick={(event) => {
            event.preventDefault();
            onOpenDetails();
          }}
          onDragStart={(event) => onDragStartMovie?.(movie, event)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
              event.preventDefault();
              onOpenDetails();
            }
          }}
          onMouseDown={(event) => {
            if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
              event.preventDefault();
            }
          }}
          ref={blockFocusScroll}
          title={movie.title}
          type="button"
        >
          <PosterVisual movie={movie} />
          {movie.subtitles.length > 0 && (
            <span
              aria-label={t("tile.subtitlesAvailable", uiLanguage)}
              className="subtitle-watermark"
              role="img"
              title={t(movie.subtitles.length === 1 ? "tile.subtitleFile" : "tile.subtitleFiles", uiLanguage).replace("{count}", String(movie.subtitles.length))}
            >
              CC
            </span>
          )}
          <span className={`mode-dot mode-dot-${movie.libraryMode}`} aria-hidden="true" />
        </button>
      </div>
      <div className="movie-icon-label">
        <strong className="movie-icon-name" title={headline}>{headline}</strong>
        {idLine && <small className="movie-icon-id" title={idLine}>{idLine}</small>}
      </div>
      <ActressBadgeRow faces={faces} onOpenActress={onOpenActress} />
    </article>
  );
}

const EMPTY_FACES: never[] = [];

export const MovieIconTile = memo(MovieIconTileComponent, (prev, next) => {
  const prevFields = prev.labelFields ?? DEFAULT_MOVIE_LABEL_FIELDS;
  const nextFields = next.labelFields ?? DEFAULT_MOVIE_LABEL_FIELDS;
  return (
    prev.movie.id === next.movie.id &&
    prev.movie.title === next.movie.title &&
    prev.movie.displayName === next.movie.displayName &&
    prev.movie.titleEn === next.movie.titleEn &&
    prev.movie.titleZh === next.movie.titleZh &&
    prev.movie.posterUrl === next.movie.posterUrl &&
    prev.movie.posterSource === next.movie.posterSource &&
    prev.movie.year === next.movie.year &&
    prev.movie.resolution === next.movie.resolution &&
    prev.movie.libraryMode === next.movie.libraryMode &&
    prev.movie.videoId === next.movie.videoId &&
    prev.movie.subtitles.length === next.movie.subtitles.length &&
    prev.actressIndex === next.actressIndex &&
    prev.isActive === next.isActive &&
    prev.isSelected === next.isSelected &&
    prev.showCheckbox === next.showCheckbox &&
    prevFields.join(",") === nextFields.join(",")
  );
});
