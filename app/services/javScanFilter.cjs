'use strict';
// Filename-based identification only; never opens, renames or deletes a video.
const EXCLUDED = new Set([
  'VIDEO','MOVIE','SAMPLE','TRAILER','PREVIEW','CLIP','FULL','HD','HEVC','H264','H265',
  'X264','X265','AVC','AAC','DTS','DDP','HDR','WEB','BLURAY','REMUX','AMZN','DISC','PART',
  'MP4','MKV','AV1','UHD','WEBRIP','DVDRIP','ATMOS','AC3',
  // European / mainstream release language and source tokens.
  'BDRIP','BRRIP','HDRIP','HDTV','WEBRIP','WEBDL','XVID','DIVX','DTSHD','TRUEHD','FLAC','EAC3',
  'MULTI','SUBBED','DUBBED','VOSTFR','TRUEFRENCH','SUBFRENCH','FRENCH','GERMAN',
  'SPANISH','ITALIAN','PORTUGUESE','DUTCH','SWEDISH','DANISH','NORWEGIAN',
  'FINNISH','POLISH','RUSSIAN','EUROPEAN','COMPLETE','EXTENDED','UNRATED','PROPER','REPACK'
]);

// Quality / source / codec tokens that mark a mainstream (European) release name.
const RELEASE_TAG = /(?:^|[^A-Z0-9])(?:2160P|1080P|720P|480P|4K|BLURAY|BDRIP|BRRIP|WEBRIP|WEB[ -]?DL|HDTV|DVDRIP|HDRIP|X264|X265|H264|H265|HEVC|AVC|REMUX|XVID|DIVX|AAC|AC3|EAC3|DTS|DDP|TRUEHD|ATMOS|HDR10?|10BIT|MULTI|VOSTFR|TRUEFRENCH|SUBFRENCH|FRENCH|GERMAN|SPANISH|ITALIAN|PORTUGUESE|DUTCH|SWEDISH|DANISH|NORWEGIAN|FINNISH|POLISH|RUSSIAN|EUROPEAN)(?=$|[^A-Z0-9])/;

// Release-site watermarks, e.g. `hhd800.com@SNIS-123` / `supjav.com@586HNHU-0217-UB`.
const SITE_PREFIX = /^[A-Z0-9][A-Z0-9-]*\.(?:COM|NET|ORG|CC|TV|XYZ|ME|INFO|CO|IO|LA|VIP|CN|TO|IN|WS|SU|SITE|LINK|ONLINE|BIZ|APP)(?:\.[A-Z]{2,3})?@/;

function clean(value) {
  return String(value)
    .toUpperCase()
    .replace(SITE_PREFIX, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/[()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * True when the text carries something that looks like a real release code.
 * Mirrors the shapes accepted by shared/videoId.ts so the import gate and the
 * identifier never disagree: a file must not be imported and then be
 * unidentifiable, nor be skipped while a valid code sits in its name.
 */
function hasJavCode(value) {
  const text = clean(value);

  // FC2
  if (/\bFC2[ -]*(?:PPV[ -]*)?\d{5,8}\b/.test(text)) return true;

  // Chinese / Taiwanese episodic codes: MTVQ7-EP1-1, MTVQ7-EP1
  if (/\b[A-Z]{2,6}\d{1,3}-EP\d{1,3}(?:-\d{1,3})?\b/.test(text)) return true;

  // Numeric-first studio prefixes: 300MIUM-1483, 390JAC-178-UBW
  for (const match of text.matchAll(/(?:^|[^A-Z0-9])(\d{2,4}[A-Z]{2,6})[- ](\d{3,5})(?=$|[^A-Z0-9])/g)) {
    if (!EXCLUDED.has(match[1])) return true;
  }

  // Single-letter prefix: T-38004
  if (/(?:^|[^A-Z0-9])[A-Z][- ]\d{4,6}(?:$|[^A-Z0-9])/.test(text)) return true;

  // Digit-bearing prefixes: T28-596, 702NSBB-001
  for (const match of text.matchAll(/(?:^|[^A-Z0-9])([A-Z]{1,6}\d{1,4}[A-Z]{0,4})[- ](\d{2,7})(?=$|[^A-Z0-9])/g)) {
    if (!EXCLUDED.has(match[1])) return true;
  }

  // Caribbeancom long form: CARIB-123456-001
  if (/(?:^|[^A-Z0-9])[A-Z]{2,10}[- ]\d{6}[- ]\d{3}(?:$|[^A-Z0-9])/.test(text)) return true;

  // Standalone numeric codes (FC2 without the prefix): 123456_123, 123456-01
  if (/(?:^|[^A-Z0-9])\d{6}[- ]\d{2,4}(?:$|[^A-Z0-9])/.test(text)) return true;

  // Classic studio codes: ABP-123, WAAA-1403, MD-0123, SWAG-1234.
  // Capped at 6 letters so ordinary words like HOLIDAY (7) don't match;
  // longer Caribbeancom prefixes are handled by their own pattern above.
  for (const match of text.matchAll(/(?:^|[^A-Z0-9])([A-Z]{2,6})([- ]?)(\d{3,7})(?=$|[^A-Z0-9])/g)) {
    if (EXCLUDED.has(match[1])) continue;
    // In a release name, a spaced number is part of the title
    // (`Apollo 13`, `The 100`), not a studio code.
    if (match[2] === ' ' && /^(?:19|20)\d{2}$/.test(match[3])) continue;
    if (match[2] === ' ' && RELEASE_TAG.test(text)) continue;
    return true;
  }

  return false;
}

/**
 * True when text looks like a mainstream / European film release name:
 * a title, a year, and at least one quality/source/language tag.
 * `Holiday 2026` is rejected because it has no release tag; it is just a
 * plain video name, not a scene release.
 */
function hasEuropeanMoviePattern(value) {
  const text = clean(value);
  const yearMatches = Array.from(text.matchAll(/\b(19\d{2}|20\d{2})\b/g));
  if (yearMatches.length === 0 || !RELEASE_TAG.test(text)) return false;
  // Use the last year: a title can start with a year (`1917 2019 1080p`).
  const yearMatch = yearMatches[yearMatches.length - 1];
  const titleBefore = text.slice(0, yearMatch.index).replace(/[^A-Z0-9]+/g, '');
  return titleBefore.length >= 2;
}

/** True for `Title (2001)` / `Title [2001]` names with text before the year. */
function hasParenthesizedYear(value) {
  const text = String(value).toUpperCase();
  const match = text.match(/^(.*?)[\s._-]*[\(\[]\s*(19\d{2}|20\d{2})\s*[\)\]]/);
  return Boolean(match && match[1].replace(/[^A-Z0-9]/g, '').length >= 2);
}

function isEuropeanMoviePath(file) {
  const segments = String(file).split(/[\\/]/);
  const filename = (segments.pop() || '').replace(/\.[^.]+$/, '');
  const folder = segments.pop() || '';
  return (
    hasEuropeanMoviePattern(filename) ||
    hasParenthesizedYear(filename) ||
    hasEuropeanMoviePattern(folder) ||
    hasParenthesizedYear(folder)
  );
}

function isJavMoviePath(file) {
  const segments = String(file).split(/[\\/]/);
  const filename = (segments.pop() || '').replace(/\.[^.]+$/, '');
  // A code on the immediate movie folder can identify an otherwise opaque
  // filename (`snos-382-uncensored-leak/001011.mp4`), so check one level up.
  return hasJavCode(filename) || hasJavCode(segments.pop() || '') || isEuropeanMoviePath(file);
}

module.exports = { isJavMoviePath, isEuropeanMoviePath, hasEuropeanMoviePattern, hasJavCode };
