import type { ScanProgress } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface ScanToastProps {
  scanProgress: ScanProgress;
  isScanning: boolean;
  progressPercent: number;
  scanStageLabel: string;
  onCancel: () => void;
  onDismiss: () => void;
}

export function ScanToast({
  scanProgress,
  isScanning,
  progressPercent,
  scanStageLabel,
  onCancel,
  onDismiss,
}: ScanToastProps) {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) {
      value = value.replaceAll(`{${name}}`, String(replacement));
    }
    return value;
  };
  const systemScanActive = isScanning && scanProgress.message?.startsWith("Whole-system scan:");
  return (
    <div className={`scan-toast${isScanning ? " active" : " done"}`}>
      <div className="scan-toast-top">
        <span className="scan-toast-label">
          {isScanning ? tr("scan.scanning") : scanProgress.stage === "cancelled" ? tr("scan.stopped") : tr("scan.complete")}
        </span>
        <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
          {isScanning && (
            <button
              className="scan-toast-stop"
              onClick={onCancel}
              title={tr("scan.stopTitle")}
              type="button"
            >⏹</button>
          )}
          {!isScanning && (
            <button
              className="scan-toast-stop"
              onClick={onDismiss}
              title={tr("scan.dismiss")}
              type="button"
            >✕</button>
          )}
        </div>
      </div>
      <div className="scan-toast-bar-track">
        <div className={`scan-toast-bar-fill${systemScanActive ? " scan-indeterminate" : ""}`} style={{ width: systemScanActive ? "35%" : `${progressPercent}%` }} />
      </div>
      <div className="scan-toast-info">
        <span className="scan-toast-pct">{systemScanActive ? tr("scan.working") : `${progressPercent}%`}</span>
        <span className="scan-toast-count">
          {tr("scan.movieCount", { imported: scanProgress.imported, total: scanProgress.totalFiles })}
        </span>
        <span className="scan-toast-msg">{scanProgress.message || scanStageLabel}</span>
      </div>
    </div>
  );
}
