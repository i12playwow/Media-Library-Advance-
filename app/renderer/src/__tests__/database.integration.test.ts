// @vitest-environment node
import Database from "better-sqlite3";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { DatabaseClient } from "../../../database/database";
import { scanLibraries } from "../../../services/libraryScanner";
import malformedRootsFixture from "../../../../tests/fixtures/malformed-library-roots.json";

async function createTempDatabase(): Promise<{
  dbPath: string;
  cleanup: () => Promise<void>;
}> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-db-"));
  return {
    dbPath: path.join(dir, "mla-plus.db"),
    cleanup: async () => {
      await fs.rm(dir, { recursive: true, force: true });
    }
  };
}

describe("DatabaseClient integration", () => {
  it("normalizes malformed stored roots and keeps scans stable", async () => {
    const { dbPath, cleanup } = await createTempDatabase();
    const client = new DatabaseClient(dbPath);
    const raw = new Database(dbPath);

    try {
      raw.prepare(
        "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)"
      ).run("library_roots", JSON.stringify(malformedRootsFixture));

      expect(client.getRoots()).toEqual({
        normal: ["C:/broken/normal"],
        gentle: ["C:/broken/gentle"]
      });

      const summary = await scanLibraries(client);
      expect(summary.cancelled).toBe(false);
      expect(summary.scannedRoots).toEqual({
        normal: ["C:/broken/normal"],
        gentle: ["C:/broken/gentle"]
      });
    } finally {
      raw.close();
      client.close();
      await cleanup();
    }
  });

  it("persists settings, PIN checks, and subtitle directories", async () => {
    const { dbPath, cleanup } = await createTempDatabase();
    const client = new DatabaseClient(dbPath);

    try {
      client.setThemeMode("light");
      client.setSubtitleDirs(["C:/subs/a", "C:/subs/a", "C:/subs/b"]);
      client.setPlayerSettings({
        defaultVolume: 0.5,
        subtitleFontSize: 28,
        subtitleColor: "#ffeeaa",
        autoPlayNext: true,
        rememberPosition: false,
        videoFilterPreset: "mono",
        videoFilterStrength: 75
      });
      client.setMetadataSettings({
        tmdbReadAccessToken: "token",
        theporndbApiKey: "",
        language: "ja-JP",
        region: "JP",
        autoFetchWebPosters: false,
        tmdbNonCommercialUse: true,
        sourceProfile: "mainstream-first"
      });
      client.setActressRegion("Actress A", "Japan");

      expect(client.getThemeMode()).toBe("light");
      expect(client.getSubtitleDirs()).toEqual(["C:/subs/a", "C:/subs/b"]);
      expect(client.getPlayerSettings()).toMatchObject({
        defaultVolume: 0.5,
        subtitleFontSize: 28,
        subtitleColor: "#ffeeaa",
        autoPlayNext: true,
        rememberPosition: false,
        videoFilterPreset: "mono",
        videoFilterStrength: 75
      });
      expect(client.getMetadataSettings()).toMatchObject({
        tmdbReadAccessToken: "token",
        theporndbApiKey: "",
        language: "ja-JP",
        region: "JP",
        autoFetchWebPosters: false,
        tmdbNonCommercialUse: true,
        sourceProfile: "mainstream-first"
      });
      expect(client.getActressRegion("Actress A")).toBe("Japan");
      expect(client.getActressRegions()).toEqual({ "Actress A": "Japan" });
      expect(client.verifyGentlePin("2468")).toBe(true);
      expect(client.verifyGentlePin("0000")).toBe(false);
    } finally {
      client.close();
      await cleanup();
    }
  });

  it("countMoviesByMode reports the whole total/normal/gentle split in one scan", async () => {
    const { dbPath, cleanup } = await createTempDatabase();
    const client = new DatabaseClient(dbPath);
    const mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-modecounts-"));

    const seed = (fileName: string, libraryMode: "normal" | "gentle"): void => {
      const sourcePath = path.join(mediaDir, fileName);
      client.upsertMovie({
        id: client.createMovieId(sourcePath),
        title: path.basename(sourcePath, path.extname(sourcePath)),
        year: null,
        videoId: null,
        sourcePath,
        folderPath: mediaDir,
        libraryMode,
        resolution: "Unknown",
        posterUrl: null,
        posterSource: "none",
        actresses: [],
        keywords: [],
      });
    };

    try {
      await fs.writeFile(path.join(mediaDir, "normal-one.mp4"), "x");
      await fs.writeFile(path.join(mediaDir, "normal-two.mp4"), "x");
      await fs.writeFile(path.join(mediaDir, "gentle-one.mp4"), "x");
      seed("normal-one.mp4", "normal");
      seed("normal-two.mp4", "normal");
      seed("gentle-one.mp4", "gentle");
      seed("vanished.mp4", "normal"); // row without its file — the sweep flags it, never counted

      // Production reconciles the missing flag at startup before any count
      // runs (migrate() calls reconcileMissingFlagNow); mirror that here so
      // the flag-based filter is authoritative.
      client.sweepMissingMovies();

      // Gentle locked: normal-only, matching countMovies for the same options.
      expect(client.countMoviesByMode({ includeGentle: false })).toEqual({
        total: 2,
        normal: 2,
        gentle: 0,
      });
      expect(client.listMovies({ includeGentle: false, limit: 1, offset: 0 })).toHaveLength(1);
      expect(client.listMovies({ includeGentle: false, limit: 1, offset: 1 })).toHaveLength(1);
      expect(client.listMovies({ includeGentle: false, limit: 1, offset: 2 })).toHaveLength(0);

      // Gentle unlocked: the split adds up and the total equals countMovies.
      const unlocked = client.countMoviesByMode({ includeGentle: true });
      expect(unlocked).toEqual({ total: 3, normal: 2, gentle: 1 });
      expect(unlocked.total).toBe(client.countMovies({ includeGentle: true }));

      // The search clause filters the split the same way it filters counts.
      expect(client.countMoviesByMode({ includeGentle: true, query: "gentle-one" })).toEqual({
        total: 1,
        normal: 0,
        gentle: 1,
      });
    } finally {
      client.close();
      await cleanup();
      await fs.rm(mediaDir, { recursive: true, force: true });
    }
  });

  it("filters listMovies and countMoviesByMode by video format", async () => {
    const { dbPath, cleanup } = await createTempDatabase();
    const client = new DatabaseClient(dbPath);
    const mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-format-"));

    const seed = (fileName: string, libraryMode: "normal" | "gentle"): void => {
      const sourcePath = path.join(mediaDir, fileName);
      client.upsertMovie({
        id: client.createMovieId(sourcePath),
        title: path.basename(sourcePath, path.extname(sourcePath)),
        year: null,
        videoId: null,
        sourcePath,
        folderPath: mediaDir,
        libraryMode,
        resolution: "Unknown",
        posterUrl: null,
        posterSource: "none",
        actresses: [],
        keywords: [],
      });
    };

    try {
      for (const [fileName, mode] of [
        ["normal-a.mp4", "normal"],
        ["normal-b.MP4", "normal"],
        ["normal-c.mkv", "normal"],
        ["gentle-a.mp4", "gentle"],
        ["gentle-b.avi", "gentle"],
      ] as const) {
        await fs.writeFile(path.join(mediaDir, fileName), "x");
        seed(fileName, mode);
      }
      client.sweepMissingMovies();

      // No format filter: everything, split by mode.
      expect(client.countMoviesByMode({ includeGentle: true })).toEqual({ total: 5, normal: 3, gentle: 2 });
      expect(client.countMovies({ includeGentle: true })).toBe(5);

      // countMovies applies the same format clause as the list and mode counts.
      expect(client.countMovies({ includeGentle: true, format: "mp4" })).toBe(3);
      expect(client.countMovies({ includeGentle: true, format: "other" })).toBe(2);
      expect(client.countMovies({ includeGentle: false, format: "mp4" })).toBe(2);

      // MP4: case-insensitive on the .mp4 extension, in both list and counts.
      expect(client.countMoviesByMode({ includeGentle: true, format: "mp4" })).toEqual({ total: 3, normal: 2, gentle: 1 });
      expect(
        client.listMovies({ includeGentle: true, format: "mp4" }).map((movie) => movie.title).sort()
      ).toEqual(["gentle-a", "normal-a", "normal-b"]);

      // Non-MP4: the complement.
      expect(client.countMoviesByMode({ includeGentle: true, format: "other" })).toEqual({ total: 2, normal: 1, gentle: 1 });
      expect(
        client.listMovies({ includeGentle: true, format: "other" }).map((movie) => movie.title).sort()
      ).toEqual(["gentle-b", "normal-c"]);

      // Gentle locked: the format clause still applies inside the normal scope.
      expect(client.countMoviesByMode({ includeGentle: false, format: "mp4" })).toEqual({ total: 2, normal: 2, gentle: 0 });
      expect(client.listMovies({ includeGentle: false, format: "mp4" })).toHaveLength(2);

      // Paging runs after the format clause, so pages stay full of matches.
      expect(client.listMovies({ includeGentle: true, format: "mp4", limit: 1, offset: 0 })).toHaveLength(1);
      expect(client.listMovies({ includeGentle: true, format: "mp4", limit: 1, offset: 2 })).toHaveLength(1);
      expect(client.listMovies({ includeGentle: true, format: "mp4", limit: 1, offset: 3 })).toHaveLength(0);
    } finally {
      client.close();
      await cleanup();
      await fs.rm(mediaDir, { recursive: true, force: true });
    }
  });

  it("scan with fileAction: inplace imports video + matched subtitle fully in place", async () => {
    const { dbPath, cleanup } = await createTempDatabase();
    const client = new DatabaseClient(dbPath);
    const mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-inplace-"));
    const videoPath = path.join(mediaDir, "SSIS-123 Movie.mkv");
    const subtitlePath = path.join(mediaDir, "SSIS-123 Movie.srt");

    try {
      await fs.writeFile(videoPath, "not-a-real-video");
      await fs.writeFile(subtitlePath, "1\n00:00:01,000 --> 00:00:02,000\nHi\n");

      // Keep the scan offline: no TMDB token, no web posters, local-only profile.
      client.setMetadataSettings({
        tmdbReadAccessToken: "",
        theporndbApiKey: "",
        language: "en-US",
        region: "US",
        autoFetchWebPosters: false,
        tmdbNonCommercialUse: false,
        sourceProfile: "local-only"
      });

      const summary = await scanLibraries(
        client,
        { normal: [mediaDir, mediaDir], gentle: [] },
        {
          mode: "normal",
          scanOptions: {
            fileAction: "inplace",
            autoConvertToMp4: false,
            resolveLongPath: true,
            importOnlyCompleteVideos: false,
            autoDownloadSubtitleFromSubtitleCat: false
          }
        }
      );

      expect(summary.cancelled).toBe(false);
      expect(summary.imported).toBe(1);
      expect(summary.errors).toEqual([]);

      // Nothing moved, renamed, or written into the source folder: no .nfo,
      // no template-named copy, no poster sidecar.
      const filesAfter = await fs.readdir(mediaDir);
      expect([...filesAfter].sort()).toEqual(["SSIS-123 Movie.mkv", "SSIS-123 Movie.srt"]);
      expect(await fs.readFile(videoPath, "utf8")).toBe("not-a-real-video");

      const movies = client.listMovies({ includeGentle: true, query: "" });
      expect(movies).toHaveLength(1);
      expect(movies[0].sourcePath).toBe(videoPath);
      expect(movies[0].folderPath).toBe(mediaDir);

      // The matched subtitle was registered at its original path.
      expect(movies[0].subtitles.map((subtitle) => subtitle.path)).toEqual([
        subtitlePath
      ]);
    } finally {
      client.close();
      await cleanup();
      await fs.rm(mediaDir, { recursive: true, force: true });
    }
  });

  it("random sort keeps one stable shuffle across pages and reshuffles per seed", async () => {
    const { dbPath, cleanup } = await createTempDatabase();
    const client = new DatabaseClient(dbPath);

    try {
      // Seed enough rows that pages of 5 cannot overlap when the shuffle is
      // stable: 20 rows over 4 pages must partition exactly.
      for (let i = 0; i < 20; i++) {
        client.upsertMovie({
          id: client.createMovieId(`C:/lib/movie-${String(i).padStart(2, "0")}.mp4`),
          title: `Movie ${String(i).padStart(2, "0")}`,
          year: null,
          videoId: null,
          sourcePath: `C:/lib/movie-${String(i).padStart(2, "0")}.mp4`,
          folderPath: "C:/lib",
          libraryMode: "normal",
          resolution: "Unknown",
          posterUrl: null,
          posterSource: "none",
          actresses: [],
          keywords: []
        });
      }

      const page = (seed: number, offset: number): string[] =>
        client
          .listMovies({ includeGentle: true, sortMode: "random", shuffleSeed: seed, limit: 5, offset })
          .map((m) => m.id);

      // One seed: pages partition the library — no repeats, no gaps.
      const seen = new Set<string>();
      for (let offset = 0; offset < 20; offset += 5) {
        for (const id of page(1234, offset)) {
          expect(seen.has(id), `row repeated across pages: ${id}`).toBe(false);
          seen.add(id);
        }
      }
      expect(seen.size).toBe(20);

      // Same seed again: the same stable order (that is what makes page 2
      // safe to fetch after page 1).
      expect(page(1234, 0)).toEqual(page(1234, 0));

      // A different seed produces a different arrangement of page 1.
      expect(page(1234, 0)).not.toEqual(page(5678, 0));
    } finally {
      client.close();
      await cleanup();
    }
  });

  it("migrates inline base64 posters to mla-media file URLs once", async () => {
    const { dbPath, cleanup } = await createTempDatabase();
    const mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-posters-"));
    // Clients are opened one at a time: Windows keeps the WAL sidecar locked
    // while two connections overlap, which turns cleanup into an EBUSY race.
    let client = new DatabaseClient(dbPath);

    try {
      const videoPath = path.join(mediaDir, "ABC-100 Movie.mp4");
      const posterPath = path.join(mediaDir, "ABC-100 Movie.poster.jpg");
      await fs.writeFile(videoPath, "x");
      await fs.writeFile(posterPath, "jpeg-bytes");

      client.upsertMovie({
        id: client.createMovieId(videoPath),
        title: "ABC-100 Movie",
        year: null,
        videoId: null,
        sourcePath: videoPath,
        folderPath: mediaDir,
        libraryMode: "normal",
        resolution: "Unknown",
        posterUrl: "data:image/jpeg;base64,AAAA",
        posterSource: "local",
        actresses: [],
        keywords: []
      });
      expect(client.listMovies({ includeGentle: true })[0].posterUrl).toBe(
        "data:image/jpeg;base64,AAAA"
      );
      client.close();

      // The constructor already marked the one-time migration as done (this
      // row did not exist yet at that point). Clear the flag so reopening
      // mirrors a real upgrade: an existing database full of inline posters.
      const raw = new Database(dbPath);
      raw.prepare("DELETE FROM settings WHERE key = ?").run("poster_inline_migration_v1");
      raw.close();

      // The migration runs in the constructor, so reopening the same file
      // rewrites the inline payload to the sidecar file's media URL.
      client = new DatabaseClient(dbPath);
      const migrated = client.listMovies({ includeGentle: true })[0];
      expect(migrated.posterUrl).toBe(pathToFileURL(posterPath).href.replace(/^file:/, "mla-media:"));
      expect(migrated.posterSource).toBe("local");
    } finally {
      client.close();
      await cleanup();
      await fs.rm(mediaDir, { recursive: true, force: true });
    }
  });
});
