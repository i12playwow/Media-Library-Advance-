// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../services/metadataService", () => ({
  resolveOnlineMovieMetadata: vi.fn(async () => null)
}));

let moveFile: typeof import("../../../services/fileService").moveFile;

beforeAll(async () => {
  ({ moveFile } = await import("../../../services/fileService"));
});

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-move-guard-"));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

const write = (name: string, body: string) => fs.writeFile(path.join(tempRoot, name), body);

describe("moveFile overwrite guard", () => {
  it("moves the file when the destination is free", async () => {
    await write("source.mp4", "payload");
    const target = path.join(tempRoot, "target.mp4");

    await moveFile(path.join(tempRoot, "source.mp4"), target);

    expect(await fs.readFile(target, "utf8")).toBe("payload");
    await expect(fs.access(path.join(tempRoot, "source.mp4"))).rejects.toThrow();
  });

  it("refuses to overwrite an existing file and leaves both intact", async () => {
    await write("source.mp4", "the one being moved");
    await write("target.mp4", "the one already there");
    const source = path.join(tempRoot, "source.mp4");
    const target = path.join(tempRoot, "target.mp4");

    await expect(moveFile(source, target)).rejects.toThrow(/already exists/i);

    expect(await fs.readFile(source, "utf8")).toBe("the one being moved");
    expect(await fs.readFile(target, "utf8")).toBe("the one already there");
  });

  it("allows a move onto its own path", async () => {
    await write("same.mp4", "payload");
    const same = path.join(tempRoot, "same.mp4");

    await expect(moveFile(same, same)).resolves.toBeUndefined();
    expect(await fs.readFile(same, "utf8")).toBe("payload");
  });

  it("reports a missing source instead of silently doing nothing", async () => {
    const missing = path.join(tempRoot, "gone.mp4");
    const target = path.join(tempRoot, "target.mp4");

    await expect(moveFile(missing, target)).rejects.toThrow();
  });
});
