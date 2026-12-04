import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface ActressContextMenuState {
  name: string;
  x: number;
  y: number;
}

interface ActressContextMenuProps {
  menu: ActressContextMenuState;
  onClose: () => void;
  /** Opens a file picker to set the actress's profile photo. */
  onSetPhoto: () => void;
  onRemovePhoto: () => void;
  onViewTitles: () => void;
}

export function ActressContextMenu({ menu, onClose, onSetPhoto, onRemovePhoto, onViewTitles }: ActressContextMenuProps) {
  const { name, x, y } = menu;
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string) => t(key, uiLanguage);
  return (
    <div
      className="ctx-backdrop"
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
    >
      <ul
        className="ctx-menu"
        onClick={(e) => e.stopPropagation()}
        style={{ left: x, top: y }}
      >
        <li className="ctx-header">
          <span className="ctx-eyebrow">{tr("actress.title")}</span>
          <strong className="ctx-title">{name}</strong>
          <span className="ctx-subtitle">{tr("actress.profileActions")}</span>
        </li>
        <li className="ctx-sep" />
        <li>
          <button className="ctx-item" onClick={onViewTitles} type="button">
            {tr("actress.viewTitles")}
          </button>
        </li>
        <li className="ctx-sep" />
        <li>
          <button className="ctx-item" onClick={onSetPhoto} type="button">
            {tr("actress.setPhoto")}
          </button>
        </li>
        <li>
          <button className="ctx-item" onClick={onRemovePhoto} type="button">
            {tr("actress.removePhoto")}
          </button>
        </li>
      </ul>
    </div>
  );
}
