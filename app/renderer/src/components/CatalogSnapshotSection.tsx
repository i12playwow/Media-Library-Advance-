import { useEffect, useState } from "react";
import type { CatalogSnapshotFile, CatalogSnapshotRestoreResult, CatalogSnapshotWriteResult } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

/** Settings panel for the small backup: one compressed catalog file the user
 *  can keep anywhere (USB stick, cloud folder) and restore from. It is the
 *  cheap safety net next to the full media copy — a few MB, not a second
 *  copy of the library — and it can be re-applied without touching videos. */
export function CatalogSnapshotSection() {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };

  const [busy, setBusy] = useState<"saving" | "restoring" | null>(null);
  const [saved, setSaved] = useState<CatalogSnapshotWriteResult | null>(null);
  const [restored, setRestored] = useState<CatalogSnapshotRestoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [known, setKnown] = useState<CatalogSnapshotFile[] | null>(null);
  const [lastFolder, setLastFolder] = useState<string | null>(null);

  // Snapshots are saved wherever the user points us. Remember the last folder
  // in this session so "save" then "restore" does not ask twice.
  useEffect(() => {
    if (!lastFolder) return;
    let alive = true;
    window.desktopApi
      .snapshotList(lastFolder)
      .then((files) => {
        if (alive) setKnown(files);
      })
      .catch(() => {
        if (alive) setKnown(null);
      });
    return () => {
      alive = false;
    };
  }, [lastFolder, saved]);

  const takeSnapshot = async () => {
    if (busy) return;
    setError(null);
    setRestored(null);
    setBusy("saving");
    try {
      const folder = await window.desktopApi.backupPickDestination();
      if (!folder) return;
      setLastFolder(folder);
      const outcome = await window.desktopApi.snapshotWrite({ destination: folder });
      if (outcome.ok) {
        setSaved(outcome);
        setKnown(await window.desktopApi.snapshotList(folder));
      } else {
        setError(outcome.error ?? tr("backup.snapshotInspectFailed", { error: "" }));
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setBusy(null);
    }
  };

  const restoreSnapshot = async () => {
    if (busy) return;
    setError(null);
    setSaved(null);
    try {
      const file = await window.desktopApi.pickSnapshotFile();
      if (!file) return;
      const inspected = await window.desktopApi.snapshotInspect(file);
      if (!inspected.ok || !inspected.summary) {
        setError(tr("backup.snapshotInspectFailed", { error: inspected.error ?? "" }));
        return;
      }
      // A snapshot taken in a locked session holds Normal rows only, so the
      // confirm text must promise less: Gentle titles survive the restore.
      const confirmKey = inspected.summary.gentleIncluded
        ? "backup.snapshotRestoreConfirm"
        : "backup.snapshotRestoreConfirmNormal";
      const confirmed = window.confirm(tr(confirmKey, { count: inspected.summary.movies }));
      if (!confirmed) return;
      setBusy("restoring");
      const outcome = await window.desktopApi.snapshotRestore(file);
      if (outcome.ok) setRestored(outcome);
      else setError(tr("backup.snapshotInspectFailed", { error: outcome.error ?? "" }));
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : String(restoreError));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="panel">
      <p className="eyebrow">{tr("backup.snapshotEyebrow")}</p>
      <h3>{tr("backup.snapshotTitle")}</h3>
      <p className="subtle">{tr("backup.snapshotHelp")}</p>

      <div className="inline-actions">
        <button className="primary-button" disabled={busy !== null} onClick={() => void takeSnapshot()} type="button">
          {busy === "saving" ? tr("backup.snapshotSaving") : tr("backup.snapshotTake")}
        </button>
        <button className="secondary-button" disabled={busy !== null} onClick={() => void restoreSnapshot()} type="button">
          {busy === "restoring" ? tr("backup.snapshotRestoring") : tr("backup.snapshotRestore")}
        </button>
      </div>

      {saved?.ok && (
        <p className="subtle" aria-live="polite">
          {tr("backup.snapshotSaved", { count: saved.movies, size: formatBytes(saved.bytes), path: saved.path ?? "" })}
        </p>
      )}
      {restored?.ok && (
        <p className="subtle" aria-live="polite">
          {tr("backup.snapshotRestored", { movies: restored.movies, subtitles: restored.subtitles })}
        </p>
      )}
      {known && known.length > 0 && <p className="subtle">{tr("backup.snapshotKept", { count: known.length })}</p>}
      {known && known.length === 0 && <p className="subtle">{tr("backup.snapshotNone")}</p>}

      {error && (
        <p className="subtle" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
