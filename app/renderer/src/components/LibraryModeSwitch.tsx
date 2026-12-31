import React from 'react';
import { useT } from "../hooks/useT";
import { useLibraryCounts } from './LibraryCounts';

export function LibraryModeSwitch({
  gentleUnlocked,
  compact = false,
  modeCounts,
}: {
  gentleUnlocked: boolean;
  /** Dock version: just the two mode buttons, no counts or hidden summary. */
  compact?: boolean;
  /** Counts for the current search and format filter, when the view has them. */
  modeCounts?: { normal: number; gentle: number } | null;
}) {
  const api = window.desktopApi;
  const tr = useT();
  const read = () => api?.getLibraryViewMode?.() === 'gentle' && gentleUnlocked ? 'gentle' : 'normal';
  const [mode, setMode] = React.useState(read);
  const totals = useLibraryCounts(gentleUnlocked, mode);

  React.useEffect(() => {
    const update = () => setMode(read());
    window.addEventListener('mla-library-mode', update);
    update();
    return () => window.removeEventListener('mla-library-mode', update);
  }, [gentleUnlocked, api]);

  const change = (next: 'normal' | 'gentle') => {
    if (next === mode || (next === 'gentle' && !gentleUnlocked)) return;
    api?.setLibraryViewMode?.(next);
    setMode(next);
    window.dispatchEvent(new CustomEvent('mla-library-mode', { detail: next }));
    const content = document.querySelector('main.content');
    if (content) content.scrollTop = 0;
  };

  const normalName = tr('library.normalLibrary');
  const gentleName = gentleUnlocked ? tr('library.gentleLibrary') : tr('library.gentleLocked');
  const normalAvailable = modeCounts ? modeCounts.normal : totals?.byMode?.normal.available;
  const gentleAvailable = modeCounts ? modeCounts.gentle : totals?.byMode?.gentle?.available;
  const gentleLabel = gentleUnlocked ? `${gentleAvailable?.toLocaleString() ?? '—'} ${tr('library.movies')}` : tr('library.locked');

  return (
    <div
      className={`library-mode-switch${compact ? ' compact' : ''}`}
      role="group"
      aria-label={tr(compact ? 'dock.librarySwitch' : 'library.switch')}
    >
      <button type="button" aria-label={normalName} aria-pressed={mode === 'normal'} onClick={() => change('normal')}>
        <span className="mode-icon mode-icon-normal" aria-hidden="true" />{tr('library.normal')}
        {!compact && <small>{normalAvailable?.toLocaleString() ?? '—'} {tr('library.movies')}</small>}
      </button>
      <button type="button" aria-label={gentleName} aria-pressed={mode === 'gentle'} disabled={!gentleUnlocked} title={gentleUnlocked ? tr('library.browseGentle') : tr('library.unlockGentle')} onClick={() => change('gentle')}>
        <span className="mode-icon mode-icon-gentle" aria-hidden="true" />{tr('library.gentle')}
        {!compact && <small>{gentleLabel}</small>}
      </button>
      {!compact && (
        <div className="library-summary-detail" aria-hidden="true">
          <span data-count-key="available">{totals?.available?.toLocaleString() ?? '—'}</span>
          <span data-count-key="missing">{totals?.missing?.toLocaleString() ?? '—'}</span>
          <span data-count-key="normal">{totals?.byMode?.normal.cataloged?.toLocaleString() ?? '—'}</span>
          <span data-count-key="gentle">{gentleUnlocked ? (totals?.byMode?.gentle?.cataloged?.toLocaleString() ?? '—') : tr('library.locked')}</span>
        </div>
      )}
    </div>
  );
}
