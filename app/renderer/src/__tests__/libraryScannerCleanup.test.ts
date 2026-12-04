// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupDirectory } from "../../../services/libraryScanner";

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-cleanup-"));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

const exists = (target: string) =>
  fs.access(target).then(
    () => true,
    () => false
  );

describe("cleanupDirectory", () => {
  it("removes a folder the move left empty", async () => {
    const folder = path.join(tempRoot, "moved-out");
    await fs.mkdir(folder);

    await cleanupDirectory(folder);

    expect(await exists(folder)).toBe(false);
  });

  it("keeps a folder that received a file after the move, and keeps the file", async () => {
    const folder = path.join(tempRoot, "busy");
    await fs.mkdir(folder);
    const arrived = path.join(folder, "downloaded-later.mp4");
    await fs.writeFile(arrived, "must survive");

    await cleanupDirectory(folder);

    expect(await exists(folder)).toBe(true);
    expect(await fs.readFile(arrived, "utf8")).toBe("must survive");
  });

  it("removes a folder holding only Explorer junk", async () => {
    const folder = path.join(tempRoot, "junk-only");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Thumbs.db"), "junk");
    await fs.writeFile(path.join(folder, "desktop.ini"), "junk");

    await cleanupDirectory(folder);

    expect(await exists(folder)).toBe(false);
  });

  it("keeps a folder that holds junk plus a real file", async () => {
    const folder = path.join(tempRoot, "mixed");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "Thumbs.db"), "junk");
    const kept = path.join(folder, "keep.srt");
    await fs.writeFile(kept, "subtitle");

    await cleanupDirectory(folder);

    expect(await exists(kept)).toBe(true);
    expect(await exists(path.join(folder, "Thumbs.db"))).toBe(true);
  });

  it("does nothing when the folder is already gone", async () => {
    await expect(cleanupDirectory(path.join(tempRoot, "never-existed"))).resolves.toBeUndefined();
  });
});
