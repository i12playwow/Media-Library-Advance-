import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { DatabaseClient } from "../database/database";
import { probeVideoFile, runFfmpeg } from "./ffmpegService";
import type {
  MetadataSettings,
  MetadataSourceKind,
  MetadataSourceProfile,
  MovieRecord,
  ScanProgress
} from "../shared/contracts";
import { expandVideoIdLookupCandidates, extractVideoId, extractVideoIdFromPath } from "../shared/videoId";
import { isOrganizationSentinel } from "../shared/organizationTemplates";
import { foldChineseVariants } from "../shared/chineseVariants";

interface TmdbMovieResult {
  id: number;
  title: string;
  original_title: string;
  release_date: string;
  poster_path: string | null;
  popularity: number;
}

interface TmdbSearchResponse {
  results: TmdbMovieResult[];
}

interface TmdbConfigurationResponse {
  images: {
    secure_base_url: string;
    poster_sizes: string[];
  };
}

interface ImdbSuggestionResponse {
  d: Array<{
    l: string;
    id?: string;
    y?: number;
    qid?: string;
    i?: { imageUrl?: string };
  }>;
}

export interface OnlineMovieMetadata {
  pageTitle?: string;
  /** Proper movie title resolved from the online source, cleaned of site
   *  branding and video-ID prefixes. When present, the scanner uses this
   *  instead of the raw filename-parsed title for file/folder naming. */
  resolvedTitle?: string;
  actresses: string[];
  modelName: string | null;
  posterUrl: string | null;
  source: MetadataSourceKind;
  videoId: string | null;
}

let tmdbPosterBaseUrlCache = "";
let tmdbPosterBaseUrlCacheKey = "";
const onlineMovieMetadataCache = new Map<string, OnlineMovieMetadata | null>();
const POSTER_REQUEST_TIMEOUT_MS = 15_000;
const reportedProviderFailures = new Set<string>();

function reportProviderFailure(provider: MetadataSourceKind, error: unknown): void {
  const reason = error instanceof Error ? error.name : typeof error;
  const key = `${provider}:${reason}`;
  if (reportedProviderFailures.has(key)) {
    return;
  }
  reportedProviderFailures.add(key);
  console.warn(`[metadata] ${provider} request failed (${reason}); continuing fallback chain.`);
}

function posterRequestOptions(init?: RequestInit): RequestInit {
  const timeoutSignal = AbortSignal.timeout(POSTER_REQUEST_TIMEOUT_MS);
  return {
    ...init,
    signal: init?.signal
      ? AbortSignal.any([init.signal, timeoutSignal])
      : timeoutSignal
  };
}

// Actress-photo misses are marked in-memory only: persisting a marker row
// would leak into the photo-gallery readers, and re-fetching a 404 on a
// later run is cheap.
const actressPhotoMisses = new Set<string>();

export function isKnownActressPhotoMiss(name: string): boolean {
  return actressPhotoMisses.has(name.trim().toLowerCase());
}

export async function enrichMoviePoster(
  database: DatabaseClient,
  movieId: string,
  settings: MetadataSettings,
  options?: {
    forceRefresh?: boolean;
    onProgress?: (progress: ScanProgress) => void;
    progress?: ScanProgress;
  }
): Promise<string | null> {
  const movie = database.getMovie(movieId);
  if (!movie) {
    return null;
  }

  const resolvedVideoId = resolveMovieVideoId(movie);
  if (resolvedVideoId && movie.videoId !== resolvedVideoId) {
    database.updateMovieVideoId(movieId, resolvedVideoId);
  }
  const movieWithResolvedId: MovieRecord = {
    ...movie,
    videoId: resolvedVideoId
  };

  if (
    !options?.forceRefresh &&
    movieWithResolvedId.posterUrl &&
    movieWithResolvedId.posterSource === "web"
  ) {
    return movieWithResolvedId.posterUrl;
  }

  // A "local" poster points at a sidecar JPEG next to the video. If that file
  // vanished (move, cleanup, failed capture), treat the poster as missing so
  // it is captured again instead of serving a dead mla-media URL.
  let localPosterMissing = false;
  if (
    movieWithResolvedId.posterSource === "local" &&
    movieWithResolvedId.posterUrl?.startsWith("mla-media:")
  ) {
    try {
      await fs.access(buildLocalPosterPath(movieWithResolvedId));
    } catch {
      localPosterMissing = true;
    }
  }

  let resolvedPosterUrl = localPosterMissing ? null : movieWithResolvedId.posterUrl;

  if (!resolvedPosterUrl || movieWithResolvedId.posterSource === "none" || localPosterMissing) {
    const localPosterUrl = await extractLocalPoster(movieWithResolvedId, options);
    if (localPosterUrl) {
      database.updateMoviePoster(movieId, localPosterUrl, "local");
      resolvedPosterUrl = localPosterUrl;
    } else if (localPosterMissing) {
      database.updateMoviePoster(movieId, null, "none");
    }
  }
  const webMetadata = await fetchPosterUrlForMovie(movieWithResolvedId, settings, {
    ...options,
    bypassCache: options?.forceRefresh
  });
  if (!webMetadata?.posterUrl) {
    return resolvedPosterUrl ?? null;
  }

  // Persist the SPECIFIC source so the UI can attribute the cover to the
  // site that served it.
  database.updateMoviePoster(movieId, webMetadata.posterUrl, webMetadata.source ?? "web");
  return webMetadata.posterUrl;
}

async function extractLocalPoster(
  movie: Pick<MovieRecord, "title" | "year" | "sourcePath" | "folderPath">,
  options?: {
    onProgress?: (progress: ScanProgress) => void;
    progress?: ScanProgress;
    forceRefresh?: boolean;
  }
): Promise<string | null> {
  const posterPath = buildLocalPosterPath(movie);

  options?.onProgress?.({
    ...(options.progress ?? createFallbackProgress(movie.sourcePath)),
    message: `Generating local poster for ${movie.title}`
  });

  // Regeneration must produce a visibly new frame: drop the old capture
  // instead of re-reading the same stale file.
  if (options?.forceRefresh) {
    try {
      await fs.unlink(posterPath);
    } catch {
      // No existing poster — nothing to remove.
    }
  } else {
    try {
      await fs.access(posterPath);
      return posterMediaUrl(posterPath);
    } catch {
      // Fall through and generate a new frame capture.
    }
  }

  try {
    await fs.mkdir(path.dirname(posterPath), { recursive: true });
    const captureOffset = await resolveCaptureOffset(movie.sourcePath).catch(() => 15);
    const tail = [
      "-frames:v",
      "1",
      // Limited-range (tv) YUV is rejected by ffmpeg's MJPEG encoder in
      // strict mode; yuvj420p converts it to the full-range JPEG variant.
      "-vf",
      "scale=640:-2,format=yuvj420p",
      "-q:v",
      "4",
      "-update",
      "1",
      posterPath
    ];

    // No single seek form works for every library file:
    //  - MP4 captures with a broken edit list need -ignore_editlist before
    //    the input, otherwise the offset seek decodes zero frames.
    //  - That flag belongs to the mov demuxer and is rejected outright for
    //    MPEG-TS files that merely carry a .mp4 extension.
    //  - Output-side seeking works for TS but decodes nothing for the MP4s
    //    above. A first-frame capture is the final fallback.
    const attempts: string[][] = [
      ["-y", "-ignore_editlist", "1", "-ss", captureOffset.toFixed(1), "-i", movie.sourcePath, ...tail],
      ["-y", "-i", movie.sourcePath, "-ss", captureOffset.toFixed(1), ...tail],
      ["-y", "-i", movie.sourcePath, ...tail]
    ];
    for (const args of attempts) {
      await fs.rm(posterPath, { force: true });
      try {
        await runFfmpeg(args);
        const stat = await fs.stat(posterPath);
        if (stat.size > 0) return posterMediaUrl(posterPath);
      } catch {
        // Try the next seek form.
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchPosterUrlForMovie(
  movie: Pick<MovieRecord, "title" | "year" | "sourcePath" | "videoId">,
  settings: MetadataSettings,
  options?: {
    onProgress?: (progress: ScanProgress) => void;
    progress?: ScanProgress;
    bypassCache?: boolean;
  }
): Promise<OnlineMovieMetadata | null> {
  if (!settings.autoFetchWebPosters) {
    return null;
  }

  return resolveOnlineMovieMetadata(movie, settings, options);
}

async function searchTmdbMovie(
  movie: Pick<MovieRecord, "title" | "year" | "videoId">,
  settings: MetadataSettings
): Promise<TmdbMovieResult | null> {
  const params = new URLSearchParams({
    query: movie.title,
    include_adult: "false",
    language: settings.language,
    region: settings.region
  });

  if (movie.year) {
    params.set("year", String(movie.year));
  }

  const response = await fetch(`https://api.themoviedb.org/3/search/movie?${params.toString()}`, posterRequestOptions({
    headers: {
      Authorization: `Bearer ${settings.tmdbReadAccessToken}`,
      Accept: "application/json"
    }
  }));

  if (!response.ok) {
    throw new Error(`TMDB search failed with status ${response.status}.`);
  }

  const payload = (await response.json()) as TmdbSearchResponse;
  const candidates = payload.results.filter((result) => result.poster_path);
  if (candidates.length === 0) {
    return null;
  }

  return candidates
    .map((candidate) => ({
      candidate,
      score: scoreCandidate(movie, candidate)
    }))
    .sort((left, right) => right.score - left.score)[0].candidate;
}

async function fetchTmdbMovieMetadata(
  movie: Pick<MovieRecord, "title" | "year" | "sourcePath" | "videoId">,
  settings: MetadataSettings,
  options?: {
    onProgress?: (progress: ScanProgress) => void;
    progress?: ScanProgress;
  }
): Promise<OnlineMovieMetadata | null> {
  if (!settings.tmdbReadAccessToken.trim() || !settings.tmdbNonCommercialUse) {
    return null;
  }

  options?.onProgress?.({
    ...(options.progress ?? createFallbackProgress(movie.sourcePath)),
    message: `Fetching title-based poster for ${movie.title}`
  });

  const bestMatch = await searchTmdbMovie(movie, settings);
  if (!bestMatch?.poster_path) {
    return null;
  }

  const baseUrl = await getTmdbPosterBaseUrl(settings);
  return {
    actresses: [],
    modelName: null,
    posterUrl: `${baseUrl}${bestMatch.poster_path}`,
    source: "tmdb",
    resolvedTitle: bestMatch.title,
    videoId: movie.videoId ?? null
  };
}

async function getTmdbPosterBaseUrl(settings: MetadataSettings): Promise<string> {
  const cacheKey = `${settings.tmdbReadAccessToken}:${settings.language}:${settings.region}`;
  if (tmdbPosterBaseUrlCache && tmdbPosterBaseUrlCacheKey === cacheKey) {
    return tmdbPosterBaseUrlCache;
  }

  const response = await fetch("https://api.themoviedb.org/3/configuration", posterRequestOptions({
    headers: {
      Authorization: `Bearer ${settings.tmdbReadAccessToken}`,
      Accept: "application/json"
    }
  }));

  if (!response.ok) {
    throw new Error(`TMDB configuration failed with status ${response.status}.`);
  }

  const payload = (await response.json()) as TmdbConfigurationResponse;
  const chosenSize =
    payload.images.poster_sizes.find((size) => size === "w500") ??
    payload.images.poster_sizes[payload.images.poster_sizes.length - 1] ??
    "original";

  tmdbPosterBaseUrlCache = `${payload.images.secure_base_url}${chosenSize}`;
  tmdbPosterBaseUrlCacheKey = cacheKey;
  return tmdbPosterBaseUrlCache;
}

async function resolveCaptureOffset(sourcePath: string): Promise<number> {
  const probe = await probeVideoFile(sourcePath);
  if (!probe.valid || !probe.durationSeconds) {
    return 15;
  }

  return Math.max(12, Math.min(probe.durationSeconds * 0.18, 180));
}

export function buildLocalPosterPath(
  movie: Pick<MovieRecord, "sourcePath" | "folderPath">
): string {
  const directory = movie.folderPath || path.dirname(movie.sourcePath);
  const stem = path.basename(movie.sourcePath, path.extname(movie.sourcePath));
  return path.join(directory, `${stem}.poster.jpg`);
}

// Local posters are served through the `mla-media:` protocol instead of being
// inlined as base64 data URLs. A data URL ships every poster's full bytes
// through the database AND every list IPC payload (several MB per page); the
// media URL is a short string and the renderer loads the JPEG straight from
// disk with lazy <img> loading. Same URL convention as player:getFileUrl.
function posterMediaUrl(posterPath: string): string {
  return pathToFileURL(posterPath).href.replace(/^file:/, "mla-media:");
}

function scoreCandidate(
  movie: Pick<MovieRecord, "title" | "year" | "videoId">,
  candidate: TmdbMovieResult
): number {
  const movieTitle = normalize(movie.title);
  const candidateTitle = normalize(candidate.title);
  const originalTitle = normalize(candidate.original_title);
  const movieVideoId = movie.videoId ? normalize(movie.videoId) : "";
  const releaseYear = candidate.release_date ? Number(candidate.release_date.slice(0, 4)) : null;

  let score = candidate.popularity ?? 0;
  if (candidateTitle === movieTitle) {
    score += 1000;
  }
  if (originalTitle === movieTitle) {
    score += 800;
  }
  if (candidateTitle.includes(movieTitle) || movieTitle.includes(candidateTitle)) {
    score += 250;
  }
  if (movie.year && releaseYear === movie.year) {
    score += 400;
  }
  if (
    movieVideoId &&
    (candidateTitle.includes(movieVideoId) || originalTitle.includes(movieVideoId))
  ) {
    score += 1200;
  }

  return score;
}

function resolveMovieVideoId(
  movie: Pick<MovieRecord, "videoId" | "sourcePath" | "title">
): string | null {
  // An ID recovered from the parent folder matters here: opaque filenames such
  // as `snos-382-uncensored-leak/001011.mp4` carry their code only in the
  // folder name, and without this the movie stays unidentifiable even though
  // the code is sitting in its path.
  return (
    normalizeStoredVideoId(movie.videoId) ??
    extractVideoIdFromPath(movie.sourcePath) ??
    extractVideoId(movie.title)
  );
}

/**
 * Returns a usable ID or null. Guards against sentinel / junk values that were
 * written by earlier versions (e.g. a literal `DVD-ID` left in the column).
 */
function normalizeStoredVideoId(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (isOrganizationSentinel(trimmed)) return null;
  return trimmed;
}

async function fetchPosterUrlByVideoId(videoId: string): Promise<string | null> {
  for (const candidate of expandVideoIdLookupCandidates(videoId)) {
    const metadata = await fetchOnlineMovieMetadataByVideoId(candidate);
    if (metadata?.posterUrl) {
      return metadata.posterUrl;
    }
  }

  return null;
}

export async function fetchOnlineMovieMetadataByVideoId(
  videoId: string,
  settings?: MetadataSettings
): Promise<OnlineMovieMetadata | null> {
  for (const candidate of expandVideoIdLookupCandidates(videoId)) {
    const cacheKey = candidate.toUpperCase();
    if (onlineMovieMetadataCache.has(cacheKey)) {
      return onlineMovieMetadataCache.get(cacheKey) ?? null;
    }

    let metadata: OnlineMovieMetadata | null;
    try {
      metadata = await fetchJavDatabaseMetadata(candidate);
    } catch (error) {
      reportProviderFailure("javdatabase", error);
      metadata = null;
    }
    onlineMovieMetadataCache.set(cacheKey, metadata);
    if (metadata) {
      return metadata;
    }

    const javdbMetadata = await fetchJavDbMetadata(candidate);
    onlineMovieMetadataCache.set(cacheKey, javdbMetadata);
    if (javdbMetadata) {
      return javdbMetadata;
    }

    // Second keyless ID site: javdatabase misses are not final. Same
    // og:image contract, cached under the same candidate key.
    const javbusMetadata = await fetchJavBusMetadata(candidate);
    onlineMovieMetadataCache.set(cacheKey, javbusMetadata);
    if (javbusMetadata) {
      return javbusMetadata;
    }

    const javmenuMetadata = await fetchJavMenuMetadata(candidate);
    onlineMovieMetadataCache.set(cacheKey, javmenuMetadata);
    if (javmenuMetadata) {
      return javmenuMetadata;
    }

    const avwikiMetadata = await fetchAvWikiMetadata(candidate);
    onlineMovieMetadataCache.set(cacheKey, avwikiMetadata);
    if (avwikiMetadata) {
      return avwikiMetadata;
    }

    const javmodelMetadata = await fetchJavModelMetadata(candidate);
    onlineMovieMetadataCache.set(cacheKey, javmodelMetadata);
    if (javmodelMetadata) {
      return javmodelMetadata;
    }

    const theporndbMetadata = await fetchThePornDbMetadata(candidate, settings);
    if (theporndbMetadata) {
      onlineMovieMetadataCache.set(cacheKey, theporndbMetadata);
      return theporndbMetadata;
    }
  }

  return null;
}

export async function resolveOnlineMovieMetadata(
  movie: Pick<MovieRecord, "title" | "year" | "sourcePath" | "videoId">,
  settings: MetadataSettings,
  options?: {
    onProgress?: (progress: ScanProgress) => void;
    progress?: ScanProgress;
    bypassCache?: boolean;
  }
): Promise<OnlineMovieMetadata | null> {
  const resolvedVideoId = resolveMovieVideoId(movie);
  const profile = settings.sourceProfile ?? "auto";
  const cacheKey = buildMetadataCacheKey(movie, settings, profile, resolvedVideoId);
  // Regeneration must actually retry: a cached null (from an earlier network
  // hiccup or provider outage) would otherwise make every refresh a no-op.
  if (!options?.bypassCache && onlineMovieMetadataCache.has(cacheKey)) {
    return onlineMovieMetadataCache.get(cacheKey) ?? null;
  }
  if (options?.bypassCache) {
    onlineMovieMetadataCache.delete(cacheKey);
    // Also clear the per-ID lookup cache so JAV site misses retry too.
    if (resolvedVideoId) {
      for (const candidate of expandVideoIdLookupCandidates(resolvedVideoId)) {
        onlineMovieMetadataCache.delete(candidate.toUpperCase());
      }
    }
  }

  const strategyOrder = resolveMetadataStrategyOrder(profile, Boolean(resolvedVideoId));
  for (const strategy of strategyOrder) {
    if (strategy === "javdatabase" && resolvedVideoId) {
      const javMetadata = await fetchOnlineMovieMetadataByVideoId(resolvedVideoId, settings);
      if (javMetadata) {
        onlineMovieMetadataCache.set(cacheKey, javMetadata);
        return javMetadata;
      }
    }

    if (strategy === "javdb" && resolvedVideoId) {
      let javdbMetadata: OnlineMovieMetadata | null = null;
      try {
        javdbMetadata = await fetchJavDbMetadata(resolvedVideoId);
      } catch (error) {
        reportProviderFailure("javdb", error);
      }
      if (javdbMetadata) {
        onlineMovieMetadataCache.set(cacheKey, javdbMetadata);
        return javdbMetadata;
      }
    }

    // Keyless title-based source: fills the no-video-ID gap that previously
    // fell straight through to TMDB (or to nothing, with TMDB gated off).
    if (strategy === "imdb") {
      const imdbMetadata = await fetchImdbMovieMetadata(movie, options);
      if (imdbMetadata) {
        onlineMovieMetadataCache.set(cacheKey, imdbMetadata);
        return imdbMetadata;
      }
    }

    if (strategy === "tmdb") {
      if (!settings.tmdbNonCommercialUse) {
        continue;
      }
      let tmdbMetadata: OnlineMovieMetadata | null = null;
      try {
        tmdbMetadata = await fetchTmdbMovieMetadata(
          {
            ...movie,
            videoId: resolvedVideoId
          },
          settings,
          options
        );
      } catch (error) {
        reportProviderFailure("tmdb", error);
      }
      if (tmdbMetadata) {
        onlineMovieMetadataCache.set(cacheKey, tmdbMetadata);
        return tmdbMetadata;
      }
    }
  }

  onlineMovieMetadataCache.set(cacheKey, null);
  return null;
}

export function parseJavDatabaseJapaneseNames(html: string): string[] {
  const names = new Set<string>();
  for (const match of html.matchAll(/<b>\s*JP:\s*<\/b>\s*([^<]+)/gi)) {
    const value = decodeHtmlEntities(match[1])
      .replace(/\s+[-–—]\s*$/, "")
      .trim();
    if (!value || !/[\u3040-\u30ff\u3400-\u9fff]/u.test(value)) continue;
    names.add(value);
  }
  return Array.from(names);
}

function javDatabaseIdolSlug(name: string): string {
  // Drop parenthetical aliases such as "Ai Hongo (Yume Nikaido)" before slugging.
  const base = name.replace(/\([^)]*\)/g, "").trim() || name;
  return base.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
}

async function fetchJavDatabaseIdolHtml(name: string): Promise<string | null> {
  const slug = javDatabaseIdolSlug(name);
  if (!slug || /^-+$/.test(slug)) return null;
  try {
    const response = await fetch(`https://www.javdatabase.com/idols/${slug}/`, posterRequestOptions({
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
      }
    }));
    // 404 is a permanent miss; other failures can be retried on the next run.
    if (response.status === 404) return "";
    if (!response.ok) return null;
    return response.text();
  } catch {
    return null;
  }
}

// The Idol Base publishes each performer's other names as schema.org
// `alternateName` entries (Japanese, English and Chinese spellings) in the
// page's JSON-LD block. Results, including misses, are cached in the database.
const IDOL_BASE_ACTRESS_URL = "https://www.theidolbase.com/actress";
const IDOL_BASE_HEADERS: HeadersInit = {
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
};

// Fold traditional/simplified Chinese spellings, case and spacing so names
// from different sources compare equal (藍芽水月 ↔ 蓝芽水月).
function actressAliasKey(value: string): string {
  return foldChineseVariants(value.trim()).replace(/\s+/g, " ").toLowerCase();
}

// Latin spellings may swap given/family order ("Aki Sasaki" vs "Sasaki Aki").
function isSameActressName(left: string, right: string): boolean {
  if (actressAliasKey(left) === actressAliasKey(right)) return true;
  const words = (value: string) =>
    actressAliasKey(value).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).sort().join(" ");
  const leftWords = words(left);
  return Boolean(leftWords) && leftWords === words(right);
}

export function parseIdolBaseNames(html: string): string[] {
  const match = html.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    const nodes = Array.isArray(parsed) ? parsed : [parsed];
    const person = nodes.find(
      (node) => Boolean(node) && typeof node === "object" && (node as { "@type"?: unknown })["@type"] === "Person"
    ) as { name?: unknown; alternateName?: unknown } | undefined;
    if (!person) return [];
    const raw = [person.name, ...(Array.isArray(person.alternateName) ? person.alternateName : [person.alternateName])];
    const names: string[] = [];
    const seen = new Set<string>();
    for (const value of raw) {
      if (typeof value !== "string") continue;
      const name = decodeHtmlEntities(value).replace(/\s+/g, " ").trim();
      const key = actressAliasKey(name);
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
    return names;
  } catch {
    return [];
  }
}

function idolBaseSlugCandidates(name: string): string[] {
  const base = name.replace(/\([^)]*\)/g, "").replace(/[._]/g, " ").trim();
  const parts = base.split(/\s+/).filter(Boolean);
  const norm = (value: string) =>
    value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  if (parts.length === 1) {
    const single = norm(parts[0]);
    return single ? [single] : [];
  }
  const family = norm(parts[parts.length - 1]);
  const given = norm(parts.slice(0, -1).join(""));
  return Array.from(new Set([`${family}-${given}`, `${given}-${family}`].filter((slug) => slug.length > 1)));
}

// Returns the names on the page; [] means the page was checked and has no
// usable data; null means the lookup failed and can be retried next time.
async function fetchIdolBaseNames(name: string): Promise<string[] | null> {
  let failed = false;
  for (const slug of idolBaseSlugCandidates(name)) {
    try {
      const response = await fetch(`${IDOL_BASE_ACTRESS_URL}/${slug}`, posterRequestOptions({ headers: IDOL_BASE_HEADERS }));
      if (!response.ok) continue;
      const html = await response.text();
      const names = parseIdolBaseNames(html);
      if (names.length === 0) continue;
      if (!names.some((candidate) => isSameActressName(candidate, name))) continue;
      return names;
    } catch {
      failed = true;
    }
  }
  return failed ? null : [];
}

function indexActressAliases(groups: Record<string, string[]>): Map<string, string> {
  const byKey = new Map<string, string>();
  for (const [canonical, aliases] of Object.entries(groups)) {
    const key = actressAliasKey(canonical);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, canonical);
    for (const alias of aliases ?? []) {
      const aliasKey = actressAliasKey(alias);
      if (aliasKey && !byKey.has(aliasKey)) byKey.set(aliasKey, canonical);
    }
  }
  return byKey;
}

// Merge one set of spellings for the same performer into the alias groups.
// `preferredCanonical` is the display name used when no existing group matches.
function mergeActressNames(
  groups: Record<string, string[]>,
  byKey: Map<string, string>,
  preferredCanonical: string,
  rawNames: string[]
): Map<string, string> {
  // Keep every exact spelling (for example both 藍芽水月 and 蓝芽水月) so the
  // renderer's plain lowercase lookup matches the spellings stored in movies.
  const spellingKey = (value: string) => value.trim().replace(/\s+/g, " ").normalize("NFKC").toLowerCase();
  const names = new Map<string, string>();
  for (const raw of [preferredCanonical, ...rawNames]) {
    const name = raw.trim().replace(/\s+/g, " ");
    if (name && spellingKey(name) && !names.has(spellingKey(name))) names.set(spellingKey(name), name);
  }
  if (names.size === 0) return byKey;

  const touched = new Set<string>();
  for (const name of names.values()) {
    const existing = byKey.get(actressAliasKey(name));
    if (existing && existing in groups) touched.add(existing);
  }
  let canonical: string;
  if (preferredCanonical in groups) {
    canonical = preferredCanonical;
  } else if (touched.size > 0) {
    canonical = [...touched].sort((a, b) => (groups[b]?.length ?? 0) - (groups[a]?.length ?? 0) || a.localeCompare(b))[0];
  } else {
    canonical = preferredCanonical;
  }
  const canonicalKey = actressAliasKey(canonical);
  const canonicalSpelling = spellingKey(canonical);

  const aliases = new Map<string, string>();
  const addAlias = (name: string) => {
    const spelling = spellingKey(name);
    if (!spelling || spelling === canonicalSpelling || aliases.has(spelling)) return;
    if (actressAliasKey(name) === canonicalKey) return;
    aliases.set(spelling, name.trim().replace(/\s+/g, " "));
  };
  for (const group of touched) {
    for (const alias of groups[group] ?? []) addAlias(alias);
    if (group !== canonical) {
      addAlias(group);
      delete groups[group];
    }
  }
  for (const name of names.values()) addAlias(name);
  groups[canonical] = [...aliases.values()];
  return indexActressAliases(groups);
}

// Read the other spellings of each performer so the directory merges them
// into one profile. JavDatabase gives the Japanese spelling (its "JP:" line),
// The Idol Base adds Chinese and alternate spellings, and a strict movie-code
// check catches former stage names (for example 愛花あゆみ → Mei Itsukaichi)
// that neither site lists. The result is stored in `actress_name_aliases`.
export async function enrichActressAliases(
  database: DatabaseClient,
  actresses: string[]
): Promise<void> {
  const groups: Record<string, string[]> = {};
  for (const [canonical, aliases] of Object.entries(database.getActressAliases())) {
    groups[canonical] = [...aliases];
  }
  let byKey = indexActressAliases(groups);

  const cleaned: string[] = [];
  const seenInput = new Set<string>();
  const libraryByKey = new Map<string, string[]>();
  for (const raw of actresses) {
    const name = raw.trim().replace(/\s+/g, " ");
    const key = actressAliasKey(name);
    if (!name || !key || seenInput.has(key)) continue;
    seenInput.add(key);
    cleaned.push(name);
    const list = libraryByKey.get(key);
    if (list) list.push(name);
    else libraryByKey.set(key, [name]);
  }
  const cjk = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/;
  const latin = /[a-z]/i;
  const latinNames = cleaned.filter((name) => latin.test(name) && !cjk.test(name)).sort((a, b) => a.localeCompare(b));
  // Add the exact library spellings so the renderer can match them without
  // doing its own traditional/simplified folding.
  const withLibrarySpellings = (names: string[]): string[] =>
    names.flatMap((name) => [name, ...(libraryByKey.get(actressAliasKey(name)) ?? [])]);

  let dirty = false;
  const save = () => {
    if (!dirty) return;
    database.setActressAliases(groups);
    dirty = false;
  };

  // 1. The Idol Base: Japanese, English and Chinese spellings per performer.
  const idolBaseCache = { ...database.getActressIdolBaseNames() };
  let cacheDirty = false;
  let cursor = 0;
  let completed = 0;
  const idolBaseWorker = async () => {
    while (cursor < latinNames.length) {
      const name = latinNames[cursor++];
      if (!(name in idolBaseCache)) {
        const found = await fetchIdolBaseNames(name);
        if (found !== null) {
          idolBaseCache[name] = found;
          cacheDirty = true;
        }
      }
      completed += 1;
      if (completed % 25 === 0) {
        save();
        if (cacheDirty) {
          database.setActressIdolBaseNames(idolBaseCache);
          cacheDirty = false;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, Math.max(1, latinNames.length)) }, () => idolBaseWorker()));

  // A few pages carry another performer's name in their alias list. Do not use
  // a spelling that appears on unrelated pages as a link between profiles;
  // only pages that list each other's main name are treated as the same person.
  interface IdolBasePage {
    name: string;
    names: string[];
    keys: Set<string>;
  }
  const idolPages: IdolBasePage[] = [];
  for (const name of latinNames) {
    const names = idolBaseCache[name];
    if (!names || names.length === 0) continue;
    idolPages.push({ name, names, keys: new Set(names.map(actressAliasKey)) });
  }
  const pageOwners = new Map<string, Set<string>>();
  const pageByMain = new Map<string, IdolBasePage>();
  for (const page of idolPages) {
    const main = actressAliasKey(page.names[0]);
    if (!pageByMain.has(main)) pageByMain.set(main, page);
    for (const key of page.keys) {
      let owners = pageOwners.get(key);
      if (!owners) {
        owners = new Set<string>();
        pageOwners.set(key, owners);
      }
      owners.add(main);
    }
  }
  const sameIdolPerson = (left: IdolBasePage, right: IdolBasePage): boolean =>
    left.keys.has(actressAliasKey(right.names[0])) && right.keys.has(actressAliasKey(left.names[0]));
  for (const page of idolPages) {
    if (page.names.length < 2) continue;
    const main = actressAliasKey(page.names[0]);
    const usable = page.names.filter((candidate) => {
      const owners = pageOwners.get(actressAliasKey(candidate));
      if (!owners || owners.size <= 1) return true;
      for (const otherMain of owners) {
        if (otherMain === main) continue;
        const other = pageByMain.get(otherMain);
        if (!other || !sameIdolPerson(page, other)) return false;
      }
      return true;
    });
    if (usable.length < 2) continue;
    byKey = mergeActressNames(groups, byKey, page.name, withLibrarySpellings(usable));
    dirty = true;
  }

  // 2. JavDatabase: Japanese spelling for Latin names that still have no group.
  const javDatabaseCandidates = latinNames.filter((name) => !byKey.has(actressAliasKey(name)));
  cursor = 0;
  completed = 0;
  const javDatabaseWorker = async () => {
    while (cursor < javDatabaseCandidates.length) {
      const name = javDatabaseCandidates[cursor++];
      const html = await fetchJavDatabaseIdolHtml(name);
      if (html !== null) {
        const names = parseJavDatabaseJapaneseNames(html);
        if (names.length > 0) {
          byKey = mergeActressNames(groups, byKey, name, withLibrarySpellings(names));
        } else if (!(name in groups)) {
          groups[name] = [];
        }
        dirty = true;
      }
      completed += 1;
      if (completed % 25 === 0) save();
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, javDatabaseCandidates.length)) }, () => javDatabaseWorker()));

  // 3. Former stage names (for example 愛花あゆみ → Mei Itsukaichi) that the
  // name sites do not list. The same release code appears with the old and the
  // new name; require a clear match (2+ shared codes, at least half of the
  // name's movies, and at least double the next candidate) against a profile.
  const movies = database.listMovies({ includeGentle: true, includeMissing: true, query: "", limit: Number.MAX_SAFE_INTEGER });
  const codesByKey = new Map<string, Set<string>>();
  for (const movie of movies) {
    if (movie.libraryMode !== "normal") continue;
    const code = (movie.videoId ?? "").trim().toUpperCase();
    if (!code) continue;
    for (const raw of movie.actresses) {
      const key = actressAliasKey(raw);
      if (!key) continue;
      let codes = codesByKey.get(key);
      if (!codes) {
        codes = new Set<string>();
        codesByKey.set(key, codes);
      }
      codes.add(code);
    }
  }
  // Compare against the profile's own canonical spellings only; adding every
  // alias would make ensemble casts look like a tie with other actresses.
  const profileCodes = new Map<string, Set<string>>();
  for (const canonical of Object.keys(groups)) {
    if (!latin.test(canonical) || cjk.test(canonical)) continue;
    const codes = codesByKey.get(actressAliasKey(canonical));
    if (codes && codes.size > 0) profileCodes.set(canonical, codes);
  }
  for (const name of cleaned) {
    if (!cjk.test(name)) continue;
    const key = actressAliasKey(name);
    const existing = byKey.get(key);
    // A name that already sits in a profile with its own movie codes is not
    // relinked; an alias-only shell (for example an old romanized duplicate)
    // is merged into the matched profile below.
    if (existing && profileCodes.has(existing)) continue;
    const codes = codesByKey.get(key);
    if (!codes || codes.size < 2) continue;
    const matches: Array<{ canonical: string; shared: number; fraction: number }> = [];
    for (const [canonical, personCodes] of profileCodes) {
      let shared = 0;
      for (const code of codes) if (personCodes.has(code)) shared += 1;
      if (shared > 0) matches.push({ canonical, shared, fraction: shared / codes.size });
    }
    matches.sort((a, b) => b.shared - a.shared || b.fraction - a.fraction);
    const best = matches[0];
    const second = matches[1];
    if (best && best.shared >= 2 && best.fraction >= 0.5 && (!second || best.shared >= 2 * second.shared)) {
      const extra = existing && existing !== best.canonical ? [existing, ...(groups[existing] ?? [])] : [];
      byKey = mergeActressNames(groups, byKey, best.canonical, withLibrarySpellings([name, ...extra]));
      dirty = true;
    }
  }

  save();
  if (cacheDirty) database.setActressIdolBaseNames(idolBaseCache);
}

export async function enrichActressPhotos(
  database: DatabaseClient,
  actresses: string[]
): Promise<void> {
  for (const actress of actresses) {
    if (!actress.trim()) continue;
    if (database.getActressPhoto(actress)) continue; // already cached
    if (actressPhotoMisses.has(actress.trim().toLowerCase())) continue;
    try {
      const photoUrl = await fetchActressPhotoKeyless(actress);
      if (photoUrl) {
        database.setActressPhoto(actress, photoUrl);
      } else {
        actressPhotoMisses.add(actress.trim().toLowerCase());
      }
    } catch {
      // silently skip — photo fetch is best-effort
    }
  }
}

// Keyless actress-photo chain, mirroring the movie chain's shape:
// javdatabase idol pages, then javbus star pages, then IMDb person
// suggestions — every stop keyless, and a miss at one is not final.
async function fetchActressPhotoKeyless(name: string): Promise<string | null> {
  const javdatabasePhoto = await fetchActressPhotoFromJavDatabase(name);
  if (javdatabasePhoto) {
    return javdatabasePhoto;
  }

  const javbusPhoto = await fetchActressPhotoFromJavBus(name);
  if (javbusPhoto) {
    return javbusPhoto;
  }

  return fetchActressPhotoFromImdb(name);
}

function resolveMetadataStrategyOrder(
  profile: MetadataSourceProfile,
  hasVideoId: boolean
): MetadataSourceKind[] {
  if (profile === "local-only") {
    return [];
  }

  if (profile === "mainstream-first") {
    return hasVideoId ? ["imdb", "tmdb", "javdatabase", "javdb"] : ["imdb", "tmdb"];
  }

  if (hasVideoId) {
    return ["javdatabase", "javdb", "imdb", "tmdb"];
  }

  return ["imdb", "tmdb"];
}

function buildMetadataCacheKey(
  movie: Pick<MovieRecord, "title" | "year" | "sourcePath" | "videoId">,
  settings: MetadataSettings,
  profile: MetadataSourceProfile,
  resolvedVideoId: string | null
): string {
  return [
    profile,
    settings.tmdbNonCommercialUse ? "tmdb-allowed" : "tmdb-blocked",
    settings.tmdbReadAccessToken.trim() || "notmdb",
    settings.language,
    settings.region,
    resolvedVideoId ?? "",
    normalize(movie.title),
    movie.year ?? "",
    path.resolve(movie.sourcePath).toLowerCase()
  ].join("|");
}

// Second keyless actress site: javbus star pages (/star/<name>/). Errors
// degrade to a miss so a blocked site cannot abort the chain, and any page
// that smells like an age-verification interstitial is a miss too — its
// only images are logos, which must never be stored as a headshot.
async function fetchActressPhotoFromJavBus(name: string): Promise<string | null> {
  const slug = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
  try {
    const response = await fetch(`https://www.javbus.com/star/${slug}/`, posterRequestOptions({
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
      }
    }));
    if (!response.ok) {
      return null;
    }
    const html = await response.text();
    if (/Age Verification/i.test(html)) {
      return null;
    }
    const ogMatch = html.match(/property="og:image"\s+content="([^"]+)"/i);
    if (ogMatch?.[1]) {
      return ogMatch[1];
    }
    const photoFrame = html.match(/<img[^>]+class="[^"]*photo-frame[^"]*"[^>]+src="([^"]+)"/i);
    return photoFrame?.[1] ?? null;
  } catch {
    return null;
  }
}

// Third keyless actress site: IMDb person suggestions (nm-prefixed IDs).
// The endpoint fuzzy-matches, so a candidate is accepted only when the name
// agrees — an exact normalized match, or a containment match in the same
// family-name direction. A filmography headshot of the WRONG person is
// worse than no photo.
async function fetchActressPhotoFromImdb(name: string): Promise<string | null> {
  const term = name.trim().toLowerCase();
  if (!term) {
    return null;
  }
  try {
    const response = await fetch(
      `https://v2.sg.media-imdb.com/suggestion/x/${encodeURIComponent(term)}.json`,
      posterRequestOptions({ headers: { Accept: "application/json" } })
    );
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as ImdbSuggestionResponse;
    const normalizedName = normalize(name);
    const candidates = payload.d.filter(
      (entry) =>
        typeof entry.id === "string" &&
        entry.id.startsWith("nm") &&
        entry.i?.imageUrl
    );
    for (const candidate of candidates) {
      const candidateName = normalize(candidate.l);
      if (candidateName === normalizedName) {
        return candidate.i!.imageUrl!;
      }
      const [givenName, ...familyRest] = name.trim().toLowerCase().split(/\s+/);
      const familyName = familyRest[familyRest.length - 1];
      if (
        givenName &&
        familyName &&
        candidate.l.toLowerCase().includes(givenName) &&
        candidate.l.toLowerCase().includes(familyName)
      ) {
        return candidate.i!.imageUrl!;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchActressPhotoFromJavDatabase(name: string): Promise<string | null> {
  const html = await fetchJavDatabaseIdolHtml(name);
  if (!html) return null;

  // Try og:image first (usually a headshot for idol pages)
  const ogMatch = html.match(/property="og:image"\s+content="([^"]+)"/i);
  if (ogMatch?.[1]) return ogMatch[1];

  // Fallback: look for idol image pattern
  const imgMatch = html.match(/<img[^>]+class="[^"]*idol[^"]*"[^>]+src="([^"]+)"/i);
  return imgMatch?.[1] ?? null;
}

// JavDB resolves a release code through its search page; /v/<code> is not a
// valid URL on the live site (it returns Rails 404). Discover the real detail
// slug first, then read the poster/title/actor links from that page.
const JAVDB_BASE_URLS = ["https://javdb.com", "https://www.javdb.com"];
const JAVDB_PAGE_HEADERS: HeadersInit = {
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
};

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:0?39|x27);/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function javdbDetailLinks(html: string, baseUrl: string): string[] {
  const links = new Set<string>();
  for (const match of html.matchAll(/href=["']([^"']*\/v\/[^"'?#]+)(?:\?[^"']*)?["']/gi)) {
    const href = match[1];
    if (!href || /\/v\/(?:index|search)$/i.test(href)) continue;
    try {
      links.add(new URL(href, baseUrl).toString());
    } catch {
      // Ignore malformed hrefs; the search page still has other results.
    }
  }
  return [...links].slice(0, 4);
}

function javdbDetailFields(html: string): { posterUrl: string | null; title: string | null; actresses: string[] } {
  const posterUrl =
    html.match(/<img[^>]+class=["'][^"']*video-cover[^"']*["'][^>]*\bsrc=["']([^"']+)["']/i)?.[1] ??
    html.match(/<img[^>]+src=["']([^"']+)["'][^>]*class=["'][^"']*video-cover[^"']*["']/i)?.[1] ??
    null;
  const title = html.match(/<title>([^<]+)<\/title>/i)?.[1] ?? null;
  const actresses = [...html.matchAll(/href=["']\/actors\/[^"'\/]+["'][^>]*>([^<]+)</gi)]
    .map((match) => decodeHtmlEntities(match[1]).trim())
    .filter(Boolean);
  return { posterUrl, title, actresses };
}

async function fetchJavDbMetadata(videoId: string): Promise<OnlineMovieMetadata | null> {
  for (const candidate of expandVideoIdLookupCandidates(videoId)) {
    const compactCandidate = candidate.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!compactCandidate) continue;

    for (const baseUrl of JAVDB_BASE_URLS) {
      try {
        const searchUrl = `${baseUrl}/search?q=${encodeURIComponent(candidate)}&f=all`;
        const searchResponse = await fetch(searchUrl, posterRequestOptions({ headers: JAVDB_PAGE_HEADERS }));
        if (!searchResponse.ok) continue;
        const searchHtml = await searchResponse.text();
        const detailLinks = javdbDetailLinks(searchHtml, baseUrl);
        if (detailLinks.length === 0) continue;

        for (const detailUrl of detailLinks.slice(0, 3)) {
          const detailResponse = await fetch(detailUrl, posterRequestOptions({ headers: JAVDB_PAGE_HEADERS }));
          if (!detailResponse.ok) continue;
          const detailHtml = await detailResponse.text();
          // Search can return nearby titles; accept only a page that actually
          // carries the requested release code.
          const compactHtml = detailHtml.toUpperCase().replace(/[^A-Z0-9]/g, "");
          if (!compactHtml.includes(compactCandidate)) continue;

          const fields = javdbDetailFields(detailHtml);
          if (!fields.posterUrl) continue;
          return {
            actresses: fields.actresses,
            modelName: candidate.split("-")[0] ?? null,
            posterUrl: fields.posterUrl,
            source: "javdb",
            resolvedTitle: cleanJavDbTitle(decodeHtmlEntities(fields.title ?? ""), candidate),
            videoId: candidate
          };
        }
      } catch (error) {
        reportProviderFailure("javdb", error);
      }
    }
  }

  return null;
}

function compactReleaseCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function pageCarriesCode(html: string, candidate: string): boolean {
  const code = compactReleaseCode(candidate);
  if (!code) return false;
  return html.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(code);
}

interface ThePornDbScene {
  title?: string;
  poster?: string;
  performers?: Array<{ name?: string; parent?: { name?: string } }>;
  site?: { name?: string };
}

// Javmenu serves the detail page directly at /<CODE> and exposes og:image /
// og:title plus /actor/<token> links.
async function fetchJavMenuMetadata(videoId: string): Promise<OnlineMovieMetadata | null> {
  for (const candidate of expandVideoIdLookupCandidates(videoId)) {
    const url = `https://javmenu.com/${encodeURIComponent(candidate)}`;
    try {
      const response = await fetch(url, posterRequestOptions({ headers: JAVDB_PAGE_HEADERS }));
      if (!response.ok) continue;
      const html = await response.text();
      if (!pageCarriesCode(html, candidate)) continue;
      const posterUrl = html.match(/property=["']og:image["']\s+content=["']([^"']+)["']/i)?.[1] ?? null;
      if (!posterUrl) continue;
      const title =
        html.match(/property=["']og:title["']\s+content=["']([^"']+)["']/i)?.[1] ??
        html.match(/<title>([^<]+)<\/title>/i)?.[1] ??
        null;
      const actresses = [...html.matchAll(/href=["'](?:https?:\/\/javmenu\.com)?\/actor\/[^"'\/]+["'][^>]*>([^<]+)</gi)]
        .map((match) => decodeHtmlEntities(match[1]).trim())
        .filter(Boolean);
      return {
        actresses,
        modelName: candidate.split("-")[0] ?? null,
        posterUrl,
        source: "javmenu",
        resolvedTitle: cleanJavDbTitle(decodeHtmlEntities(title ?? ""), candidate),
        videoId: candidate
      };
    } catch (error) {
      reportProviderFailure("javmenu", error);
    }
  }
  return null;
}

// AV-Wiki is code-addressable at /<lowercase-code>/ but publishes its cover as
// a DMM image rather than og:image.
async function fetchAvWikiMetadata(videoId: string): Promise<OnlineMovieMetadata | null> {
  for (const candidate of expandVideoIdLookupCandidates(videoId)) {
    const lower = candidate.toLowerCase();
    for (const slug of [...new Set([lower, lower.replace(/[^a-z0-9]+/g, "")])]) {
      try {
        const response = await fetch(`https://av-wiki.net/${slug}/`, posterRequestOptions({ headers: JAVDB_PAGE_HEADERS }));
        if (!response.ok) continue;
        const html = await response.text();
        if (!pageCarriesCode(html, candidate)) continue;

        const imageUrls = [...html.matchAll(/<img[^>]+>/gi)].flatMap((match) => {
          const tag = match[0];
          return [
            tag.match(/\bsrc=["']([^"']+)["']/i)?.[1],
            tag.match(/\bdata-src=["']([^"']+)["']/i)?.[1]
          ].filter((value): value is string => Boolean(value));
        });
        const dmmImages = imageUrls.filter((url) => /dmm\.co\.jp\/.*(?:pl|ps)\.jpg/i.test(url));
        const posterUrl = dmmImages.find((url) => /pl\.jpg/i.test(url)) ?? dmmImages[0] ?? null;
        if (!posterUrl) continue;
        const title =
          html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1].replace(/<[^>]+>/g, "") ??
          html.match(/<title>([^<]+)<\/title>/i)?.[1] ??
          null;
        const actresses = [...html.matchAll(/href=["'](?:https?:\/\/av-wiki\.net)?\/av-actress\/[^"'\/]+["'][^>]*>([^<]+)</gi)]
          .map((match) => decodeHtmlEntities(match[1]).trim())
          .filter(Boolean);
        const resolvedTitle = cleanJavDbTitle(decodeHtmlEntities(title ?? ""), candidate)
          ?.replace(/\s*[|｜]\s*AV女優.*$/i, "")
          .trim();
        return {
          actresses,
          modelName: candidate.split("-")[0] ?? null,
          posterUrl,
          source: "avwiki",
          resolvedTitle: resolvedTitle || undefined,
          videoId: candidate
        };
      } catch (error) {
        reportProviderFailure("avwiki", error);
      }
    }
  }
  return null;
}

// Javmodel needs a search pass; detail pages live at /hd/<token>/.
async function fetchJavModelMetadata(videoId: string): Promise<OnlineMovieMetadata | null> {
  for (const candidate of expandVideoIdLookupCandidates(videoId)) {
    try {
      const searchUrl = `https://javmodel.com/jav/search.html?q=${encodeURIComponent(candidate)}`;
      const searchResponse = await fetch(searchUrl, posterRequestOptions({ headers: JAVDB_PAGE_HEADERS }));
      if (!searchResponse.ok) continue;
      const searchHtml = await searchResponse.text();
      const detailUrls = [...new Set(
        [...searchHtml.matchAll(/href=["']([^"']*\/hd\/[^"'\/]+\/)[^"']*["']/gi)].map((match) =>
          new URL(match[1], "https://javmodel.com").toString()
        )
      )].slice(0, 5);

      for (const detailUrl of detailUrls) {
        const detailResponse = await fetch(detailUrl, posterRequestOptions({ headers: JAVDB_PAGE_HEADERS }));
        if (!detailResponse.ok) continue;
        const html = await detailResponse.text();
        if (!pageCarriesCode(html, candidate)) continue;
        const posterUrl =
          html.match(/property=["']og:image["']\s+content=["']([^"']+)["']/i)?.[1] ??
          html.match(/<img[^>]+class=["'][^"']*veryclear[^"']*["'][^>]*\bsrc=["']([^"']+)["']/i)?.[1] ??
          null;
        if (!posterUrl) continue;
        const title =
          html.match(/property=["']og:title["']\s+content=["']([^"']+)["']/i)?.[1] ??
          html.match(/<title>([^<]+)<\/title>/i)?.[1] ??
          html.match(/<img[^>]+class=["'][^"']*veryclear[^"']*["'][^>]*\balt=["']([^"']+)["']/i)?.[1] ??
          null;
        return {
          actresses: [],
          modelName: candidate.split("-")[0] ?? null,
          posterUrl,
          source: "javmodel",
          resolvedTitle: cleanJavDbTitle(decodeHtmlEntities(title ?? ""), candidate),
          videoId: candidate
        };
      }
    } catch (error) {
      reportProviderFailure("javmodel", error);
    }
  }
  return null;
}

// ThePornDB is key-gated; without a token the provider is simply skipped.
async function fetchThePornDbMetadata(
  videoId: string,
  settings?: MetadataSettings
): Promise<OnlineMovieMetadata | null> {
  const token = settings?.theporndbApiKey?.trim();
  if (!token) return null;
  for (const candidate of expandVideoIdLookupCandidates(videoId)) {
    try {
      const response = await fetch(
        `https://api.theporndb.net/api/v1/scenes?parse=${encodeURIComponent(candidate)}&limit=5`,
        posterRequestOptions({
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
            "User-Agent": "MediaLibrary-Plus"
          }
        })
      );
      if (!response.ok) continue;
      const payload = (await response.json()) as { data?: ThePornDbScene[] | ThePornDbScene };
      const scenes = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];
      for (const scene of scenes) {
        if (!scene.poster) continue;
        const actresses = (scene.performers ?? [])
          .map((performer) => performer.name ?? performer.parent?.name ?? "")
          .filter(Boolean);
        return {
          actresses,
          modelName: scene.site?.name ?? candidate.split("-")[0] ?? null,
          posterUrl: scene.poster,
          source: "theporndb",
          resolvedTitle: cleanJavDbTitle(scene.title ?? "", candidate),
          videoId: candidate
        };
      }
    } catch (error) {
      reportProviderFailure("theporndb", error);
    }
  }
  return null;
}

// Second keyless video-ID site (javdatabase misses are not final). Same
// og:image contract; errors are swallowed as a miss so a blocked or
// rate-limited site degrades to "no result" instead of aborting the chain.
async function fetchJavBusMetadata(videoId: string): Promise<OnlineMovieMetadata | null> {
  const slug = videoId.toLowerCase();
  try {
    const response = await fetch(`https://www.javbus.com/${slug}/`, posterRequestOptions({
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
      }
    }));
    if (!response.ok) {
      return null;
    }
    const html = await response.text();
    const posterMatch = html.match(/property="og:image"\s+content="([^"]+)"/i);
    const titleMatch = html.match(/property="og:title"\s+content="([^"]+)"/i) ?? html.match(/<title>([^<]+)<\/title>/i);
    return {
      actresses: [],
      modelName: videoId.split("-")[0] ?? null,
      posterUrl: posterMatch?.[1] ?? null,
      source: "javbus",
      resolvedTitle: cleanJavDbTitle(titleMatch?.[1] ?? "", videoId),
      videoId
    };
  } catch (error) {
    reportProviderFailure("javbus", error);
    return null;
  }
}

// Keyless title-based source (IMDb's public suggestion endpoint): fills
// the no-video-ID gap with real poster art from Amazon's CDN. A result is
// accepted only when its title or release year agrees with the movie, and
// a title-type match is preferred so a TV series never poses as the film.
async function fetchImdbMovieMetadata(
  movie: Pick<MovieRecord, "title" | "year" | "sourcePath" | "videoId">,
  options?: {
    onProgress?: (progress: ScanProgress) => void;
    progress?: ScanProgress;
  }
): Promise<OnlineMovieMetadata | null> {
  const term = movie.title.trim();
  if (!term) {
    return null;
  }

  options?.onProgress?.({
    ...(options.progress ?? createFallbackProgress(movie.sourcePath)),
    message: `Fetching keyless title poster for ${movie.title}`
  });

  let payload: ImdbSuggestionResponse;
  try {
    const response = await fetch(
      `https://v2.sg.media-imdb.com/suggestion/x/${encodeURIComponent(term.toLowerCase())}.json`,
      posterRequestOptions({ headers: { Accept: "application/json" } })
    );
    if (!response.ok) {
      return null;
    }
    payload = (await response.json()) as ImdbSuggestionResponse;
  } catch (error) {
    reportProviderFailure("imdb", error);
    return null;
  }

  const candidates = payload.d.filter((result) => result.i?.imageUrl);
  if (candidates.length === 0) {
    return null;
  }

  const movieTitle = normalize(movie.title);
  let best: { result: (typeof candidates)[number]; score: number } | null = null;
  for (const result of candidates) {
    const candidateTitle = normalize(result.l);
    // Relevance gate: the candidate must agree on the title OR the release
    // year before anything else counts — without this, the title-type
    // tiebreaker below could alone promote a completely unrelated film.
    const titleAgrees =
      candidateTitle === movieTitle ||
      (movieTitle.length > 0 &&
        (candidateTitle.includes(movieTitle) || movieTitle.includes(candidateTitle)));
    const yearAgrees = Boolean(movie.year && result.y === movie.year);
    if (!titleAgrees && !yearAgrees) {
      continue;
    }

    let score = 0;
    if (candidateTitle === movieTitle) {
      score += 1000;
    } else {
      score += 250;
    }
    // Tiebreaker among agreeing candidates only: prefer the film over a
    // same-titled TV series.
    if (result.qid === "movie") {
      score += 300;
    }
    if (yearAgrees) {
      score += 400;
    }
    if (!best || score > best.score) {
      best = { result, score };
    }
  }

  if (!best) {
    return null;
  }

  return {
    actresses: [],
    modelName: null,
    posterUrl: best.result.i!.imageUrl!,
    source: "imdb",
    resolvedTitle: best.result.l,
    videoId: movie.videoId ?? null
  };
}

export async function fetchJavDatabaseMetadata(
  videoId: string,
  signal?: AbortSignal
): Promise<OnlineMovieMetadata | null> {
  const slug = encodeURIComponent(videoId.toLowerCase());
  const response = await fetch(`https://www.javdatabase.com/movies/${slug}/`, posterRequestOptions({
    signal,
    headers: {
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    }
  }));

  if (!response.ok) {
    return null;
  }

  const html = await response.text();
  const posterMatch = html.match(/property="og:image"\s+content="([^"]+)"/i);
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const actresses = parseActressesFromDocumentTitle(
    titleMatch?.[1] ?? "",
    videoId
  );

  return {
    actresses,
    modelName: videoId.split("-")[0] ?? null,
    posterUrl: posterMatch?.[1] ?? null,
    source: "javdatabase",
    pageTitle: titleMatch?.[1],
    resolvedTitle: cleanJavDatabaseTitle(titleMatch?.[1] ?? "", videoId),
    videoId
  };
}

function parseActressesFromDocumentTitle(
  documentTitle: string,
  videoId: string
): string[] {
  if (!documentTitle) {
    return [];
  }

  const cleanedTitle = documentTitle
    .replace(/\s*-\s*JAV Database\s*$/i, "")
    .trim();
  const segments = cleanedTitle.split(/\s+-\s+/);
  if (segments.length < 2) {
    return [];
  }

  const actressSegment =
    segments[0].toUpperCase() === videoId.toUpperCase()
      ? segments[1]
      : segments[0].toUpperCase().includes(videoId.toUpperCase())
        ? segments[segments.length - 1]
        : segments[1];

  return actressSegment
    .split(",")
    .map((actress) => actress.trim())
    .filter(Boolean)
    .filter((actress) => !/jav database/i.test(actress));
}

/** Extract a clean movie title from a JAVDatabase <title> tag.
 *  Page titles look like: "IPX-787 Actress Name - JAV Database"
 *  or "Actress Name - IPX-787 - JAV Database". We strip the site
 *  branding, the video ID, and the actress names to isolate the
 *  descriptive title segment. If no descriptive segment is found
 *  (some pages only have ID + actress), returns the video ID as
 *  the title fallback. */
function cleanJavDatabaseTitle(documentTitle: string, videoId: string): string | undefined {
  if (!documentTitle) return undefined;

  const withoutSite = documentTitle
    .replace(/\s*-\s*JAV Database\s*$/i, "")
    .replace(/\s*\|\s*JAV Database\s*$/i, "")
    .trim();

  const segments = withoutSite.split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) return undefined;

  // Remove segments that are just the video ID or just actress names
  const idUpper = videoId.toUpperCase();
  const filtered = segments.filter(
    (seg) =>
      seg.toUpperCase() !== idUpper &&
      !/^[\w\s,]+$/.test(seg) // skip pure-name segments (no descriptive words)
  );

  // If we have descriptive segments left, use the first one
  if (filtered.length > 0) return filtered[0];

  // Fallback: if only ID + actress segments, construct "ID Actress" as title
  const nonIdSegments = segments.filter((seg) => seg.toUpperCase() !== idUpper);
  if (nonIdSegments.length > 0) {
    return `${videoId} ${nonIdSegments.join(" ")}`;
  }

  return videoId || undefined;
}

/** Clean a JavDB page title into a movie title.
 *  JavDB og:title / <title> typically looks like "IPX-787 - Title" or
 *  "JavDB - IPX-787 - Title". Strip the site name and video ID prefix. */
function cleanJavDbTitle(documentTitle: string, videoId: string): string | undefined {
  if (!documentTitle) return undefined;

  let cleaned = documentTitle
    .replace(/^JavDB\s*[-|]\s*/i, "")
    .replace(/\s*[|｜-]\s*JavDB\b.*$/i, "")
    .replace(/\s*[-|]\s*JavDB\s*$/i, "")
    .trim();

  const idUpper = videoId.toUpperCase();
  cleaned = cleaned.replace(new RegExp(`\\b${idUpper.replace(/-/g, "[- ]?")}\\b`, "i"), "").trim();

  // Remove leading/trailing separators left after ID removal
  cleaned = cleaned.replace(/^[-|:\s]+/, "").replace(/[-|:\s]+$/, "").trim();

  if (cleaned.length < 2) return undefined;
  return cleaned;
}

function normalize(value: string): string {
  // Fold accents so a European title matches its ASCII filename spelling:
  // `Amélie` and `Amelie` must compare equal for the IMDb / TMDB check.
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function createFallbackProgress(currentFile: string): ScanProgress {
  return {
    stage: "processing",
    mode: "all",
    currentRoot: null,
    currentFile,
    processedFiles: 0,
    totalFiles: 0,
    imported: 0,
    skipped: 0,
    message: "Preparing poster"
  };
}
