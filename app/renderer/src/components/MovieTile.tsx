import { memo } from "react";
import type { MovieLabelField, MovieRecord } from "../../../shared/contracts";
import { DEFAULT_MOVIE_LABEL_FIELDS, buildMovieLabel } from "../../../shared/movieLabels";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { PosterVisual } from "./PosterVisual";
import { ActressBadgeRow } from "./ActressBadgeRow";
import { useUiPreferences } from "../hooks/useUiPreferences";
import type { MovieActressFace } from "../hooks/useMovieActressIndex";

/**
 * Tiles live inside panels that scroll themselves. On a plain press, Chrome
 * focuses the button and then reveals it, which nudges the panel by a row or
 * two — noticeable now that panels stay mounted and remember their offset.
 * Blocking the press's default action keeps the scroll position exactly where
 * the pointer is, but only for presses nothing else consumed (modifier-clicks
 * for range selection, and drag-to-move, must keep their native behaviour).
 */
function blockFocusScroll(node: HTMLButtonElement | null): void {
  node?.addEventListener("mousedown", (event) => {
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
    }
  });
}

interface MovieTileProps {
  movie: MovieRecord;
  isActive: boolean;
  isSelected?: boolean;
  showCheckbox?: boolean;
  onContextMenu: (e: React.MouseEvent) => void;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onToggleSelect?: () => void;
  /** Quick-play overlay button. When provided, a play icon appears on the poster. */
  onPlay?: () => void;
  separator?: "dash" | "dot";
  /** Ordered metadata rows to print under the headline. Configured in Settings. */
  labelFields?: MovieLabelField[];
  /** Starts an HTML5 drag carrying this tile (and the selection) — see the library drop panel. */
  onDragStartMovie?: (movie: MovieRecord, event: React.DragEvent) => void;
  /** Cast faces shown under the poster. Undefined renders no strip at all. */
  faces?: MovieActressFace[];
  /** Opens that actress's profile; omit to render the faces as plain marks. */
  onOpenActress?: (name: string) => void;
}

function MovieTileComponent({
  movie,
  isActive,
  isSelected = false,
  showCheckbox = false,
  onContextMenu,
  onClick,
  onToggleSelect,
  onPlay,
  separator = "dash",
  labelFields,
  onDragStartMovie,
  faces,
  onOpenActress,
}: MovieTileProps) {
  // Always resolve through the same default list the settings screen starts
  // with, so a missing prop still renders the familiar ID/title/cast block.
  const { titleLanguage, uiLanguage } = useUiPreferences();
  const { primary, details } = buildMovieLabel(labelFields ?? DEFAULT_MOVIE_LABEL_FIELDS, movie, titleLanguage, uiLanguage);
  const headline = primary ?? resolveMovieTitle(movie, titleLanguage);
  return (
    <article
      className={[
        "movie-tile",
        isActive ? "active" : "",
        isSelected ? "selected" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-movie-id={movie.id}
      key={movie.id}
      onContextMenu={onContextMenu}
    >
      {showCheckbox && onToggleSelect && (
        <label className="tile-check">
          <input
            checked={isSelected}
            onChange={onToggleSelect}
            type="checkbox"
          />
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
          // Right-click is not a play action: let it bubble so the tile's own
          // context menu opens even when the pointer is over this button.
          // A plain press must not focus the button: tile grids scroll their
          // own panel and Chrome's focus reveal shifts the grid under the
          // pointer, which is visible once panels stay mounted. React listens
          // for bubbling events at the root, so this handler only runs if the
          // press is not swallowed by a capture-phase handler (the grid's
          // drag-select does exactly that) — hence the native fallback below.
          onMouseDown={(event) => {
            if (event.button === 0) event.preventDefault();
            event.stopPropagation();
          }}
          ref={blockFocusScroll}
          title={uiLanguage === "zh" ? "播放" : "Play"}
          type="button"
        >
          <span aria-hidden="true">▶</span>
        </button>
      )}
      <button
        className="tile-body"
        draggable={Boolean(onDragStartMovie)}
        onClick={onClick}
        onDragStart={(event) => onDragStartMovie?.(movie, event)}
        onMouseDown={(event) => {
          // Only plain presses: keep drag-to-move and modifier-click selection
          // behaving exactly as before.
          if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault();
          }
        }}
        ref={blockFocusScroll}
        type="button"
      >
        <PosterVisual movie={movie} />
        {movie.subtitles.length > 0 && (
          <span className="subtitle-watermark" role="img" aria-label={uiLanguage === "zh" ? "有可用字幕" : "Subtitles available"} title={uiLanguage === "zh" ? `检测到 ${movie.subtitles.length} 个字幕文件` : `${movie.subtitles.length} subtitle file${movie.subtitles.length === 1 ? "" : "s"} detected`}>
            CC
          </span>
        )}
        <div className="poster-content">
          <span className="mode-pill" data-library-mode={movie.libraryMode}><span className={`mode-icon mode-icon-${movie.libraryMode}`} aria-hidden="true" />{movie.libraryMode === "gentle" ? (uiLanguage === "zh" ? "Gentle 模式" : "Gentle") : (uiLanguage === "zh" ? "普通模式" : "Normal")}</span>
          <strong>{headline}</strong>
          {details.map((row) => (
            <small className="tile-detail" key={row.field} title={row.value}>
              <span className="tile-detail-label">{row.label}</span>
              {row.value}
            </small>
          ))}
          {separator === "dash" && labelFields?.includes("folder-path") && (
            <small className="muted-path">{movie.sourcePath}</small>
          )}
        </div>
      </button>
      {faces && faces.length > 0 && (
        <ActressBadgeRow faces={faces} onOpenActress={onOpenActress} size="sm" />
      )}
    </article>
  );
}

export const MovieTile = memo(MovieTileComponent, (prev, next) => {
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
    prev.movie.sourcePath === next.movie.sourcePath &&
    prev.movie.videoId === next.movie.videoId &&
    prev.movie.studio === next.movie.studio &&
    prev.movie.series === next.movie.series &&
    prev.movie.actresses.join("\u0000") === next.movie.actresses.join("\u0000") &&
    prev.movie.keywords.join("\u0000") === next.movie.keywords.join("\u0000") &&
    prev.movie.subtitles.length === next.movie.subtitles.length &&
    prev.isActive === next.isActive &&
    prev.isSelected === next.isSelected &&
    prev.showCheckbox === next.showCheckbox &&
    prev.separator === next.separator &&
    sameFaces(prev.faces, next.faces) &&
    prevFields.join(",") === nextFields.join(",")
  );
});

/** Reference-equal wins; otherwise compare the (short) face lists by value. */
function sameFaces(prev: MovieActressFace[] | undefined, next: MovieActressFace[] | undefined): boolean {
  if (prev === next) return true;
  const a = prev ?? [];
  const b = next ?? [];
  if (a.length !== b.length) return false;
  return a.every((face, index) => face.name === b[index].name && face.photoUrl === b[index].photoUrl);
}
