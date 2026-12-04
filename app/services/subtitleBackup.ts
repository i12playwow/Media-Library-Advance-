import * as fs from "node:fs";
import * as path from "node:path";

const MAX_BACKUPS = 99;

/**
 * Moves an existing file aside instead of deleting it, and returns the path it
 * was moved to (null when there was nothing to move).
 *
 * A previous release called `fs.rmSync(target, { force: true })` before moving a
 * freshly generated subtitle into place, so every regeneration silently
 * destroyed the previous subtitle — including one the user had corrected by
 * hand — with no way back. Renaming is same-volume and cheap, and `.srt.bak` is
 * not one of SUBTITLE_EXTENSIONS, so the backup never appears in the library.
 *
 * Refuses rather than deleting when every backup slot is taken: losing the old
 * file is never an acceptable fallback.
 */
export function preserveExistingFile(targetPath: string): string | null {
  if (!fs.existsSync(targetPath)) return null;

  const directory = path.dirname(targetPath);
  const base = path.basename(targetPath);

  for (let index = 1; index <= MAX_BACKUPS; index += 1) {
    const candidate = path.join(directory, index === 1 ? `${base}.bak` : `${base}.bak-${index}`);
    if (fs.existsSync(candidate)) continue;
    fs.renameSync(targetPath, candidate);
    return candidate;
  }

  throw new Error(
    `Cannot replace "${base}": the file is still in place and all ${MAX_BACKUPS} backup slots are taken.`
  );
}
