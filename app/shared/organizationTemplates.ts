import type { OrganizationSettings } from "./contracts";

export interface OrganizationTemplateValues {
  dvdId: string;
  actress: string;
  title: string;
  year: string;
  studio: string;
}

export interface OrganizationTemplateSample {
  title: string;
  year: number | null;
  videoId: string | null;
  actresses: string[];
  studio?: string | null;
}

export const DEFAULT_ORGANIZATION_SETTINGS: OrganizationSettings = {
  normalPathTemplate: "{actress}/{dvdId}",
  gentlePathTemplate: "{actress}/{dvdId}",
  fileNameTemplate: "{dvdId}",
  normalLibraryPath: "",
  gentleLibraryPath: ""
};

export const ORGANIZATION_TEMPLATE_TOKENS = [
  { token: "{dvdId}", label: "DVD-ID" },
  { token: "{actress}", label: "Actress" },
  { token: "{title}", label: "Title" },
  { token: "{year}", label: "Year" },
  { token: "{studio}", label: "Studio" }
] as const;

/**
 * Sentinel values that must NEVER reach the filesystem.
 *
 * The defaults for a missing code/actress/studio are useful as *labels* in the
 * template editor, but rendering them into a real path destroys information:
 * a movie without an ID was previously renamed to the literal filename
 * `DVD-ID.mp4`, losing its identity permanently. Callers use these markers to
 * detect "nothing was resolved" and fall back to the real title instead.
 */
export const ORGANIZATION_SENTINELS = {
  dvdId: "DVD-ID",
  actress: "Unknown Actress",
  studio: "Unknown Studio"
} as const;

export function isOrganizationSentinel(value: string | null | undefined): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  if (!normalized) return true;
  return (
    normalized === ORGANIZATION_SENTINELS.dvdId.toLowerCase() ||
    normalized === ORGANIZATION_SENTINELS.actress.toLowerCase() ||
    normalized === ORGANIZATION_SENTINELS.studio.toLowerCase() ||
    normalized === "undefined" ||
    normalized === "null" ||
    normalized === "untitled"
  );
}

export function resolveOrganizationTemplateValues(
  sample: OrganizationTemplateSample
): OrganizationTemplateValues {
  const videoId = sample.videoId?.trim() || "";
  // The code falls back to the real title rather than the "DVD-ID" label so a
  // rename can never write the sentinel to disk.
  const dvdId = videoId || sample.title.trim() || "Untitled";
  const title = sample.title.trim() || dvdId || "Untitled";
  const actress = sample.actresses[0]?.trim() || ORGANIZATION_SENTINELS.actress;
  const year = sample.year ? String(sample.year) : "";
  const studio =
    sample.studio?.trim() ||
    videoId.split("-")[0]?.trim() ||
    ORGANIZATION_SENTINELS.studio;

  return {
    dvdId,
    actress,
    title,
    year,
    studio
  };
}

export function renderOrganizationPathTemplate(
  template: string,
  values: OrganizationTemplateValues,
  fallbackSegments: string[],
  maxLength = 80
): string[] {
  const renderedSegments = (template || "")
    .split(/[\\/]+/)
    .map((segment) => renderOrganizationTemplateSegment(segment, values, maxLength))
    .filter(Boolean);

  if (renderedSegments.length > 0) {
    return renderedSegments;
  }

  return fallbackSegments
    .map((segment) => sanitizeTemplateSegment(segment, maxLength))
    .filter(Boolean);
}

export function renderOrganizationFileTemplate(
  template: string,
  values: OrganizationTemplateValues,
  fallback: string,
  maxLength = 120
): string {
  return (
    renderOrganizationTemplateSegment(template, values, maxLength) ||
    sanitizeTemplateSegment(fallback, maxLength) ||
    "Untitled"
  );
}

export function sanitizeTemplateSegment(
  value: string,
  maxLength = 120
): string {
  const cleaned = cleanupRenderedValue(value)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .trim();
  const normalized = cleaned || "Untitled";
  return normalized.slice(0, maxLength).trim() || "Untitled";
}

/**
 * Final safety net for values that reach a real filename or folder name.
 *
 * Distinct from `sanitizeTemplateSegment`, which is also used to build preview
 * labels where "Unknown Actress" is legitimately shown. Anything written to
 * disk goes through here so a sentinel can never become a permanent name.
 */
export function sanitizeFilesystemSegment(
  value: string,
  fallback: string,
  maxLength = 120
): string {
  const cleaned = cleanupRenderedValue(value ?? "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .trim();

  if (!cleaned || isOrganizationSentinel(cleaned)) {
    const safeFallback = cleanupRenderedValue(fallback ?? "")
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
      .trim();
    const usable = safeFallback && !isOrganizationSentinel(safeFallback) ? safeFallback : "Untitled";
    return usable.slice(0, maxLength).trim() || "Untitled";
  }

  return cleaned.slice(0, maxLength).trim() || "Untitled";
}

function renderOrganizationTemplateSegment(
  template: string,
  values: OrganizationTemplateValues,
  maxLength: number
): string {
  const rendered = (template || "")
    .replace(/\{dvdId\}/gi, values.dvdId)
    .replace(/\{actress\}/gi, values.actress)
    .replace(/\{title\}/gi, values.title)
    .replace(/\{year\}/gi, values.year)
    .replace(/\{studio\}/gi, values.studio);

  return sanitizeTemplateSegment(rendered, maxLength);
}

function cleanupRenderedValue(value: string): string {
  return value
    .replace(/\(\s*\)/g, "")
    .replace(/\[\s*\]/g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/\s+-\s+-/g, "-")
    .replace(/\s+/g, " ")
    .replace(/\s+([)\]])/g, "$1")
    .replace(/([([])\s+/g, "$1")
    .trim();
}
