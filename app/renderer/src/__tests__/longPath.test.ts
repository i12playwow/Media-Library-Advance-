// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fitPath, forFileSystem, toExtendedLengthPath } from "../../../services/longPath.cjs";

const win32 = process.platform === "win32";

describe("long path handling", () => {
  it("leaves a normal path untouched for the filesystem", () => {
    const short = path.join("C:\\", "library", "movie.mp4");
    expect(forFileSystem(short)).toBe(short);
  });

  it("uses the extended-length form once a path passes the Windows limit", () => {
    const deep = "C:\\" + "folder\\".repeat(40) + "movie.mp4";
    const extended = toExtendedLengthPath(deep);
    if (win32) {
      expect(extended.startsWith("\\\\?\\")).toBe(true);
      expect(forFileSystem(deep)).toBe(extended);
    } else {
      expect(forFileSystem(deep)).toBe(deep);
    }
  });

  it("shortens only a file name that still overflows the extended limit", () => {
    const directory = "C:\\" + "x".repeat(100);
    const name = "a".repeat(33000) + ".mp4";
    const fitted = fitPath(path.join(directory, name));
    if (win32) {
      expect(fitted.shortened).toBe(true);
      expect(fitted.path.endsWith(".mp4")).toBe(true);
      expect(toExtendedLengthPath(fitted.path).length).toBeLessThanOrEqual(32000);
      expect(path.dirname(fitted.path)).toBe(path.dirname(path.join(directory, name)));
    } else {
      expect(fitted.shortened).toBe(false);
    }
  });

  it("keeps a merely long path unchanged, because the extended form can hold it", () => {
    const long = "C:\\" + "folder\\".repeat(40) + "movie.mp4";
    const fitted = fitPath(long);
    expect(fitted.shortened).toBe(false);
    expect(fitted.path).toBe(long);
  });
});
