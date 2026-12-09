// @vitest-environment node
// Local poster extraction failed for real videos whose capture uses limited-
// range (tv) YUV: ffmpeg's MJPEG encoder rejects it in strict mode. Other
// captures have an edit list with no keyframe at timestamp 0, so seeking to
// the capture offset produced zero frames. Both failures leave a movie with
// poster_source=none even though its file is perfectly playable.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../../../..");
const source = fs.readFileSync(path.join(repoRoot, "app", "services", "metadataService.ts"), "utf8");

function extractArgs(): string {
  const start = source.indexOf("const captureOffset = await resolveCaptureOffset");
  expect(start, "local poster extraction builds ffmpeg attempts").toBeGreaterThan(-1);
  const end = source.indexOf("return null;", start);
  expect(end, "the attempt block closes").toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("local poster extraction ffmpeg arguments", () => {
  const args = extractArgs();

  it("converts limited-range YUV to a JPEG-compatible full-range format", () => {
    expect(args).toContain("scale=640:-2,format=yuvj420p");
  });

  it("ignores broken edit lists before seeking to the capture offset", () => {
    expect(args).toContain('"-ignore_editlist"');
    expect(args).toContain('"1"');
    const editAt = args.indexOf('"-ignore_editlist"');
    const ssAt = args.indexOf('"-ss"');
    const inputAt = args.indexOf('"-i"');
    expect(editAt, "the flag exists").toBeGreaterThan(-1);
    expect(editAt, "the flag applies before the seek").toBeLessThan(ssAt);
    expect(ssAt, "the seek applies to the input").toBeLessThan(inputAt);
  });

  it("falls back across seek strategies for non-MP4 containers", () => {
    // -ignore_editlist is a mov-demuxer option; passing it to a .mp4 file
    // that is actually MPEG-TS fails outright. Output-side seek then covers
    // TS, and a first-frame capture covers everything else.
    expect(args).toContain("const attempts");
    expect(args.match(/\["-y"/g)?.length, "three extraction attempts").toBe(3);
    expect(args).toContain("for (const args of attempts)");
    expect(args).toContain("stat.size > 0");
  });
});
