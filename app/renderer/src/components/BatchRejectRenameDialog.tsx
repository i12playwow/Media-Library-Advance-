import React from "react";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface BatchRejectRenameDialogProps {
  count: number;
  busy: boolean;
  onReject: () => void;
  onRename: () => void;
  onClose: () => void;
}

/** Explicit choice before a batch action that removes rows or renames files. */
export function BatchRejectRenameDialog({
  count,
  busy,
  onReject,
  onRename,
  onClose,
}: BatchRejectRenameDialogProps) {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      <section
        aria-labelledby="batch-reject-rename-title"
        aria-modal="true"
        className="modal-card"
        role="dialog"
      >
        <div className="panel-header">
          <div>
            <h3 id="batch-reject-rename-title">{tr("library.batchRejectRename")}</h3>
            <p className="subtle">{tr("library.batchRejectRenameHelp", { count })}</p>
          </div>
          <button className="ghost-button" disabled={busy} onClick={onClose} type="button">
            {uiLanguage === "zh" ? "取消" : "Cancel"}
          </button>
        </div>
        <div className="inline-actions">
          <button className="ghost-button danger" disabled={busy} onClick={onReject} type="button">
            {tr("library.rejectSelected")}
          </button>
          <button className="primary-button" disabled={busy} onClick={onRename} type="button">
            {tr("library.renameSelectedMetadata")}
          </button>
        </div>
      </section>
    </div>
  );
}
