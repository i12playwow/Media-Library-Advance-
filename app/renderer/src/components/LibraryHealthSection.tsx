import { useCallback, useEffect, useState } from "react";
import type { FtsHealth, MovieRecord } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface MissingActionState {
  busyId: string | null;
}

/** Settings panel for library health: the periodic missing-file sweep,
 *  the search-index (FTS trigram) readout, and per-movie relink/forget
 *  actions for entries whose source file has disappeared. */
export function LibraryHealthSection() {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  const formatStamp = (iso: string | null): string => {
    if (!iso) {
      return tr("health.never");
    }
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
  };
  const [health, setHealth] = useState<FtsHealth | null>(null);
  const [missing, setMissing] = useState<MovieRecord[]>([]);
  const [checking, setChecking] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [removingPortrait, setRemovingPortrait] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<MissingActionState["busyId"]>(null);

  const refresh = useCallback(async () => {
    setChecking(true);
    try {
      // One sweep both fresh-stats the library (returning the missing list)
      // and re-syncs the search index, so the health readout that follows
      // reflects the same pass.
      const missingMovies = await window.desktopApi.sweepMissingMovies();
      const nextHealth = await window.desktopApi.getFtsHealth();
      setMissing(missingMovies);
      setHealth(nextHealth);
      setStatus(
        missingMovies.length > 0
          ? tr(missingMovies.length === 1 ? "health.sweepMissingOne" : "health.sweepMissingMany", { count: missingMovies.length })
          : tr("health.sweepClean")
      );
    } catch {
      setStatus(tr("health.sweepFailed"));
    } finally {
      setChecking(false);
    }
  }, [uiLanguage]);

  useEffect(() => {
    void refresh();
    // The sweep itself is language-independent; only its wording follows the UI.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      const rebuilt = await window.desktopApi.rebuildFtsIndex();
      const nextHealth = await window.desktopApi.getFtsHealth();
      setHealth(nextHealth);
      setStatus(
        rebuilt
          ? tr("health.rebuilt", { indexed: nextHealth.ftsCount, total: nextHealth.movieCount })
          : tr("health.rebuildSkipped")
      );
    } catch {
      setStatus(tr("health.rebuildFailed"));
    } finally {
      setRebuilding(false);
    }
  };

  // Probes every catalogued source file, then removes only portrait entries
  // from the database. The confirmation dialog in main states that no file on
  // disk is touched.
  const handleRemovePortrait = async () => {
    if (removingPortrait) return;
    setRemovingPortrait(true);
    setStatus(tr("health.portraitScanning"));
    try {
      const result = await window.desktopApi.removePortraitMovies();
      if (result.cancelled) {
        setStatus(tr("health.portraitCancelled"));
        return;
      }
      if (result.removed.length === 0) {
        setStatus(tr("health.portraitNone", { probed: result.probed, total: result.total }));
        return;
      }
      setStatus(tr("health.portraitRemoved", { count: result.removed.length, missing: result.missing, unreadable: result.unreadable }));
      await refresh();
    } catch {
      setStatus(tr("health.portraitFailed"));
    } finally {
      setRemovingPortrait(false);
    }
  };

  const handleRelink = async (movie: MovieRecord) => {
    if (busyId) {
      return;
    }
    setBusyId(movie.id);
    try {
      const result = await window.desktopApi.relinkMissingMovie(movie.id);
      if (result.ok) {
        setStatus(tr("health.relinked", { title: movie.title, path: result.sourcePath ?? "" }));
        await refresh();
      } else if (result.error) {
        setStatus(result.error);
      }
      // Cancelled pickers change nothing.
    } catch {
      setStatus(tr("health.relinkFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const handleForget = async (movie: MovieRecord) => {
    if (busyId) {
      return;
    }
    if (!window.confirm(tr("health.forgetConfirm", { title: movie.title }))) {
      return;
    }
    setBusyId(movie.id);
    try {
      const result = await window.desktopApi.forgetMissingMovie(movie.id);
      setStatus(result.deleted ? tr("health.forgotten", { title: movie.title }) : tr("health.notMissingAnymore"));
      await refresh();
    } catch {
      setStatus(tr("health.forgetFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const recentSweeps = health?.recentSweeps.slice(0, 5) ?? [];

  return (
    <div className="panel">
      <p className="eyebrow">{tr("health.eyebrow")}</p>
      <h3>{tr("health.title")}</h3>
      <p className="subtle">{tr("health.help")}</p>

      <ul className="plain-list">
        <li>
          {tr("health.index")}{" "}
          {health
            ? health.available
              ? tr("health.indexActive")
              : tr("health.indexUnavailable")
            : tr("health.loading")}
        </li>
        {health?.available && (
          <li>
            {tr("health.indexed", { indexed: health.ftsCount, total: health.movieCount })}
            {health.ftsCount !== health.movieCount ? tr("health.outOfSync") : ""}
          </li>
        )}
        <li>{tr("health.lastSweep", { when: formatStamp(health?.lastSweepAt ?? null) })}</li>
        <li>{tr("health.lastRebuild", { when: formatStamp(health?.lastRebuildAt ?? null) })}</li>
      </ul>

      {recentSweeps.length > 0 && (
        <ul className="plain-list">
          {recentSweeps.map((sample, index) => (
            <li key={`${sample.at}-${index}`}>
              {tr(sample.changedRows === 1 ? "health.sweepSampleOne" : "health.sweepSampleMany", {
                when: formatStamp(sample.at),
                ms: sample.durationMs,
                count: sample.changedRows
              })}
            </li>
          ))}
        </ul>
      )}

      <div className="inline-actions">
        <button
          className="secondary-button"
          disabled={checking || rebuilding}
          onClick={() => void refresh()}
          type="button"
        >
          {checking ? tr("health.sweeping") : tr("health.checkNow")}
        </button>
        <button
          className="secondary-button"
          disabled={checking || rebuilding}
          onClick={() => void handleRebuild()}
          type="button"
        >
          {rebuilding ? tr("health.rebuilding") : tr("health.rebuild")}
        </button>
        <button
          className="secondary-button"
          disabled={checking || rebuilding || removingPortrait}
          onClick={() => void handleRemovePortrait()}
          type="button"
        >
          {removingPortrait ? tr("health.portraitScanning") : tr("health.portraitRemove")}
        </button>
      </div>
      {status && (
        <p className="subtle" aria-live="polite">
          {status}
        </p>
      )}

      <h3 style={{ marginTop: "0.75rem" }}>{tr("health.missingTitle")}</h3>
      {missing.length === 0 ? (
        <p className="muted-inline">{tr("health.noneMissing")}</p>
      ) : (
        <ul className="plain-list">
          {missing.map((movie) => (
            <li key={movie.id}>
              <strong>{movie.displayName ?? movie.title}</strong>
              <span style={{ wordBreak: "break-all" }}>{movie.sourcePath}</span>
              <span className="inline-actions">
                <button
                  className="secondary-button"
                  disabled={busyId !== null}
                  onClick={() => void handleRelink(movie)}
                  type="button"
                >
                  {busyId === movie.id ? tr("health.working") : tr("health.relink")}
                </button>
                <button
                  className="ghost-button"
                  disabled={busyId !== null}
                  onClick={() => void handleForget(movie)}
                  type="button"
                >
                  {tr("health.forget")}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
