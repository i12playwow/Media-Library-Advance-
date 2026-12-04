import React from "react";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";
import type { MovieActressFace } from "../hooks/useMovieActressIndex";

interface ActressBadgeRowProps {
  faces: MovieActressFace[];
  /** Opens that actress's profile in the Actresses view. */
  onOpenActress?: (name: string) => void;
  /** How many faces to draw before collapsing into "+N". */
  max?: number;
  /** Compact variant for the small icon tiles. */
  size?: "sm" | "md";
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return letters.toUpperCase();
}

/**
 * The cast strip that sits under every movie poster.
 *
 * Each face is its own button so it can open the actress profile without
 * selecting the tile underneath it — the strip is rendered as a sibling of
 * the tile body, not inside it, so the movie tile keeps its single-button
 * semantics for keyboard and screen-reader users. With `onOpenActress`
 * missing the faces still render, as plain non-interactive marks.
 */
export const ActressBadgeRow = React.memo(function ActressBadgeRow({
  faces,
  onOpenActress,
  max = 3,
  size = "sm",
}: ActressBadgeRowProps) {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  if (!faces.length) return null;
  const shown = faces.slice(0, max);
  const overflow = faces.length - shown.length;
  const hiddenNames = faces.slice(max).map((face) => face.name).join(", ");
  return (
    <div className={`actress-badge-row actress-badge-row-${size}`} data-actress-count={faces.length}>
      {shown.map((face) => {
        const label = `${face.name} · ${face.count} ${tr(face.count === 1 ? "badge.title" : "badge.titles")}`;
        const content = face.photoUrl ? (
          <img alt="" decoding="async" loading="lazy" src={face.photoUrl} />
        ) : (
          <span aria-hidden="true" className="actress-badge-initials">{initials(face.name)}</span>
        );
        if (!onOpenActress) {
          return <span className="actress-badge" key={face.name} title={label}>{content}</span>;
        }
        return (
          <button
            aria-label={tr("badge.open", { name: face.name })}
            className="actress-badge"
            key={face.name}
            onClick={(event) => {
              // The tile underneath must not treat this as a selection click.
              event.stopPropagation();
              event.preventDefault();
              onOpenActress(face.name);
            }}
            onMouseDown={(event) => event.stopPropagation()}
            title={label}
            type="button"
          >
            {content}
          </button>
        );
      })}
      {overflow > 0 && (
        <button
          aria-label={tr("badge.more", { names: hiddenNames })}
          className="actress-badge actress-badge-overflow"
          onClick={(event) => {
            event.stopPropagation();
            event.preventDefault();
            onOpenActress?.(faces[max].name);
          }}
          onMouseDown={(event) => event.stopPropagation()}
          title={tr("badge.also", { names: hiddenNames })}
          type="button"
        >
          +{overflow}
        </button>
      )}
    </div>
  );
});
