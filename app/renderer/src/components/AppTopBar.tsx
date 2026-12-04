import { useEffect, useRef, useState } from "react";
import type { MediaProcessingQueueState, ScanProgress } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface InvalidFileEntry {
  path: string;
  reason: string;
  status: string;
}

interface AppTopBarProps {
  searchInput: string;
  onSearchChange: (value: string) => void;
  isScanning: boolean;
  gentleUnlocked: boolean;
  scanProgress: ScanProgress | null;
  scanStageLabel: string;
  processingQueue: MediaProcessingQueueState;
  lastScanSummaryInvalidFiles: InvalidFileEntry[];
  getRejectedStatusLabel: (status: "incomplete" | "corrupt" | "invalid") => string;
  displayName?: string;
  version?: string;
}

export function AppTopBar({
  searchInput,
  onSearchChange,
  isScanning,
  gentleUnlocked,
  scanProgress,
  scanStageLabel,
  processingQueue,
  lastScanSummaryInvalidFiles,
  getRejectedStatusLabel: rejectedLabel,
  displayName,
  version,
}: AppTopBarProps) {
  const activeJobs = processingQueue.jobs.filter((job) => job.status === "queued" || job.status === "running");
  const conversionJobs = activeJobs.filter((job) => job.kind === "convert-mp4");
  const subtitleJobs = activeJobs.filter((job) => job.kind === "generate-subtitle");
  const runningConversion = conversionJobs.find((job) => job.status === "running");
  const runningSubtitle = subtitleJobs.find((job) => job.status === "running");
  const showScanPanel = Boolean(scanProgress && isScanning);
  const showConversionPanel = conversionJobs.length > 0;
  const showSubtitlePanel = subtitleJobs.length > 0;
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  return (
    <>
      <header className="topbar topbar-compact">
        <div className="topbar-actions">
          <div className={`topbar-search${searchOpen || searchInput ? " open" : ""}`}>
            <button
              aria-label={tr("topbar.search")}
              className="topbar-icon-button"
              onClick={() => setSearchOpen((open) => !open)}
              title={tr("topbar.search")}
              type="button"
            >
              ⌕
            </button>
            {(searchOpen || searchInput) && (
              <input
                aria-label={tr("topbar.searchHint")}
                className="search-input"
                onBlur={() => { if (!searchInput) setSearchOpen(false); }}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={tr("topbar.searchPlaceholder")}
                ref={searchRef}
                value={searchInput}
              />
            )}
          </div>
          <span
            aria-label={gentleUnlocked ? tr("topbar.gentleOn") : tr("topbar.gentleOff")}
            className={gentleUnlocked ? "monitor-status active topbar-status" : "monitor-status topbar-status"}
            title={tr("topbar.gentleToggle")}
          >
            <span aria-hidden="true">◐</span>
            {gentleUnlocked ? "on" : "off"}
          </span>
        </div>
      </header>

      {(showScanPanel || showConversionPanel || showSubtitlePanel) && (
        <div className="realtime-monitor-panels">
          {showScanPanel && (
            <section className="panel realtime-monitor" aria-label={t("topbar.scanMonitor", uiLanguage)}>
              <div className="realtime-monitor-row">
                <span className="monitor-status active">{tr("topbar.monitorScan")}</span>
                <span className="realtime-monitor-stat">
                  {scanStageLabel} · {scanProgress!.processedFiles}/{scanProgress!.totalFiles} · {scanProgress!.imported} added
                </span>
                {scanProgress!.currentFile && (
                  <code className="realtime-monitor-current" title={scanProgress!.currentFile}>{scanProgress!.currentFile}</code>
                )}
              </div>
            </section>
          )}

          {showConversionPanel && (
            <section className="panel realtime-monitor" aria-label={tr("topbar.conversionMonitor")}>
              <div className="realtime-monitor-row">
                <span className={runningConversion ? "monitor-status active" : "monitor-status"}>{tr("topbar.monitorConvert")}</span>
                <span className="realtime-monitor-stat">{tr("topbar.activeJobs", { count: conversionJobs.length })}</span>
                {runningConversion && (
                  <span className="realtime-monitor-current" title={`${runningConversion.movieTitle} — ${runningConversion.message}`}>
                    {runningConversion.movieTitle} · {Math.round(runningConversion.progress)}%
                  </span>
                )}
              </div>
            </section>
          )}

          {showSubtitlePanel && (
            <section className="panel realtime-monitor" aria-label={tr("topbar.subtitleMonitor")}>
              <div className="realtime-monitor-row">
                <span className={runningSubtitle ? "monitor-status active" : "monitor-status"}>{tr("topbar.monitorSubtitles")}</span>
                <span className="realtime-monitor-stat">{tr("topbar.activeJobs", { count: subtitleJobs.length })}</span>
                {runningSubtitle && (
                  <span className="realtime-monitor-current" title={`${runningSubtitle.movieTitle} — ${runningSubtitle.message}`}>
                    {runningSubtitle.movieTitle} · {Math.round(runningSubtitle.progress)}%
                  </span>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {lastScanSummaryInvalidFiles.length > 0 && (
        <section className="panel scan-report-panel">
          <div className="scan-monitor-header">
            <div>
              <p className="eyebrow">{tr("topbar.skippedReport")}</p>
              <h3>{tr("topbar.skippedHeading")}</h3>
            </div>
            <span className="monitor-status">
              {tr("topbar.blockedCount", { count: lastScanSummaryInvalidFiles.length })}
            </span>
          </div>
          <div className="scan-report-grid">
            {lastScanSummaryInvalidFiles.map((item) => (
              <article className="report-item" key={`${item.path}:${item.reason}`}>
                <span className={`report-pill ${item.status}`}>
                  {rejectedLabel(item.status as "incomplete" | "corrupt" | "invalid")}
                </span>
                <strong className="report-reason">{item.reason}</strong>
                <code>{item.path}</code>
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
