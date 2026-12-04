import { useState } from "react";
import type { AppShellState, MediaProcessingQueueState, MovieRecord, ScanSummary } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";
import { SamplePosterCard } from "./SamplePosterCard";

const popularSamples = [
  { title: "Spider-Man", year: "2018", accent: "linear-gradient(180deg, #f44336, #102c61)" },
  { title: "Iron Man", year: "2008", accent: "linear-gradient(180deg, #ff8a00, #661d00)" },
  { title: "Batman", year: "2022", accent: "linear-gradient(180deg, #1a1d24, #48546a)" },
  { title: "Avengers", year: "2019", accent: "linear-gradient(180deg, #4f46e5, #090b24)" },
  { title: "Avatar", year: "2022", accent: "linear-gradient(180deg, #00bcd4, #0a2147)" },
  { title: "Interstellar", year: "2014", accent: "linear-gradient(180deg, #263238, #090c1a)" }
] as const;

interface HomePageProps {
  movies: MovieRecord[];
  appState: AppShellState;
  lastScanSummary: ScanSummary | null;
  processingQueue?: MediaProcessingQueueState;
}

export function HomePage({ movies, appState, lastScanSummary, processingQueue }: HomePageProps) {
  const libraryCount = movies.length;
  const gentleCount = appState.gentleUnlocked ? appState.roots.gentle.length : 0;
  const recentScans = (appState.scanHistory ?? []).length > 0
    ? appState.scanHistory
    : lastScanSummary
      ? [{ createdAt: new Date().toISOString(), summary: lastScanSummary }]
      : [];
  const latestScan = recentScans[0]?.summary ?? null;
  const subtitleSearchLogs = latestScan?.subtitleSearchLogs ?? [];
  const visibleQueueJobs = processingQueue?.jobs.filter((job) => job.status === "queued" || job.status === "running" || job.status === "failed") ?? [];
  const conversionJobs = visibleQueueJobs.filter((job) => job.kind === "convert-mp4");
  const subtitleJobs = visibleQueueJobs.filter((job) => job.kind === "generate-subtitle");
  const activeConversionJobs = conversionJobs.filter((job) => job.status !== "failed");
  const activeSubtitleJobs = subtitleJobs.filter((job) => job.status !== "failed");
  const failedCount = visibleQueueJobs.filter((job) => job.status === "failed").length;
  const [copiedLogs, setCopiedLogs] = useState(false);
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) {
      value = value.replaceAll(`{${name}}`, String(replacement));
    }
    return value;
  };

  async function handleCopySubtitleLogs(): Promise<void> {
    if (subtitleSearchLogs.length === 0) {
      return;
    }

    await navigator.clipboard.writeText(subtitleSearchLogs.join("\n"));
    setCopiedLogs(true);
    window.setTimeout(() => setCopiedLogs(false), 1800);
  }

  return (
    <section className="page home-page">
      <div className="hero-card home-hero">
        <div className="home-hero-copy">
          <p className="eyebrow">{tr("home.pipeline")}</p>
          <h3>{tr("home.heroTitle")}</h3>
          <p>{tr("home.heroCopy")}</p>
          <div className="home-chips">
            <span>{tr("home.localFirst")}</span>
            <span>{tr("home.posterDriven")}</span>
            <span>{tr("home.manualScan")}</span>
            <span>{tr("home.subtitleAware")}</span>
          </div>
        </div>
        <div className="hero-metrics home-metrics">
          <div className="metric">
            <strong>{libraryCount}</strong>
            <span>{tr("home.visibleTitles")}</span>
          </div>
          <div className="metric">
            <strong>{appState.roots.normal.length}</strong>
            <span>{tr("home.normalRoots")}</span>
          </div>
          <div className="metric">
            <strong>{gentleCount}</strong>
            <span>{tr("home.gentleRoots")}</span>
          </div>
        </div>
      </div>

      <section className="home-grid">
        <article className="panel home-panel">
          <p className="eyebrow">{tr("home.quickStatus")}</p>
          <h3>{tr("home.readyTitle")}</h3>
          <div className="home-status-list">
            <div>
              <strong>{tr("home.library")}</strong>
              <span>{tr("home.libraryCount", { count: libraryCount })}</span>
            </div>
            <div>
              <strong>{tr("home.roots")}</strong>
              <span>{tr("home.rootSummary", { normal: appState.roots.normal.length, gentle: gentleCount })}</span>
            </div>
            <div>
              <strong>{tr("home.unlock")}</strong>
              <span>{appState.gentleUnlocked ? tr("home.gentleAvailable") : tr("home.gentleLocked")}</span>
            </div>
          </div>
        </article>

        <article className="panel home-panel">
          <p className="eyebrow">{tr("home.workflow")}</p>
          <h3>{tr("home.workflowTitle")}</h3>
          <div className="home-workflow">
            <span>{tr("home.scanFolders")}</span>
            <span>{tr("home.resolveMetadata")}</span>
            <span>{tr("home.writeNfo")}</span>
            <span>{tr("home.generatePosters")}</span>
            <span>{tr("home.browseCards")}</span>
            <span>{tr("home.playSubtitles")}</span>
          </div>
        </article>
      </section>

      {processingQueue && visibleQueueJobs.length > 0 && (
        <div className="processing-monitor-panels">
            <section className="panel processing-monitor-compact" aria-label={tr("home.videoConversion")}>
              <div className="processing-monitor-summary">
                <div>
                  <p className="eyebrow">{tr("home.realtimeMonitor")}</p>
                  <strong>{tr("home.videoConversion")}</strong>
                </div>
                <span className="processing-monitor-count"><strong>{activeConversionJobs.length}</strong> {tr("home.active")}</span>
            </div>
            <div className="processing-monitor-jobs">
              {(conversionJobs.length > 0 ? conversionJobs : visibleQueueJobs).slice(0, 3).map((job) => (
                <div className="processing-monitor-job" key={job.id}>
                  <span className={`processing-job-kind ${job.kind}`}>MP4</span>
                  <strong title={job.movieTitle}>{job.movieTitle}</strong>
                  <span>{job.status === "failed" ? job.error || job.message : `${job.status} · ${Math.round(job.progress)}% · ${job.message}`}</span>
                </div>
              ))}
            </div>
          </section>

            <section className="panel processing-monitor-compact" aria-label={tr("home.subtitles")}>
              <div className="processing-monitor-summary">
                <div>
                  <p className="eyebrow">{tr("home.realtimeMonitor")}</p>
                  <strong>{tr("home.subtitles")}</strong>
                </div>
                <span className="processing-monitor-count"><strong>{activeSubtitleJobs.length}</strong> {tr("home.active")}</span>
            </div>
            <div className="processing-monitor-jobs">
              {(subtitleJobs.length > 0 ? subtitleJobs : visibleQueueJobs).slice(0, 3).map((job) => (
                <div className="processing-monitor-job" key={job.id}>
                  <span className={`processing-job-kind ${job.kind}`}>SUB</span>
                  <strong title={job.movieTitle}>{job.movieTitle}</strong>
                  <span>{job.status === "failed" ? job.error || job.message : `${job.status} · ${Math.round(job.progress)}% · ${job.message}`}</span>
                </div>
              ))}
            </div>
          </section>

          {failedCount > 0 && (
            <section className="panel processing-monitor-compact processing-monitor-failed-panel" aria-label={t("home.failedJobs", uiLanguage)}>
              <div className="processing-monitor-summary">
                <div>
                  <p className="eyebrow">{tr("home.realtimeMonitor")}</p>
                  <strong>{tr("home.failedJobs")}</strong>
                </div>
                <span className="processing-monitor-count processing-monitor-failed"><strong>{failedCount}</strong> {tr("home.failed")}</span>
              </div>
              <div className="processing-monitor-jobs">
                {visibleQueueJobs.filter((job) => job.status === "failed").slice(0, 3).map((job) => (
                  <div className="processing-monitor-job" key={job.id}>
                    <span className={`processing-job-kind ${job.kind}`}>{job.kind === "convert-mp4" ? "MP4" : "SUB"}</span>
                    <strong title={job.movieTitle}>{job.movieTitle}</strong>
                    <span>{job.error || job.message}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {recentScans.length > 0 && (
        <section className="panel home-panel">
          <p className="eyebrow">{tr("home.recentScans")}</p>
          <h3>{tr("home.scanResults")}</h3>
          {subtitleSearchLogs.length > 0 && (
            <div className="inline-actions" style={{ marginBottom: "0.85rem" }}>
              <button className="ghost-button" onClick={() => void handleCopySubtitleLogs()} type="button">
                {copiedLogs ? tr("home.copiedLogs") : tr("home.copyLogs")}
              </button>
            </div>
          )}
          <div className="home-status-list">
            {recentScans.map((entry) => (
              <div key={`${entry.createdAt}-${entry.summary.imported}-${entry.summary.discovered}`}>
                <strong>{new Date(entry.createdAt).toLocaleString()}</strong>
                <span>
                  {tr("home.importedSkippedMatches", { imported: entry.summary.imported, skipped: entry.summary.skipped, matches: entry.summary.subtitleSearchLogs.length })}
                </span>
              </div>
            ))}
          </div>
          {subtitleSearchLogs.length > 0 && (
            <div className="home-status-list">
              {subtitleSearchLogs.map((entry) => (
                <div key={entry}>
                  <strong>SubtitleCat</strong>
                  <span>{entry}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="row-block">
        <div className="row-header">
          <h3>{tr("home.popularPicks")}</h3>
          <span>{tr("home.samplePosters")}</span>
        </div>
        <div className="poster-row">
          {popularSamples.map((sample) => (
            <SamplePosterCard key={sample.title} sample={sample} />
          ))}
        </div>
      </section>
    </section>
  );
}
