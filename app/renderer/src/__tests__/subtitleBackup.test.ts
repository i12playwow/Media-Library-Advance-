// @vitest-environment node
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { preserveExistingFile } from "../../../services/subtitleBackup";

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "mla-plus-subtitle-backup-"));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

const exists = (target: string) =>
  fs.access(target).then(
    () => true,
    () => false
  );

describe("preserveExistingFile", () => {
  it("does nothing when the target is absent", async () => {
    const target = path.join(tempRoot, "ABCD-001.zh.srt");

    expect(preserveExistingFile(target)).toBeNull();
    expect(await exists(target)).toBe(false);
  });

  it("renames the existing file to .bak instead of deleting it", async () => {
    const target = path.join(tempRoot, "ABCD-001.zh.srt");
    await fs.writeFile(target, "hand corrected subtitle");

    const backup = preserveExistingFile(target);

    expect(backup).toBe(`${target}.bak`);
    expect(await exists(target)).toBe(false);
    expect(await fs.readFile(`${target}.bak`, "utf8")).toBe("hand corrected subtitle");
  });

  it("never overwrites an earlier backup", async () => {
    const target = path.join(tempRoot, "ABCD-001.zh.srt");
    await fs.writeFile(target, "third");
    await fs.writeFile(`${target}.bak`, "first");

    const backup = preserveExistingFile(target);

    expect(backup).toBe(`${target}.bak-2`);
    expect(await fs.readFile(`${target}.bak`, "utf8")).toBe("first");
    expect(await fs.readFile(`${target}.bak-2`, "utf8")).toBe("third");
  });

  it("refuses instead of deleting when every backup slot is taken", async () => {
    const target = path.join(tempRoot, "ABCD-001.zh.srt");
    await fs.writeFile(target, "current");
    await fs.writeFile(`${target}.bak`, "slot 1");
    for (let index = 2; index <= 99; index += 1) {
      await fs.writeFile(`${target}.bak-${index}`, `slot ${index}`);
    }

    expect(() => preserveExistingFile(target)).toThrow(/backup slots are taken/i);
    // The file that would have been deleted is still there.
    expect(await fs.readFile(target, "utf8")).toBe("current");
  });

  it("keeps a .bak file out of the subtitle extension list", async () => {
    const target = path.join(tempRoot, "ABCD-001.zh.srt");
    await fs.writeFile(target, "old");

    const backup = preserveExistingFile(target);

    expect(path.extname(backup as string)).toBe(".bak");
  });
});
