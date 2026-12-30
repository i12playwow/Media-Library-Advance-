import type { Dispatch, SetStateAction } from "react";
import type { DuplicateGroup } from "../../../shared/contracts";

type DesktopApi = NonNullable<typeof window.desktopApi>;
type FailedDeletion = { path: string; error: string };

interface UseDuplicateResolutionOptions {
  desktopApi: DesktopApi | undefined;
  duplicateGroups: DuplicateGroup[];
  duplicateSelections: Record<string, string>;
  setDuplicateGroups: Dispatch<SetStateAction<DuplicateGroup[]>>;
  setStatusMessage: (message: string) => void;
  /** Reload the grid after files or catalog rows were removed. */
  refreshMovies?: () => Promise<void>;
}

function failureMessage(failed: FailedDeletion[]): string {
  return `${failed.length} duplicate file(s) were not deleted: ${failed[0].error}`;
}

export function useDuplicateResolution({
  desktopApi,
  duplicateGroups,
  duplicateSelections,
  setDuplicateGroups,
  setStatusMessage,
  refreshMovies,
}: UseDuplicateResolutionOptions) {
  /** Drop deleted paths from the group so a retry does not re-send them. */
  function applyResultToGroup(group: DuplicateGroup, keepPath: string, failed: FailedDeletion[]): DuplicateGroup | null {
    const failedPaths = new Set(failed.map((entry) => entry.path));
    if (failedPaths.size === 0) return null;
    const remaining = group.files.filter((file) => file.path === keepPath || failedPaths.has(file.path));
    if (remaining.length <= 1) return null;
    return { ...group, files: remaining };
  }

  async function resolveGroup(groupKey: string) {
    if (!desktopApi) return;
    const group = duplicateGroups.find((g) => g.key === groupKey);
    if (!group) return;
    const keepPath = duplicateSelections[groupKey] ?? group.files[0].path;
    const deletePaths = group.files.map((f) => f.path).filter((p) => p !== keepPath);
    // Gentle state lives in the main process; the renderer no longer asserts it.
    const result = await desktopApi.resolveDuplicate(keepPath, deletePaths);
    if (result.deleted > 0) await refreshMovies?.();
    if (result.failed.length > 0) {
      // Keep only the files that are still on disk so a retry works.
      const nextGroup = applyResultToGroup(group, keepPath, result.failed);
      setDuplicateGroups((prev) =>
        nextGroup
          ? prev.map((g) => (g.key === groupKey ? nextGroup : g))
          : prev.filter((g) => g.key !== groupKey)
      );
      setStatusMessage(failureMessage(result.failed));
      return;
    }
    if (result.blocked > 0)
      setStatusMessage(
        `${result.blocked} gentle-library file(s) were kept on disk (unlock to delete).`
      );
    setDuplicateGroups((prev) => prev.filter((g) => g.key !== groupKey));
  }

  async function resolveAll() {
    if (!desktopApi) return;
    const resolvedKeys = new Set<string>();
    let totalDeleted = 0;
    let totalBlocked = 0;
    let failures: FailedDeletion[] | null = null;
    const partialGroups = new Map<string, DuplicateGroup>();
    for (const group of duplicateGroups) {
      const keepPath = duplicateSelections[group.key] ?? group.files[0].path;
      const deletePaths = group.files.map((f) => f.path).filter((p) => p !== keepPath);
      const result = await desktopApi.resolveDuplicate(keepPath, deletePaths);
      totalDeleted += result.deleted;
      totalBlocked += result.blocked;
      if (result.failed.length > 0) {
        failures ??= result.failed;
        const nextGroup = applyResultToGroup(group, keepPath, result.failed);
        if (nextGroup) partialGroups.set(group.key, nextGroup);
        else resolvedKeys.add(group.key);
      } else {
        resolvedKeys.add(group.key);
      }
    }
    setDuplicateGroups((prev) =>
      prev
        .map((g) => partialGroups.get(g.key) ?? g)
        .filter((g) => !resolvedKeys.has(g.key))
    );
    if (totalDeleted > 0) await refreshMovies?.();
    if (failures) {
      setStatusMessage(failureMessage(failures));
      return;
    }
    if (totalBlocked > 0)
      setStatusMessage(
        `${totalBlocked} gentle-library file(s) were kept on disk (unlock to delete).`
      );
  }

  function skipAll() {
    setDuplicateGroups([]);
  }

  return { resolveGroup, resolveAll, skipAll };
}
