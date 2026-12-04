import { useMemo } from "react";

/** One actress face as it appears on a movie card. */
export interface MovieActressFace {
  name: string;
  photoUrl: string | null;
  /** How many library titles this actress has — shown in the chip tooltip. */
  count: number;
}

/** Directory entry shape we read from — structural, so no contract import. */
interface ActressDirectoryEntry {
  name: string;
  count: number;
  posterUrl: string | null;
  movieIds: string[];
}

export interface MovieActressIndex {
  /** movie id → actresses linked to that movie, ordered by name. */
  byMovieId: Map<string, MovieActressFace[]>;
  /** normalised actress name → entry, for movies outside the loaded pool. */
  byName: Map<string, MovieActressFace>;
}

export function normalizeActressKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").normalize("NFKC").toLowerCase();
}

/**
 * Reverse index for the movie cards: movie id → cast faces.
 *
 * The library already builds `actressDirectory` (name → movieIds) for the
 * Actresses view. Flipping it once here lets a hundred tiles render their
 * cast without a per-tile lookup or any new IPC. Names are normalised exactly
 * as `useLibrary` normalises them, so a movie's raw cast string resolves to
 * the same profile the directory shows. "Unknown" is skipped: it has no
 * profile to open, so it gets no chip.
 */
export function useMovieActressIndex(directory: ActressDirectoryEntry[]): MovieActressIndex {
  return useMemo(() => {
    const byName = new Map<string, MovieActressFace>();
    const byMovieId = new Map<string, MovieActressFace[]>();
    for (const entry of directory) {
      if (entry.name === "Unknown") continue;
      const face: MovieActressFace = {
        name: entry.name,
        photoUrl: entry.posterUrl,
        count: entry.count,
      };
      const key = normalizeActressKey(entry.name);
      if (key && !byName.has(key)) byName.set(key, face);
      for (const movieId of entry.movieIds) {
        const list = byMovieId.get(movieId);
        if (list) {
          // Two directory keys can normalise to the same movie once; keep one.
          if (!list.some((item) => item.name === face.name)) list.push(face);
        } else {
          byMovieId.set(movieId, [face]);
        }
      }
    }
    // Chips read left-to-right; a stable order keeps tiles from reshuffling
    // when the directory is rebuilt after a poster refresh.
    for (const list of byMovieId.values()) {
      if (list.length > 1) list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return { byMovieId, byName };
  }, [directory]);
}

/**
 * Faces for one movie. Falls back to a name lookup so a movie that is not in
 * the currently loaded pool still shows its actress (with the directory
 * entry's poster, not the movie poster).
 */
export function facesForMovie(
  index: MovieActressIndex,
  movie: { id: string; actresses: string[] },
): MovieActressFace[] {
  const direct = index.byMovieId.get(movie.id);
  if (direct?.length) return direct;
  const faces: MovieActressFace[] = [];
  for (const raw of movie.actresses) {
    const face = index.byName.get(normalizeActressKey(raw));
    if (face && !faces.some((item) => item.name === face.name)) faces.push(face);
  }
  return faces;
}
