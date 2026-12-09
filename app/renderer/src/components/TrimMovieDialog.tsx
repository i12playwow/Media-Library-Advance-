import { useState } from "react";
import type { MovieRecord, TrimMovieResult } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface TrimMovieDialogProps {
  movie: MovieRecord;
  onClose: () => void;
  onTrim: (options: { startSeconds: number; endSeconds: number | null; crf: number }) => Promise<TrimMovieResult>;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export function TrimMovieDialog({ movie, onClose, onTrim }: TrimMovieDialogProps) {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  const [start, setStart] = useState("0");
  const [end, setEnd] = useState("");
  const [quality, setQuality] = useState("23");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TrimMovieResult | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await onTrim({
        startSeconds: Number(start) || 0,
        endSeconds: end.trim() === "" ? null : Number(end),
        crf: Number(quality) || 23,
      });
      setResult(res);
    } catch (trimError) {
      setError(trimError instanceof Error ? trimError.message : String(trimError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="ctx-backdrop"
      onClick={busy ? undefined : onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) onClose();
      }}
      role="presentation"
    >
      <div
        className="panel display-name-dialog"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={tr("dialog.trimTitle")}
      >
        <p className="eyebrow">{movie.title}</p>
        <h3>{tr("dialog.trimTitle")}</h3>
        <p className="subtle">{tr("dialog.trimHelp")}</p>
        <label className="form-field">
          <span>{tr("dialog.trimStart")}</span>
          <input
            className="search-input"
            type="number"
            min={0}
            step={1}
            disabled={busy || result !== null}
            onChange={(event) => setStart(event.target.value)}
            value={start}
          />
        </label>
        <label className="form-field">
          <span>{tr("dialog.trimEnd")}</span>
          <input
            className="search-input"
            type="number"
            min={0}
            step={1}
            disabled={busy || result !== null}
            onChange={(event) => setEnd(event.target.value)}
            value={end}
          />
        </label>
        <label className="form-field">
          <span>{tr("dialog.trimQuality")}</span>
          <select
            className="search-input"
            disabled={busy || result !== null}
            onChange={(event) => setQuality(event.target.value)}
            value={quality}
          >
            <option value="20">{tr("dialog.trimQualityHigh")}</option>
            <option value="23">{tr("dialog.trimQualityStandard")}</option>
            <option value="28">{tr("dialog.trimQualitySmall")}</option>
          </select>
        </label>
        {Number(start) > 0 && movie.subtitles?.length > 0 && (
          <p className="subtle">{tr("dialog.trimSubtitleWarning")}</p>
        )}
        {busy && <p className="subtle">{tr("dialog.trimRunning")}</p>}
        {error && <p className="subtle">{tr("dialog.trimError")} {error}</p>}
        {result && (
          <p className="subtle">
            {tr("dialog.trimDone", {
              old: formatBytes(result.oldBytes),
              new: formatBytes(result.newBytes),
              saved: formatBytes(Math.max(0, result.oldBytes - result.newBytes)),
            })}
          </p>
        )}
        <div className="inline-actions">
          {result ? (
            <button className="primary-button" onClick={onClose} type="button">
              {tr("dialog.trimClose")}
            </button>
          ) : (
            <>
              <button className="primary-button" disabled={busy} onClick={() => void run()} type="button">
                {tr("dialog.trimRun")}
              </button>
              <button className="ghost-button" disabled={busy} onClick={onClose} type="button">
                {tr("common.cancel")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
