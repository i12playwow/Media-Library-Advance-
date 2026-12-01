import { describe, expect, it } from "vitest";
import { resolveMovieTitle, normalizeTitleLanguage, normalizeUiLanguage } from "../../../shared/titleLanguage";
import { buildMovieLabel, type MovieLabelSource } from "../../../shared/movieLabels";
import { t } from "../../../shared/uiStrings";

const base = {
  displayName: null,
  videoId: "TEST-001",
  year: 2023,
  resolution: "1080p",
  sourcePath: "C:\\library\\normal\\TEST-001.mp4",
  libraryMode: "normal",
  actresses: [] as string[],
  keywords: [] as string[],
  subtitles: [] as unknown[]
};

function source(overrides: Partial<MovieLabelSource> = {}): MovieLabelSource {
  return { title: "Original Title", ...base, ...overrides };
}

describe("resolveMovieTitle", () => {
  it("keeps the original title under the default preference", () => {
    expect(resolveMovieTitle(source(), "original")).toBe("Original Title");
    expect(resolveMovieTitle(source({ titleEn: "English", titleZh: "中文" }), "original")).toBe("Original Title");
  });

  it("prefers the English title and falls back when missing", () => {
    expect(resolveMovieTitle(source({ titleEn: "English", titleZh: "中文" }), "en")).toBe("English");
    expect(resolveMovieTitle(source(), "en")).toBe("Original Title");
    expect(resolveMovieTitle(source({ titleEn: "   " }), "en")).toBe("Original Title");
  });

  it("prefers the Chinese title and falls back through English to the original", () => {
    expect(resolveMovieTitle(source({ titleEn: "English", titleZh: "中文" }), "zh")).toBe("中文");
    expect(resolveMovieTitle(source({ titleEn: "English" }), "zh")).toBe("English");
    expect(resolveMovieTitle(source(), "zh")).toBe("Original Title");
  });

  it("never returns a blank title", () => {
    expect(resolveMovieTitle(source({ title: "" }), "original")).toBe("");
    expect(resolveMovieTitle(source({ title: "Original" }), "en")).toBe("Original");
  });

  it("normalizes persisted values defensively", () => {
    expect(normalizeTitleLanguage("en")).toBe("en");
    expect(normalizeTitleLanguage("zh")).toBe("zh");
    expect(normalizeTitleLanguage("klingon")).toBe("original");
    expect(normalizeTitleLanguage(undefined)).toBe("original");
    expect(normalizeUiLanguage("zh")).toBe("zh");
    expect(normalizeUiLanguage("anything")).toBe("en");
  });
});

describe("buildMovieLabel with title language", () => {
  it("shows the requested language in the title field and headline fallback", () => {
    const movie = source({ titleEn: "English Title", titleZh: "中文片名" });
    expect(buildMovieLabel(["title"], movie, "zh").primary).toBe("中文片名");
    expect(buildMovieLabel(["title"], movie, "en").primary).toBe("English Title");
    expect(buildMovieLabel(["title"], movie).primary).toBe("Original Title");
  });

  it("leaves other fields untouched and tolerates movies without bilingual columns", () => {
    const movie = source({ videoId: "ABP-123" });
    const label = buildMovieLabel(["dvd-id", "title"], movie, "zh");
    expect(label.primary).toBe("Original Title");
    expect(label.details.find((row) => row.field === "dvd-id")?.value).toBe("ABP-123");
  });
});

describe("t() string catalogue", () => {
  it("translates chrome keys to Chinese and keeps English as the default", () => {
    expect(t("nav.library", "zh")).toBe("媒体库");
    expect(t("nav.library", "en")).toBe("Library");
    expect(t("settings.titleLanguage", "zh")).toBe("片名语言");
  });

  it("falls back to English for untranslated keys and to the key when unknown", () => {
    expect(t("nav.home", "zh")).toBe("首页");
    expect(t("definitely.not.a.key", "zh")).toBe("definitely.not.a.key");
  });
});
