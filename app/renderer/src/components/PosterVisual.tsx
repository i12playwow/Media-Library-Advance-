import { memo } from "react";
import type { MovieRecord } from "../../../shared/contracts";
import { getPosterFallbackBackground, getPosterSourceBadge } from "../utils";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { useUiPreferences } from "../hooks/useUiPreferences";

export const PosterVisual = memo(function PosterVisual(props: {
  movie: MovieRecord;
  compact?: boolean;
  detail?: boolean;
}) {
  const { movie, compact = false, detail = false } = props;
  const { titleLanguage, uiLanguage } = useUiPreferences();
  const title = resolveMovieTitle(movie, titleLanguage);
  const className = detail
    ? "poster-visual detail"
    : compact
      ? "poster-visual compact"
      : "poster-visual";
  const sourceBadge = getPosterSourceBadge(movie.posterSource);

  return (
    <div className={className}>
      {movie.posterUrl ? (
        <img alt={title} className="poster-image" loading="lazy" src={movie.posterUrl} />
      ) : (
        <div
          className="poster-fallback"
          style={{ background: getPosterFallbackBackground(movie.title) }}
        >
          <div className="poster-fallback-content">
            <span>{uiLanguage === "zh" ? (movie.libraryMode === "gentle" ? "Gentle 模式" : "普通模式") : movie.libraryMode}</span>
            <strong>{title}</strong>
            <small>
              {movie.year ?? (uiLanguage === "zh" ? "年份未知" : "Unknown year")} · {movie.resolution}
            </small>
          </div>
        </div>
      )}
      {sourceBadge && (
        <span className="poster-source-badge" title={movie.posterSource}>
          {sourceBadge}
        </span>
      )}
      <div className="poster-shade" />
    </div>
  );
});
