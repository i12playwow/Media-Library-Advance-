import React from 'react';
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";
type Counts = { cataloged: number; available: number | null; missing: number | null; normal: number; gentle: number | null; byMode?: { normal:{cataloged:number;available:number|null}; gentle:{cataloged:number;available:number|null}|null }; scope: 'all' | 'normal' };

let cachedCounts: Counts | null = null;
let cachedAt = 0;
let pendingRequest: Promise<Counts> | null = null;
const CACHE_MS = 15_000;

function fetchCounts(): Promise<Counts> | null {
  const api = window.desktopApi;
  if (!api?.librarySummary) return null;
  if (pendingRequest) return pendingRequest;
  pendingRequest = api.librarySummary().then((value) => {
    cachedCounts = value;
    cachedAt = Date.now();
    return value;
  }).finally(() => { pendingRequest = null; });
  return pendingRequest;
}

export function useLibraryCounts(gentleUnlocked: boolean, revision: unknown) {
  const [data, setData] = React.useState<Counts | null>(() => cachedCounts);
  const lastGentle = React.useRef(gentleUnlocked);
  React.useEffect(() => {
    let active = true;
    // The detached player window loads this same bundle but cannot call
    // movies:summary (its sender is not the main window) — skip polling.
    if (new URLSearchParams(window.location.search).has('playerWindow')) return;
    // When gentleUnlocked flips, the cached counts are stale (wrong scope) —
    // always refetch instead of returning the old cached value.
    const gentleChanged = lastGentle.current !== gentleUnlocked;
    lastGentle.current = gentleUnlocked;
    const request = (!gentleChanged && Date.now() - cachedAt < CACHE_MS && cachedCounts)
      ? Promise.resolve(cachedCounts)
      : fetchCounts();
    void request?.then(value => { if (active) setData(value); }).catch(() => {});
    return () => { active = false; };
  },[gentleUnlocked,revision]);
  return data && ((data.scope === 'all') === gentleUnlocked) ? data : null;
}
export function LibraryCounts({ gentleUnlocked, loaded, shown, matched, grouped }: { gentleUnlocked: boolean; loaded: number; shown: number; matched: number; grouped: boolean }) {
  const { uiLanguage } = useUiPreferences();
  return <section className="library-counts" aria-label={t("library.counts", uiLanguage)}><p className="library-counts-display" aria-live="polite">{shown.toLocaleString()} {t("library.posterCardsShown", uiLanguage)}</p></section>;
}
