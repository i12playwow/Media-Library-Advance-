import { useCallback, useEffect, useRef, useState } from "react";
import type { GuardsChainSegmentsResult, GuardsChainState } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

function shortDigest(digest: string): string {
  return `${digest.slice(0, 12)}…${digest.slice(-6)}`;
}

// Human-readable age next to each breakdown item's timestamp, computed
// against a configurable `now` (defaults to real time) so tests stay
// deterministic. Future timestamps clamp to "just now"; unparseable ones
// degrade to an em dash rather than NaN.
function ageOf(timestamp: string, tr: (key: string, values?: Record<string, string | number>) => string, now: Date = new Date()): string {
  const then = new Date(timestamp).getTime();
  if (!Number.isFinite(then)) return "—";
  const seconds = Math.max(0, Math.round((now.getTime() - then) / 1000));
  if (seconds < 60) return tr("guards.justNow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return tr("guards.minutesAgo", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tr("guards.hoursAgo", { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return tr(days === 1 ? "guards.dayAgo" : "guards.daysAgo", { count: days });
  const months = Math.floor(days / 30);
  if (months < 12) return tr(months === 1 ? "guards.monthAgo" : "guards.monthsAgo", { count: months });
  const years = Math.floor(months / 12);
  return tr(years === 1 ? "guards.yearAgo" : "guards.yearsAgo", { count: years });
}

export function GuardsChainCard(props: {
  state: GuardsChainState | null;
  chain?: GuardsChainSegmentsResult | null;
  error?: string | null;
  onRefresh?: () => void;
  now?: Date;
}) {
  const { state, chain, error, onRefresh, now } = props;
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  const showSegments = chain?.status === "verified" || chain?.status === "unverified";
  const unverified = chain?.status === "unverified";
  return (
    <div className="panel">
      <p className="eyebrow">{tr("guards.eyebrow")}</p>
      <h3>{tr("guards.heading")}</h3>
      {error ? (
        <p className="subtle">{tr("guards.unavailable", { error })}</p>
      ) : state === null ? (
        <p className="subtle">{tr("guards.verifying")}</p>
      ) : (
        <ul className="plain-list">
          <li>
            {tr("guards.integrity")}{" "}
            <strong>{state.ok ? tr("guards.verified") : tr("guards.failure")}</strong>{" "}
            {state.ok ? tr("guards.okDetail") : tr("guards.failDetail")}
          </li>
          <li>{tr("guards.segments", { count: state.segments })}</li>
          <li>{tr("guards.entries", { count: state.entries })}</li>
          <li>
            {tr("guards.tip")}{" "}
            {state.tipDigest ? (
              <code title={state.tipDigest}>{shortDigest(state.tipDigest)}</code>
            ) : (
              "—"
            )}
          </li>
          <li>{tr("guards.lastRun", { value: state.lastRun ?? "—" })}</li>
          <li>{tr("guards.verifiedAt", { value: state.verifiedAt })}</li>
        </ul>
      )}
      {unverified ? (
        <p className="subtle">⚠ {tr("guards.unverified")}</p>
      ) : null}
      {showSegments && chain.segments && chain.segments.length > 0 ? (
        <ul className="plain-list">
          {chain.segments ? (
            <>
              {chain.segments.map((segment, index) => (
            <li key={index}>
              <code title={segment.digest}>{segment.digest.slice(0, 12)}</code>{" "}
              <span className="subtle">
                {segment.kind === "entry" ? tr("guards.drillEntry") : tr("guards.ciBatch")} · {tr("guards.entriesAt", { count: segment.entriesAtChain })}
              </span>
              <ul>
                {segment.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    {item.timestamp} — {item.verdict === "holds" ? tr("guards.holds") : tr("guards.broken")}{" "}
                    <span className="subtle">({item.kind === "ci" ? tr("guards.kindCi") : tr("guards.kindDrill")})</span>
                    <span className="subtle"> · {ageOf(item.timestamp, tr, now)}</span>
                  </li>
                ))}
              </ul>
            </li>
              ))}
            </>
          ) : null}
        </ul>
      ) : null}
      {onRefresh ? (
        <div className="inline-actions">
          <button className="ghost-button" type="button" onClick={onRefresh}>
            {tr("guards.refresh")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function GuardsChainSection() {
  // Poll every 30s while mounted, so a tampered log turns the card red
  // without a manual refresh. The in-flight guard prevents overlapping
  // fetches when a poll lands while a Re-verify request is still running.
  const POLL_INTERVAL_MS = 30_000;
  const refreshInFlight = useRef(false);
  const [state, setState] = useState<GuardsChainState | null>(null);
  const [chain, setChain] = useState<GuardsChainSegmentsResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    Promise.all([
      window.desktopApi.getGuardsChainState(),
      window.desktopApi.listGuardsChainSegments()
    ])
      .then(([nextState, nextChain]) => {
        refreshInFlight.current = false;
        setState(nextState);
        setChain(nextChain);
        setError(null);
      })
      .catch((err: unknown) => {
        refreshInFlight.current = false;
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Re-verify every 30s while Settings is open, so a tampered log turns
  // the card red without a manual refresh.
  useEffect(() => {
    const id = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  return (
    <GuardsChainCard state={state} chain={chain} error={error} onRefresh={refresh} />
  );
}
