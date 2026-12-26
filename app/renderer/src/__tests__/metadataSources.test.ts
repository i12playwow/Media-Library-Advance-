// @vitest-environment node
// The metadata service is HTTP + caching logic stubbed at globalThis.fetch;
// no DOM is involved, so the happy-dom environment would be pure overhead.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MetadataSettings } from "../../../shared/contracts";

// The metadata service talks to the network through globalThis.fetch, so the
// tests stub the global and never leave the machine. The service keeps its
// lookup caches in module-level Maps, so each test re-imports a fresh module
// via vi.resetModules() — no test can inherit another test's cache.
const fetchMock = vi.fn(
  async (input: string | URL | Request, _init?: RequestInit): TestResponse => {
    throw new Error(`unexpected fetch in this test: ${String(input)}`);
  }
);

interface TestResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

function httpResponse(status: number, body: string): TestResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new Error("not json");
    },
    text: async () => body
  };
}

function jsonResponse(payload: unknown): TestResponse {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload)
  };
}

function javdbSearchResponse(code: string, slug = "ABC123"): TestResponse {
  return httpResponse(200, `<html><a href="/v/${slug}">${code}</a></html>`);
}

function javdbDetailResponse(code: string, slug = "ABC123"): TestResponse {
  return httpResponse(
    200,
    `<html><title>${code} A Quiet Title | JavDB 成人影片數據庫</title>` +
      `<img class="video-cover" src="https://pics.example/javdb/${code.toLowerCase()}.jpg">` +
      `<a href="/actors/A1">Alice</a></html>`
  );
}

function makeSettings(overrides: Partial<MetadataSettings> = {}): MetadataSettings {
  return {
    tmdbReadAccessToken: "",
    theporndbApiKey: "",
    language: "en-US",
    region: "US",
    autoFetchWebPosters: true,
    tmdbNonCommercialUse: false,
    sourceProfile: "auto",
    ...overrides
  };
}

let metadataService: typeof import("../../../services/metadataService");

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  metadataService = await import("../../../services/metadataService");
});

describe("keyless poster sources", () => {
  it("falls back to JAVDB when javdatabase misses the video ID", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javdatabase.com")) {
        return httpResponse(404, "");
      }
      if (url.includes("javdb.com/search?")) {
        return javdbSearchResponse("ABC-123");
      }
      if (url.includes("javdb.com/v/")) {
        return javdbDetailResponse("ABC-123");
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

    expect(metadata?.source).toBe("javdb");
    expect(metadata?.posterUrl).toBe("https://pics.example/javdb/abc-123.jpg");
    expect(metadata?.resolvedTitle).toBe("A Quiet Title");
    expect(metadata?.actresses).toEqual(["Alice"]);
    expect(fetchMock.mock.calls[0][1]?.signal).toBeDefined();
  });

  it("falls back to JAVDB when the first provider request throws", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javdatabase.com")) {
        throw new TypeError("network unavailable");
      }
      if (url.includes("javdb.com/search?")) {
        return javdbSearchResponse("ABC-123");
      }
      if (url.includes("javdb.com/v/")) {
        return javdbDetailResponse("ABC-123");
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    try {
      const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

      expect(metadata?.source).toBe("javdb");
      expect(warning).toHaveBeenCalledWith(
        expect.stringContaining("javdatabase request failed (TypeError)")
      );
    } finally {
      warning.mockRestore();
    }
  });

  it("refuses a JavDB detail page for a different release code", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javdatabase.com")) {
        return httpResponse(404, "");
      }
      if (url.includes("javdb.com/search?")) {
        return javdbSearchResponse("SOME-OTHER", "WRONG1");
      }
      if (url.includes("javdb.com/v/")) {
        return javdbDetailResponse("SOME-OTHER", "WRONG1");
      }
      if (
        url.includes("javbus.com") ||
        url.includes("javmenu.com") ||
        url.includes("av-wiki.net") ||
        url.includes("javmodel.com") ||
        url.includes("theporndb.net")
      ) {
        return httpResponse(404, "");
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

    expect(metadata).toBeNull();
  });

  it("falls back to Javmenu when the earlier ID sites miss", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javmenu.com/ABC-123")) {
        return httpResponse(
          200,
          '<html><meta property="og:image" content="https://pics.example/javmenu/abc-123.jpg">' +
            '<meta property="og:title" content="ABC-123 A Quiet Title">' +
            '<a href="/actor/A1">Alice</a></html>'
        );
      }
      return httpResponse(404, "");
    });

    const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

    expect(metadata?.source).toBe("javmenu");
    expect(metadata?.posterUrl).toBe("https://pics.example/javmenu/abc-123.jpg");
    expect(metadata?.resolvedTitle).toBe("A Quiet Title");
    expect(metadata?.actresses).toEqual(["Alice"]);
  });

  it("falls back to AV-Wiki and reads its DMM cover", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("av-wiki.net/abc-123/")) {
        return httpResponse(
          200,
          '<html><h1>ABC-123 A Quiet Title | AV女優の名前が知りたい</h1>' +
            '<img src="https://pics.dmm.co.jp/digital/video/abc00123/abc00123pl.jpg"></html>'
        );
      }
      return httpResponse(404, "");
    });

    const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

    expect(metadata?.source).toBe("avwiki");
    expect(metadata?.posterUrl).toBe("https://pics.dmm.co.jp/digital/video/abc00123/abc00123pl.jpg");
    expect(metadata?.resolvedTitle).toBe("A Quiet Title");
  });

  it("falls back to Javmodel through its search page", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javmodel.com/jav/search.html")) {
        return httpResponse(200, '<html><a href="/hd/abc123/">result</a></html>');
      }
      if (url.includes("javmodel.com/hd/abc123/")) {
        return httpResponse(
          200,
          '<html><meta property="og:image" content="https://pics.example/javmodel/abc123.jpg">' +
            '<meta property="og:title" content="ABC-123 A Quiet Title"></html>'
        );
      }
      return httpResponse(404, "");
    });

    const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

    expect(metadata?.source).toBe("javmodel");
    expect(metadata?.posterUrl).toBe("https://pics.example/javmodel/abc123.jpg");
    expect(metadata?.resolvedTitle).toBe("A Quiet Title");
  });

  it("uses ThePornDB only when an API token is configured", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("theporndb.net")) {
        expect(url).toContain("parse=ABC-123");
        return jsonResponse({
          data: [
            {
              title: "ABC-123 A Quiet Title",
              poster: "https://pics.example/theporndb/abc.jpg",
              performers: [{ name: "Alice" }],
              site: { name: "Studio" }
            }
          ]
        });
      }
      return httpResponse(404, "");
    });

    const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId(
      "ABC-123",
      makeSettings({ theporndbApiKey: "token" })
    );

    expect(metadata?.source).toBe("theporndb");
    expect(metadata?.posterUrl).toBe("https://pics.example/theporndb/abc.jpg");
    expect(metadata?.actresses).toEqual(["Alice"]);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("theporndb.net"))).toBe(true);
  });

  it("prefers javdatabase and never calls javbus when javdatabase hits", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javdatabase.com")) {
        return httpResponse(
          200,
          "<html><title>ABC-123 - Alice, Bob - JAV Database</title><meta property=\"og:image\" content=\"https://pics.example/jdb/abc-123.jpg\"></html>"
        );
      }
      return httpResponse(404, "");
    });

    const metadata = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

    expect(metadata?.source).toBe("javdatabase");
    expect(metadata?.posterUrl).toBe("https://pics.example/jdb/abc-123.jpg");
    expect(metadata?.actresses).toEqual(["Alice", "Bob"]);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("javbus.com"))).toHaveLength(0);
  });

  it("serves cached misses so a repeated lookup performs no fetches at all", async () => {
    fetchMock.mockImplementation(async () => httpResponse(404, ""));

    const first = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");
    const callsAfterFirst = fetchMock.mock.calls.length;
    const second = await metadataService.fetchOnlineMovieMetadataByVideoId("ABC-123");

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(callsAfterFirst).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
  });

  it("auto profile falls through both ID sites to a keyless IMDb poster", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (
        url.includes("javdatabase.com") ||
        url.includes("javdb.com") ||
        url.includes("javbus.com") ||
        url.includes("javmenu.com") ||
        url.includes("av-wiki.net") ||
        url.includes("javmodel.com") ||
        url.includes("theporndb.net")
      ) {
        return httpResponse(404, "");
      }
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            {
              l: "ABC-123 The Movie",
              y: 2020,
              qid: "movie",
              i: { imageUrl: "https://m.media-amazon.com/images/abc123full.jpg" }
            }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.resolveOnlineMovieMetadata(
      { title: "ABC-123 The Movie", year: 2020, sourcePath: "C:/lib/ABC-123/movie.mp4", videoId: "ABC-123" },
      makeSettings()
    );

    expect(metadata?.source).toBe("imdb");
    expect(metadata?.posterUrl).toBe("https://m.media-amazon.com/images/abc123full.jpg");
  });

  it("serves a keyless IMDb poster with no video ID and never touches TMDB", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            {
              l: "Inception",
              y: 2010,
              qid: "movie",
              i: { imageUrl: "https://m.media-amazon.com/images/inception.jpg" }
            }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.resolveOnlineMovieMetadata(
      { title: "Inception", year: 2010, sourcePath: "C:/lib/Inception/movie.mp4", videoId: null },
      makeSettings()
    );

    expect(metadata?.source).toBe("imdb");
    expect(metadata?.posterUrl).toBe("https://m.media-amazon.com/images/inception.jpg");
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("themoviedb.org"))).toBe(false);
  });

  it("matches an accented European title to its ASCII filename spelling", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            {
              l: "Amélie",
              y: 2001,
              qid: "movie",
              i: { imageUrl: "https://m.media-amazon.com/images/amelie.jpg" }
            }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.resolveOnlineMovieMetadata(
      { title: "Amelie", year: 2001, sourcePath: "C:/lib/Amelie 2001 1080p BluRay/movie.mkv", videoId: null },
      makeSettings()
    );

    expect(metadata?.source).toBe("imdb");
    expect(metadata?.posterUrl).toBe("https://m.media-amazon.com/images/amelie.jpg");
  });

  it("prefers the year-matching IMDb candidate when titles tie", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            { l: "Inception", y: 1999, qid: "movie", i: { imageUrl: "https://m.media-amazon.com/images/wrong.jpg" } },
            { l: "Inception", y: 2010, qid: "movie", i: { imageUrl: "https://m.media-amazon.com/images/right.jpg" } }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.resolveOnlineMovieMetadata(
      { title: "Inception", year: 2010, sourcePath: "C:/lib/Inception/movie.mp4", videoId: null },
      makeSettings()
    );

    expect(metadata?.posterUrl).toBe("https://m.media-amazon.com/images/right.jpg");
  });

  it("prefers the title-type candidate so a TV series never poses as the film", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            { l: "Inception", y: 2010, qid: "tvSeries", i: { imageUrl: "https://m.media-amazon.com/images/tv.jpg" } },
            { l: "Inception", y: 2010, qid: "movie", i: { imageUrl: "https://m.media-amazon.com/images/film.jpg" } }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.resolveOnlineMovieMetadata(
      { title: "Inception", year: 2010, sourcePath: "C:/lib/Inception/movie.mp4", videoId: null },
      makeSettings()
    );

    expect(metadata?.posterUrl).toBe("https://m.media-amazon.com/images/film.jpg");
  });

  it("refuses an unrelated IMDb result instead of showing a wrong cover", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            {
              l: "Completely Different Film",
              y: 1999,
              qid: "movie",
              i: { imageUrl: "https://m.media-amazon.com/images/wrong.jpg" }
            }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.resolveOnlineMovieMetadata(
      { title: "Inception", year: 2010, sourcePath: "C:/lib/Inception/movie.mp4", videoId: null },
      makeSettings()
    );

    expect(metadata).toBeNull();
  });

  it("mainstream-first tries keyless IMDb before even a token-enabled TMDB", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            {
              l: "Inception",
              y: 2010,
              qid: "movie",
              i: { imageUrl: "https://m.media-amazon.com/images/inception.jpg" }
            }
          ]
        });
      }
      // A TMDB call under a mainstream-first hit means the order regressed.
      throw new Error(`unexpected fetch ${url}`);
    });

    const metadata = await metadataService.resolveOnlineMovieMetadata(
      { title: "Inception", year: 2010, sourcePath: "C:/lib/Inception/movie.mp4", videoId: "ABC-123" },
      makeSettings({ sourceProfile: "mainstream-first", tmdbNonCommercialUse: true, tmdbReadAccessToken: "token" })
    );

    expect(metadata?.source).toBe("imdb");
  });
});

describe("keyless actress photos", () => {
  interface FakeDatabase {
    stored: Map<string, string>;
    getActressPhoto: (name: string) => string | null;
    setActressPhoto: (name: string, photoUrl: string) => void;
  }

  function makeDatabase(): FakeDatabase {
    const stored = new Map<string, string>();
    return {
      stored,
      getActressPhoto: (name) => stored.get(name) ?? null,
      setActressPhoto: (name, photoUrl) => {
        stored.set(name, photoUrl);
      }
    };
  }

  function fakeClient(db: FakeDatabase): Parameters<typeof metadataService.enrichActressPhotos>[0] {
    return db as unknown as Parameters<typeof metadataService.enrichActressPhotos>[0];
  }

  it("falls back through javbus (age-wall refused) to IMDb person suggestions", async () => {
    const db = makeDatabase();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javdatabase.com/idols/")) {
        return httpResponse(404, "");
      }
      if (url.includes("javbus.com/star/")) {
        return httpResponse(
          200,
          "<html><title>Age Verification JavBus - JavBus</title><img src=\"logo.png\"></html>"
        );
      }
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            { l: "Saori Hara", id: "nm11931621", i: { imageUrl: "https://m.media-amazon.com/images/saori.jpg" } }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    await metadataService.enrichActressPhotos(fakeClient(db), ["Saori Hara"]);

    expect(db.stored.get("Saori Hara")).toBe("https://m.media-amazon.com/images/saori.jpg");
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("javbus.com/star/saori-hara/"))).toBe(true);
  });

  it("stops at javdatabase when the idol page serves a photo", async () => {
    const db = makeDatabase();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javdatabase.com/idols/")) {
        return httpResponse(
          200,
          "<html><meta property=\"og:image\" content=\"https://pics.example/idol.jpg\"></html>"
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    await metadataService.enrichActressPhotos(fakeClient(db), ["Tsukasa Aoi"]);

    expect(db.stored.get("Tsukasa Aoi")).toBe("https://pics.example/idol.jpg");
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("javbus.com"))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("media-imdb.com"))).toBe(false);
  });

  it("refuses a wrong IMDb person instead of storing an unrelated headshot", async () => {
    const db = makeDatabase();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("javdatabase.com/idols/") || url.includes("javbus.com/star/")) {
        return httpResponse(404, "");
      }
      if (url.includes("v2.sg.media-imdb.com/suggestion")) {
        return jsonResponse({
          d: [
            { l: "Miyavi Matsunoi", id: "nm3390465", i: { imageUrl: "https://m.media-amazon.com/images/wrong.jpg" } }
          ]
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    });

    await metadataService.enrichActressPhotos(fakeClient(db), ["Saori Hara"]);

    expect(db.stored.size).toBe(0);
    expect(metadataService.isKnownActressPhotoMiss("saori hara")).toBe(true);
  });

  it("marks misses in memory so the same name is not re-fetched this session", async () => {
    const db = makeDatabase();
    fetchMock.mockImplementation(async () => httpResponse(404, ""));

    await metadataService.enrichActressPhotos(fakeClient(db), ["Nobody Real"]);
    const callsAfterFirst = fetchMock.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    await metadataService.enrichActressPhotos(fakeClient(db), ["Nobody Real"]);
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
  });
});

describe("actress name aliases", () => {
  interface AliasMovie {
    videoId: string;
    libraryMode: "normal" | "gentle";
    actresses: string[];
  }

  function makeAliasDatabase(options: {
    aliases?: Record<string, string[]>;
    cache?: Record<string, string[]>;
    movies?: AliasMovie[];
  } = {}) {
    let aliases = { ...(options.aliases ?? {}) };
    let cache = { ...(options.cache ?? {}) };
    return {
      getActressAliases: () => aliases,
      setActressAliases: (next: Record<string, string[]>) => { aliases = next; },
      getActressIdolBaseNames: () => cache,
      setActressIdolBaseNames: (next: Record<string, string[]>) => { cache = next; },
      listMovies: () => (options.movies ?? []).map((movie, index) => ({
        id: String(index),
        title: "",
        videoId: movie.videoId,
        libraryMode: movie.libraryMode,
        actresses: movie.actresses
      })),
      snapshot: () => ({ aliases, cache })
    };
  }

  function asClient(db: object): Parameters<typeof metadataService.enrichActressAliases>[0] {
    return db as unknown as Parameters<typeof metadataService.enrichActressAliases>[0];
  }

  function idolBasePage(name: string, alternateNames: string[]): TestResponse {
    return httpResponse(
      200,
      `<html><script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Person",
        name,
        alternateName: alternateNames
      })}</script></html>`
    );
  }

  it("merges the Chinese spelling from The Idol Base into the English profile", async () => {
    const db = makeAliasDatabase();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url === "https://www.theidolbase.com/actress/sasaki-aki") {
        return idolBasePage("佐々木あき", ["Sasaki Aki", "佐佐木明希"]);
      }
      if (url.includes("theidolbase.com") || url.includes("javdatabase.com")) return httpResponse(404, "");
      throw new Error(`unexpected fetch ${url}`);
    });

    await metadataService.enrichActressAliases(asClient(db), ["Aki Sasaki", "佐佐木明希"]);

    const { aliases, cache } = db.snapshot();
    expect(aliases["Aki Sasaki"]).toContain("佐佐木明希");
    expect(aliases["Aki Sasaki"]).toContain("佐々木あき");
    expect(cache["Aki Sasaki"]).toEqual(["佐々木あき", "Sasaki Aki", "佐佐木明希"]);
  });

  it("keeps the library's traditional spelling when the site lists the simplified one", async () => {
    const db = makeAliasDatabase();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url === "https://www.theidolbase.com/actress/aiga-mizuki") {
        return idolBasePage("藍芽みずき", ["Aiga Mizuki", "蓝芽水月"]);
      }
      if (url.includes("theidolbase.com") || url.includes("javdatabase.com")) return httpResponse(404, "");
      throw new Error(`unexpected fetch ${url}`);
    });

    await metadataService.enrichActressAliases(asClient(db), ["Mizuki Aiga", "藍芽水月"]);

    expect(db.snapshot().aliases["Mizuki Aiga"]).toContain("藍芽水月");
  });

  it("does not link two profiles through an alias listed on unrelated pages", async () => {
    const db = makeAliasDatabase();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url === "https://www.theidolbase.com/actress/maki-kyoko") {
        return idolBasePage("真木今日子", ["Maki Kyoko", "愛川恭子"]);
      }
      if (url === "https://www.theidolbase.com/actress/ishihara-nozomi") {
        return idolBasePage("石原希望", ["Ishihara Nozomi", "愛川恭子"]);
      }
      if (url.includes("theidolbase.com") || url.includes("javdatabase.com")) return httpResponse(404, "");
      throw new Error(`unexpected fetch ${url}`);
    });

    await metadataService.enrichActressAliases(asClient(db), ["Kyoko Maki", "Nozomi Ishihara", "石原希望"]);

    const { aliases } = db.snapshot();
    expect(aliases["Nozomi Ishihara"]).toContain("石原希望");
    expect(aliases["Nozomi Ishihara"]).not.toContain("愛川恭子");
    expect(aliases["Kyoko Maki"]).not.toContain("石原希望");
    expect(Object.keys(aliases)).not.toContain("石原希望");
  });

  it("links a former stage name by shared movie codes when the name sites miss it", async () => {
    const db = makeAliasDatabase({
      aliases: { "Ayumi Aika": ["愛花あゆみ"] },
      movies: [
        { videoId: "DSOD-080", libraryMode: "normal", actresses: ["Mei Itsukaichi"] },
        { videoId: "DSOD-080", libraryMode: "normal", actresses: ["愛花あゆみ", "大島丈"] },
        { videoId: "EBWH-004", libraryMode: "normal", actresses: ["Mei Itsukaichi"] },
        { videoId: "EBWH-004", libraryMode: "normal", actresses: ["愛花あゆみ"] }
      ]
    });
    fetchMock.mockImplementation(async () => httpResponse(404, ""));

    await metadataService.enrichActressAliases(asClient(db), ["Mei Itsukaichi", "愛花あゆみ"]);

    const { aliases } = db.snapshot();
    expect(aliases["Mei Itsukaichi"]).toContain("愛花あゆみ");
    expect(aliases["Mei Itsukaichi"]).toContain("Ayumi Aika");
    expect(aliases["Ayumi Aika"]).toBeUndefined();
  });
});
