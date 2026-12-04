import { useEffect, useRef, useState } from "react";
import type { MovieRecord } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface DisplayNameDialogProps {
  movie: MovieRecord;
  onClose: () => void;
  onSave: (displayName: string) => void;
}

export function DisplayNameDialog({ movie, onClose, onSave }: DisplayNameDialogProps) {
  const [draft, setDraft] = useState(movie.displayName ?? movie.title);
  const inputRef = useRef<HTMLInputElement>(null);
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string) => t(key, uiLanguage);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div
      className="ctx-backdrop"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      role="presentation"
    >
      <div
        className="panel display-name-dialog"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={tr("dialog.editDisplayName")}
      >
        <p className="eyebrow">{tr("dialog.libraryDisplay")}</p>
        <h3>{tr("dialog.editDisplayName")}</h3>
        <p className="subtle">{tr("dialog.displayNameHelp")}</p>
        <label className="form-field">
          <span>{tr("dialog.displayName")}</span>
          <input
            className="search-input"
            maxLength={200}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onSave(draft);
            }}
            placeholder={movie.title}
            ref={inputRef}
            type="text"
            value={draft}
          />
        </label>
        <p className="subtle">{tr("dialog.originalTitle")} <code>{movie.title}</code></p>
        <div className="inline-actions">
          <button className="primary-button" onClick={() => onSave(draft)} type="button">
            {tr("common.save")}
          </button>
          <button className="ghost-button" onClick={onClose} type="button">
            {tr("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
