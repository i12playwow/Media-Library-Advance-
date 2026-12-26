const EXCLUDED_PREFIXES = new Set([
  "AAC",
  "AC3",
  "AMZN",
  "ATMOS",
  "BLURAY",
  "DDP",
  "DISC",
  "DTS",
  "DVDRIP",
  "HDR",
  "HEVC",
  "REMUX",
  "UHD",
  "WEB",
  "WEBRIP",
  // Container / codec / resolution tokens that otherwise look like studio prefixes.
  "AVC",
  "H264",
  "H265",
  "X264",
  "X265",
  "MP4",
  "MKV",
  "AV1",
  "PART",
  // European / mainstream release language and source tokens.
  "BDRIP",
  "BRRIP",
  "HDRIP",
  "HDTV",
  "WEBDL",
  "XVID",
  "DIVX",
  "DTSHD",
  "TRUEHD",
  "FLAC",
  "EAC3",
  "MULTI",
  "SUBBED",
  "DUBBED",
  "VOSTFR",
  "TRUEFRENCH",
  "SUBFRENCH",
  "FRENCH",
  "GERMAN",
  "SPANISH",
  "ITALIAN",
  "PORTUGUESE",
  "DUTCH",
  "SWEDISH",
  "DANISH",
  "NORWEGIAN",
  "FINNISH",
  "POLISH",
  "RUSSIAN",
  "EUROPEAN",
  "EXTENDED",
  "UNRATED",
  "PROPER",
  "REPACK"
]);

/** Quality / source / language tags that mark a mainstream release filename. */
const RELEASE_TAG_PATTERN =
  /(?:^|[^A-Z0-9])(?:2160P|1080P|720P|480P|4K|BLURAY|BDRIP|BRRIP|WEBRIP|WEB[ -]?DL|HDTV|DVDRIP|HDRIP|X264|X265|H264|H265|HEVC|AVC|REMUX|XVID|DIVX|AAC|AC3|EAC3|DTS|DDP|TRUEHD|ATMOS|HDR10?|10BIT|MULTI|VOSTFR|TRUEFRENCH|SUBFRENCH|FRENCH|GERMAN|SPANISH|ITALIAN|PORTUGUESE|DUTCH|SWEDISH|DANISH|NORWEGIAN|FINNISH|POLISH|RUSSIAN|EUROPEAN)(?=$|[^A-Z0-9])/;

const EXCLUDED_STRICT_PREFIXES = new Set([
  "BEST",
  "CLIP",
  "CUT",
  "FEATURE",
  "FULL",
  "HD",
  "MOVIE",
  "OFFICIAL",
  "OF",
  "PREVIEW",
  "SPECIAL",
  "SAMPLE",
  "TEASER",
  "TRAILER",
  "VIDEO"
]);

/**
 * Release-site watermarks that leak into filenames, e.g.
 * `hhd800.com@SNIS-123` or `supjav.com@586HNHU-0217-UB`.
 *
 * These must be stripped BEFORE any ID matching. Otherwise `hhd800.com@SNIS-123`
 * yields `HHD-800` (the hostname) instead of the real code `SNIS-123`.
 */
const SITE_PREFIX_PATTERN =
  /^[A-Z0-9][A-Z0-9-]*\.(?:COM|NET|ORG|CC|TV|XYZ|ME|INFO|CO|IO|LA|VIP|CN|TO|IN|WS|SU|SITE|LINK|ONLINE|BIZ|APP)(?:\.[A-Z]{2,3})?@/;

/**
 * Trailing release markers that decorate a code without changing its identity.
 * `SSIS-001-C` and `300MIUM-1123-UBW` should not spawn extra lookups for the
 * decorated form; the base code is the real identifier.
 */
const DECORATION_SUFFIX_PATTERN =
  /^(?:U|UB|UBW|UC|CH|C|A|B|K|HD|FHD|UNCENSORED|LEAK|LEAKED)$/;

function normalizeForMatching(value: string): string {
  return value
    .toUpperCase()
    .replace(SITE_PREFIX_PATTERN, " ")
    .replace(/[._]+/g, " ")
    .replace(/[()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCandidate(candidate: string): string {
  return candidate
    .toUpperCase()
    .replace(/[_\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function isExcludedPrefix(prefix: string): boolean {
  return EXCLUDED_PREFIXES.has(prefix) || EXCLUDED_STRICT_PREFIXES.has(prefix);
}

/**
 * Rejects tokens whose leading letters look plausible but are actually
 * encoding noise once digits are stripped (`1080P`, `X265`).
 */
function isPlausibleCodePrefix(prefix: string): boolean {
  if (!prefix) return false;
  // A real studio prefix always contains at least one letter. It may still
  // START with digits (`300MIUM`, `390JAC`, `702NSBB`), which is common for
  // uncensored studios, so a leading-digit check would be wrong here.
  if (!/[A-Z]/.test(prefix)) return false;
  if (isExcludedPrefix(prefix)) return false;
  return true;
}

interface CandidateSink {
  add: (candidate: string | null) => void;
}

function createSink(target: string[], seen: Set<string>): CandidateSink {
  return {
    add(candidate: string | null) {
      if (!candidate) return;
      const normalizedCandidate = normalizeCandidate(candidate);
      if (!normalizedCandidate) return;

      const prefix = normalizedCandidate.split("-")[0];
      if (!isPlausibleCodePrefix(prefix)) return;
      if (seen.has(normalizedCandidate)) return;

      seen.add(normalizedCandidate);
      target.push(normalizedCandidate);
    }
  };
}

/**
 * Collects ID candidates in priority order (most specific first).
 *
 * Handles the shapes that actually appear in real libraries:
 *  - `ABP-123`, `SSIS-001`          classic studio codes
 *  - `T28-596`, `T-38004`           digit-bearing / single-letter prefixes
 *  - `300MIUM-1483`, `390JAC-178`   numeric-first studio prefixes
 *  - `702NSBB-001`                  3 digits + 4 letters
 *  - `586HNHU-0217-UB`              numeric-first with decoration suffix
 *  - `MTVQ7-EP1-1`                  Chinese / Taiwanese episodic codes
 *  - `FC2-PPV-1234567`              FC2
 *  - `CARIB-123456-001`             Caribbeancom long form
 */
function collectCandidates(value: string, strict: boolean): string[] {
  const normalized = normalizeForMatching(value);
  const matches: string[] = [];
  const seen = new Set<string>();
  const sink = createSink(matches, seen);

  // --- FC2 ---------------------------------------------------------------
  const fc2Match = normalized.match(/\bFC2[- ]?PPV[- ]?(\d{3,8})\b/);
  if (fc2Match) {
    sink.add(`FC2-PPV-${fc2Match[1]}`);
  }

  // --- Chinese / Taiwanese episodic codes: MTVQ7-EP1-1 -------------------
  // Separate pass because `EP` is alphabetic, which the numeric passes reject.
  for (const match of normalized.matchAll(
    /\b([A-Z]{2,6}\d{1,3})-(EP\d{1,3})(?:-(\d{1,3}))?\b/g
  )) {
    const [, studio, episode, part] = match;
    if (part) sink.add(`${studio}-${episode}-${part}`);
    sink.add(`${studio}-${episode}`);
  }

  // --- Numeric-first studio prefixes: 300MIUM-1483, 390JAC-178 ----------
  // Runs before the classic pattern; otherwise `300MIUM-1483` degrades to
  // `MIUM-1483` and `390JAC-178` to `JAC-178`.
  for (const match of normalized.matchAll(
    /\b(\d{2,4})([A-Z]{2,6})[- ](\d{3,5})(?:[- ]([A-Z]{1,4}))?\b/g
  )) {
    const [, digits, letters, number, suffix] = match;
    const base = `${digits}${letters}-${number}`;
    sink.add(base);
    if (suffix && !DECORATION_SUFFIX_PATTERN.test(suffix)) {
      sink.add(`${base}-${suffix}`);
    }
  }

  // --- Single-letter prefixes: T-38004 ----------------------------------
  for (const match of normalized.matchAll(
    /\b([A-Z])[- ](\d{4,6})(?:[- ]([A-Z]{1,4}))?\b/g
  )) {
    const [, letter, number] = match;
    sink.add(`${letter}-${number}`);
  }

  // --- Digit-bearing prefixes: T28-596, 702NSBB-001 ---------------------
  for (const match of normalized.matchAll(
    /\b([A-Z]{1,6}\d{1,4}[A-Z]{0,4})[- ](\d{2,7})(?:[- ]([A-Z]{1,4}))?\b/g
  )) {
    const [, prefix, number, suffix] = match;
    const base = `${prefix}-${number}`;
    sink.add(base);
    if (suffix && !DECORATION_SUFFIX_PATTERN.test(suffix)) {
      sink.add(`${base}-${suffix}`);
    }
  }

  // --- Caribbeancom long form: CARIB-123456-001 -------------------------
  for (const match of normalized.matchAll(
    /\b([A-Z]{2,10})[- ](\d{6})[- ](\d{3})\b/g
  )) {
    sink.add(`${match[1]}-${match[2]}`);
    sink.add(`${match[1]}-${match[2]}-${match[3]}`);
  }

  // --- Classic studio codes: ABP-123, WAAA-1403 -------------------------
  // Last resort because it is the loosest. In `strict` mode a hyphen and 3+
  // digits are required so bare words in a title are never promoted to codes.
  const classicPattern = strict
    ? /\b([A-Z]{2,10})[- ](\d{3,7})(?:[- ]([A-Z]{1,4}))?\b/g
    : /\b([A-Z]{2,10})[- ]?(\d{2,7})(?:[- ]?([A-Z]{1,4}))?\b/g;

  for (const match of normalized.matchAll(classicPattern)) {
    const [, prefix, digits, suffix] = match;
    // In a release name, a spaced number is part of the title or the release
    // year (`Amelie 2001 1080p`, `Apollo 13 1995 1080p`), not a code. A
    // hyphenated code next to a release tag (`SSIS-123 2020 1080p`) stays.
    const digitsIndex = match[0].indexOf(digits, prefix.length);
    const separator = match[0][digitsIndex - 1] ?? "";
    if (
      !strict &&
      separator === " " &&
      (/^(?:19|20)\d{2}$/.test(digits) || RELEASE_TAG_PATTERN.test(normalized))
    ) {
      continue;
    }
    const base = `${prefix}-${digits}`;
    sink.add(base);
    if (suffix && !DECORATION_SUFFIX_PATTERN.test(suffix)) {
      sink.add(`${base}-${suffix}`);
    }
  }

  return matches;
}

export function extractVideoId(value: string): string | null {
  return extractVideoIdCandidates(value)[0] ?? null;
}

export function extractVideoIdCandidates(value: string): string[] {
  return collectCandidates(value, false);
}

export function extractStrictJavVideoIdCandidates(value: string): string[] {
  return collectCandidates(value, true);
}

/**
 * Resolves an ID from a full file path.
 *
 * Many libraries store opaque filenames (`001011`, `Warmup Page`) inside a
 * folder that carries the real code (`snos-382-uncensored-leak`). Checking the
 * parent folder recovers those, and in a real 10k-movie library that is by far
 * the largest source of unidentified files.
 */
export function extractVideoIdFromPath(filePath: string): string | null {
  if (!filePath) return null;

  const segments = filePath.split(/[\\/]+/).filter(Boolean);
  if (segments.length === 0) return null;

  const fileName = segments[segments.length - 1] ?? "";
  const stem = fileName.replace(/\.[^.]+$/, "");

  const fromStem = extractVideoId(stem);
  if (fromStem) return fromStem;

  // Folder names are noisier than filenames (temp dirs, `import-test-a1B2c3`),
  // so match them strictly. Otherwise a random token like `qWIR85` becomes the
  // bogus code `QWIR-85`.
  for (let depth = 1; depth <= 2; depth += 1) {
    const index = segments.length - 1 - depth;
    if (index < 0) break;
    const candidate = extractStrictVideoId(segments[index]);
    if (candidate) return candidate;
  }

  return null;
}

/**
 * Strict single-shot extraction for noisy text such as a folder or title.
 * Requires an explicit hyphen separator, which is what real release codes use;
 * the loose form stays available for filenames via `extractVideoId`.
 */
function extractStrictVideoId(value: string): string | null {
  const normalized = normalizeForMatching(value);
  if (!normalized) return null;

  // Explicit hyphen forms only: ABP-123, 300MIUM-1483, T28-596, T-38004.
  const hyphenated =
    /\b(?:\d{2,4}[A-Z]{2,6}|[A-Z]{1,6}\d{1,4}[A-Z]{0,4}|[A-Z]{2,10})-[A-Z]?\d{2,7}\b/;
  const match = normalized.match(hyphenated);
  if (!match) return null;

  const candidates = extractVideoIdCandidates(match[0]);
  return candidates[0] ?? null;
}

export function expandVideoIdLookupCandidates(videoId: string): string[] {
  const normalized = normalizeCandidate(videoId);

  const candidates = [normalized];
  const baseCandidate = normalized.replace(/-[A-Z]{1,4}$/, "");
  if (baseCandidate !== normalized) {
    candidates.push(baseCandidate);
  }

  return Array.from(new Set(candidates));
}
