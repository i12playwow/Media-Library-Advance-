// Title-language resolution shared by every surface that renders a movie
// title (library tiles, search results, the player, the detail overlay).
// The preference is a settings value — nothing here touches the database.
import type { MovieRecord, TitleLanguage, UiLanguage } from "./contracts";

/** Picks the title the operator asked for, always falling back to something
 *  non-blank: zh → titleZh, en → titleEn, then the original metadata title.
 *  `original` keeps the existing behaviour untouched. */
export function resolveMovieTitle(
  movie: Pick<MovieRecord, "title"> & Partial<Pick<MovieRecord, "titleEn" | "titleZh">>,
  titleLanguage: TitleLanguage
): string {
  const original = movie.title?.trim() || "";
  if (titleLanguage === "en") {
    return movie.titleEn?.trim() || original;
  }
  if (titleLanguage === "zh") {
    return movie.titleZh?.trim() || movie.titleEn?.trim() || original;
  }
  return original;
}

export function normalizeTitleLanguage(value: unknown): TitleLanguage {
  return value === "en" || value === "zh" ? value : "original";
}

export function normalizeUiLanguage(value: unknown): UiLanguage {
  return value === "zh" ? "zh" : "en";
}
