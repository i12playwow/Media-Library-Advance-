// @vitest-environment node
// The library is paged (200 rows at a time), so a sort that only reorders the
// current page is not a library sort. These three explicit modes are applied
// by the database before LIMIT/OFFSET and mirrored by the renderer for the
// already-loaded page.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isMp4Path,
  SORT_LABEL_KEYS,
  SORT_LABELS,
  SORT_MODES,
  type SortMode
} from "../../../shared/librarySort";

const repoRoot = path.resolve(__dirname, "../../../..");
const dbSource = fs.readFileSync(path.join(repoRoot, "app", "database", "database.ts"), "utf8");
const hookSource = fs.readFileSync(path.join(repoRoot, "app", "renderer", "src", "hooks", "useLibrary.ts"), "utf8");
const strings = fs.readFileSync(path.join(repoRoot, "app", "shared", "uiStrings.ts"), "utf8");

const newModes: SortMode[] = ["new-to-old", "actress-unknown-first", "import-new-to-old"];

describe("explicit movie sort modes", () => {
  it("exposes all three modes with localized labels", () => {
    for (const mode of newModes) {
      expect(SORT_MODES).toContain(mode);
      expect(SORT_LABELS[mode]).toBeTruthy();
      const key = SORT_LABEL_KEYS[mode];
      expect(key).toBeTruthy();
      expect(strings, `English string for ${key}`).toContain(`"${key}"`);
      expect(strings, `Chinese string for ${key}`).toContain(`"${key}"`);
    }
  });

  it("sorts in SQL before pagination, not just in the loaded page", () => {
    expect(dbSource).toContain("sortMode?: SortMode");
    expect(dbSource).toContain("ORDER BY ${movieOrderBy(options?.sortMode)}");
    expect(dbSource).toContain("year DESC, title ASC");
    expect(dbSource).toContain("updated_at DESC, title ASC");
    expect(dbSource, "unknown actresses lead the actress sort").toContain("LIKE '%unknown%'");
  });

  it("reloads page one when the sort mode changes and passes it through IPC", () => {
    expect(hookSource).toContain("void refreshMovies(deferredSearchRef.current);");
    expect(hookSource).toContain("desktopApi.listMovies(query, PAGE_SIZE, offset, sortModeRef.current, shuffleSeedRef.current, formatFilterRef.current)");
    expect(hookSource).toContain('case "actress-unknown-first"');
  });
});

describe("video format helper", () => {
  it("detects MP4 by extension, case-insensitively", () => {
    expect(isMp4Path("C:/media/movie.mp4")).toBe(true);
    expect(isMp4Path("C:/media/MOVIE.MP4")).toBe(true);
    expect(isMp4Path("C:/media/movie.mkv")).toBe(false);
    expect(isMp4Path("C:/media/movie.avi")).toBe(false);
    expect(isMp4Path("C:/media/mp4/movie.mkv")).toBe(false);
    expect(isMp4Path(null)).toBe(false);
    expect(isMp4Path(undefined)).toBe(false);
  });
});
