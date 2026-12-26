// @vitest-environment node
// Pure regex extraction over shared/videoId: no DOM, so no happy-dom needed.
import { describe, expect, it } from "vitest";
import {
  extractStrictJavVideoIdCandidates,
  extractVideoId,
  extractVideoIdCandidates,
  extractVideoIdFromPath
} from "../../../shared/videoId";

describe("videoId extraction", () => {
  it("keeps strict JAV IDs from clean movie titles", () => {
    expect(extractStrictJavVideoIdCandidates("WAAA-1403")).toEqual(["WAAA-1403"]);
  });

  it("ignores title noise when extracting strict JAV IDs", () => {
    expect(
      extractStrictJavVideoIdCandidates("Best of WAAA-1403 uncensored trailer 2024")
    ).toEqual(["WAAA-1403"]);
  });

  it("does not promote loose numeric text to strict IDs", () => {
    expect(extractStrictJavVideoIdCandidates("Trailer 2024 special")).toEqual([]);
  });

  it("still keeps loose extraction available for broader matching", () => {
    expect(extractVideoIdCandidates("WAAA 1403 sample")).toContain("WAAA-1403");
  });
});

describe("real-world release naming", () => {
  it("reads digit-bearing studio prefixes", () => {
    // `T28` mixes a letter and digits, which a plain [A-Z] prefix rejects.
    expect(extractVideoId("T28-596")).toBe("T28-596");
    expect(extractVideoId("T28-304 Soaked Office Lady")).toBe("T28-304");
    expect(extractVideoId("702NSBB-001 [SSS Class Beauty]")).toBe("702NSBB-001");
  });

  it("reads numeric-first uncensored prefixes", () => {
    expect(extractVideoId("300MIUM-1483")).toBe("300MIUM-1483");
    expect(extractVideoId("390jac-178-ubw")).toBe("390JAC-178");
    expect(extractVideoId("586HNHU-0217-UB")).toBe("586HNHU-0217");
  });

  it("reads single-letter prefixes", () => {
    expect(extractVideoId("t-38004-ub")).toBe("T-38004");
  });

  it("strips release-site watermarks instead of reading the hostname", () => {
    // The bug this guards: `hhd800.com@SNIS-123` used to yield `HHD-800`.
    expect(extractVideoId("hhd800.com@SNIS-123")).toBe("SNIS-123");
    expect(extractVideoId("supjav.com@586HNHU-0217-UB")).toBe("586HNHU-0217");
  });

  it("does not treat a decoration suffix as part of the code", () => {
    expect(extractVideoId("SSIS-001-C")).toBe("SSIS-001");
  });

  it("reads Chinese and Taiwanese studio codes", () => {
    expect(extractVideoId("MTVQ7-EP1-1 情人劫密室逃脫 EP1 節目篇 沈娜娜")).toBe("MTVQ7-EP1-1");
    expect(extractVideoId("MD-0123")).toBe("MD-0123");
    expect(extractVideoId("MDX-0123 麻豆傳媒")).toBe("MDX-0123");
    expect(extractVideoId("SWAG-1234")).toBe("SWAG-1234");
    expect(extractVideoId("JVID-123")).toBe("JVID-123");
    expect(extractVideoId("TWAV-001")).toBe("TWAV-001");
  });

  it("leaves titles without a code unidentified rather than inventing one", () => {
    expect(extractVideoId("我的美少女健身教練 梁佳芯")).toBeNull();
    expect(extractVideoId("中秋大團聚 孟若羽")).toBeNull();
  });

  it("does not turn a European release year into a movie code", () => {
    expect(extractVideoId("Amelie.2001.1080p.BluRay.x264-GROUP")).toBeNull();
    expect(extractVideoId("Intouchables 2011 FRENCH 720p WEB-DL")).toBeNull();
    expect(extractVideoId("Das Boot 1981 1080p BluRay x264")).toBeNull();
    expect(extractVideoId("Amelie (2001)")).toBeNull();
    expect(extractVideoId("Le.Fabuleux.Destin.dAmelie.Poulain.(2001)")).toBeNull();
  });

  it("does not turn a number in a European title into a movie code", () => {
    expect(extractVideoId("Apollo 13 1995 1080p BluRay x264-GROUP")).toBeNull();
    expect(extractVideoId("Oceans 11 2001 1080p BluRay")).toBeNull();
    expect(extractVideoId("The 100 2014 1080p WEB-DL")).toBeNull();
  });

  it("still reads a hyphenated JAV code next to a year", () => {
    expect(extractVideoId("SSIS-123 2020 1080p")).toBe("SSIS-123");
  });
});

describe("path-aware extraction", () => {
  it("uses the parent folder when the filename is opaque", () => {
    // Real library shape: HLS-style segments named after timestamps.
    expect(extractVideoIdFromPath("C:/lib/snos-382-uncensored-leak/001011.mp4")).toBe("SNOS-382");
    expect(extractVideoIdFromPath("C:/lib/ABP-123/movie.mkv")).toBe("ABP-123");
  });

  it("prefers the filename over the folder", () => {
    expect(extractVideoIdFromPath("C:/lib/WAAA-1403/WAAA-1403.mp4")).toBe("WAAA-1403");
  });

  it("refuses to invent a code from a temp or placeholder folder", () => {
    // `import-test-qWIR85` previously produced the bogus code `QWIR-85`.
    expect(extractVideoIdFromPath("C:/tmp/import-test-qWIR85/Sample Movie.mkv")).toBeNull();
    expect(extractVideoIdFromPath("C:/lib/New folder/Warmup Page.mp4")).toBeNull();
    expect(extractVideoIdFromPath("C:/lib/Videos/連續性愛 Rikana.mp4")).toBeNull();
  });
});
