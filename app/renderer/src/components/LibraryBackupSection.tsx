import { useEffect, useRef, useState } from "react";
import type { BackupManifestResult, BackupProgress, BackupResult, BackupSummary } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

/** Settings panel for "Back up all movies": copies every catalogued file
 *  (video, subtitles, NFO sidecar) into one folder outside the library,
 *  reports progress while it runs, resumes by re-running, and can be
 *  cancelled part-way without losing what was already copied. */
export function LibraryBackupSection(props: { selectedIds?: string[] }) {
  const selectedIds = props.selectedIds;
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };

  const scopeIds = selectedIds && selectedIds.length > 0 ? selectedIds : undefined;
  const scopeIdsRef = useRef(scopeIds);
  scopeIdsRef.current = scopeIds;
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const [result, setResult] = useState<BackupResult | null>(null);
  const [running, setRunning] = useState(false);
  const [manifest, setManifest] = useState<BackupManifestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scopeKey = scopeIds ? scopeIds.join(",") : "all";

  useEffect(() => {
    let alive = true;
    window.desktopApi
      .backupSummary(scopeIdsRef.current)
      .then((next) => {
        if (alive) setSummary(next);
      })
      .catch(() => {
        if (alive) setSummary(null);
      });
    return () => {
      alive = false;
    };
    // Re-query only when the scope changes; the id array is a fresh object
    // on every render, so keying on it directly would loop.
  }, [scopeKey]);

  useEffect(() => window.desktopApi.onBackupProgress((next) => setProgress(next)), []);

  const pickDestination = async () => {
    try {
      const folder = await window.desktopApi.backupPickDestination();
      if (folder) setDestination(folder);
    } catch (pickError) {
      setError(pickError instanceof Error ? pickError.message : String(pickError));
    }
  };

  const start = async () => {
    if (!destination || running) return;
    setError(null);
    setResult(null);
    setProgress(null);
    setRunning(true);
    try {
      const outcome = await window.desktopApi.backupRun({ destination, movieIds: scopeIds });
      setResult(outcome);
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : String(runError));
    } finally {
      setRunning(false);
    }
  };

  const cancel = async () => {
    try {
      await window.desktopApi.backupCancel();
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : String(cancelError));
    }
  };

  const exportManifest = async () => {
    if (!destination || running) return;
    setError(null);
    try {
      const outcome = await window.desktopApi.backupExportManifest({ destination, movieIds: scopeIdsRef.current });
      if (outcome.ok) setManifest(outcome);
      else setError(outcome.error);
    } catch (manifestError) {
      setError(manifestError instanceof Error ? manifestError.message : String(manifestError));
    }
  };

  const total = progress?.total ?? summary?.total ?? 0;
  const processed = progress?.processed ?? 0;
  const percent = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

  return (
    <div className="panel">
      <p className="eyebrow">{tr("backup.eyebrow")}</p>
      <h3>{tr("backup.title")}</h3>
      <p className="subtle">{tr("backup.help")}</p>

      <ul className="plain-list">
        <li>
          {scopeIds
            ? tr("backup.scopeSelected", { count: scopeIds.length })
            : tr("backup.scopeAll", { count: summary?.total ?? 0 })}
        </li>
        {summary && !summary.gentleUnlocked && <li>{tr("backup.gentleLocked")}</li>}
        <li>{destination ? tr("backup.destination", { path: destination }) : tr("backup.noDestination")}</li>
      </ul>

      <div className="inline-actions">
        <button className="secondary-button" disabled={running} onClick={() => void pickDestination()} type="button">
          {tr("backup.chooseFolder")}
        </button>
        <button className="primary-button" disabled={running || !destination || total === 0} onClick={() => void start()} type="button">
          {running ? tr("backup.running") : tr("backup.start")}
        </button>
        {running && (
          <button className="ghost-button" onClick={() => void cancel()} type="button">
            {tr("backup.cancel")}
          </button>
        )}
      </div>

      <p className="subtle">{tr("backup.manifestHelp")}</p>
      <div className="inline-actions">
        <button className="secondary-button" disabled={running || !destination} onClick={() => void exportManifest()} type="button">
          {tr("backup.exportManifest")}
        </button>
      </div>
      {manifest?.ok && (
        <p className="subtle" aria-live="polite">
          {tr("backup.manifestSaved", { count: manifest.movies, size: formatBytes(manifest.bytes), path: manifest.path ?? "" })}
        </p>
      )}

      {running && (
        <div aria-live="polite">
          <p className="subtle">
            {tr("backup.progress", { processed, total, percent })}
            {progress?.currentTitle ? ` — ${progress.currentTitle}` : ""}
          </p>
          <progress aria-label={tr("backup.title")} value={processed} max={Math.max(total, 1)} />
          <p className="subtle">{tr("backup.bytesCopied", { size: formatBytes(progress?.bytesCopied ?? 0) })}</p>
        </div>
      )}

      {result && (
        <div aria-live="polite">
          <p className="subtle">
            {result.cancelled
              ? tr("backup.cancelled", { copied: result.copied })
              : result.ok
                ? tr("backup.finished", { copied: result.copied, skipped: result.skipped })
                : tr("backup.finishedWithFailures", { copied: result.copied, skipped: result.skipped, failed: result.failed.length })}
            {" — "}
            {tr("backup.missing", { count: result.missing })}
          </p>
          {result.failed.length > 0 && (
            <ul className="plain-list">
              {result.failed.slice(0, 10).map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.title}</strong> <span style={{ wordBreak: "break-all" }}>{entry.error}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <p className="subtle" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
