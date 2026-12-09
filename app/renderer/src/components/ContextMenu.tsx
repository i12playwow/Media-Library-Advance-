import { useEffect } from "react";
import type { MovieRecord } from "../../../shared/contracts";
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

interface ContextMenuState {
  movie: MovieRecord;
  x: number;
  y: number;
}

interface ContextMenuProps {
  contextMenu: ContextMenuState;
  isSelected: boolean;
  onClose: () => void;
  onOpenInPlayer: () => void;
  onOpenExternal: () => void;
  onOpenWithEmby: () => void;
  onOpenWithKodi: () => void;
  onShowInFolder: () => void;
  onRefreshPoster: () => void;
  onMove: () => void;
  onToggleSelect: () => void;
  onCopyPath: () => void;
  onRemoveLibrary?: () => void;
  onTrashFile?: () => void;
  onDeletePermanently?: () => void;
  onRenameFile?: () => void;
  onAutoRename?: () => void;
  onRenameAndMove?: () => void;
  onTrashSelection?: () => void;
  selectedCount?: number;
  onCopyVideoId?: () => void;
  onEditDisplayName?: () => void;
  onTrimMovie?: () => void;
}

export function ContextMenu({
  contextMenu,
  isSelected,
  onClose,
  onOpenInPlayer,
  onOpenExternal,
  onOpenWithEmby,
  onOpenWithKodi,
  onShowInFolder,
  onRefreshPoster,
  onMove,
  onToggleSelect,
  onCopyPath,
  onRemoveLibrary,
  onTrashFile,
  onDeletePermanently,
  onRenameFile,
  onAutoRename,
  onRenameAndMove,
  onTrashSelection,
  selectedCount,
  onCopyVideoId,
  onEditDisplayName,
  onTrimMovie,
}: ContextMenuProps) {
  const { movie, x, y } = contextMenu;
  const { titleLanguage, uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);
  return (
    <div
      className="ctx-backdrop"
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); onClose(); }}
    >
      <ul
        className="ctx-menu"
        ref={(menu) => {
          if (!menu) return;
          menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + "px";
          menu.style.top = Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8)) + "px";
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <li className="ctx-header">
          <span className="ctx-eyebrow">{tr("context.movie")}</span>
          <strong className="ctx-title">{resolveMovieTitle(movie, titleLanguage)}</strong>
          <span className="ctx-subtitle">
            {movie.videoId ?? tr("context.noDvdId")} · {movie.libraryMode} · {movie.year ?? tr("context.unknownYear")}
          </span>
        </li>
        <li className="ctx-sep" />
        <li>
          <button className="ctx-item" onClick={onOpenInPlayer} type="button">
            {tr("context.openPlayer")}
          </button>
        </li>
        <li>
          <button className="ctx-item" onClick={onOpenExternal} type="button">
            {tr("context.externalPlayer")}
          </button>
        </li>
        <li>
          <button className="ctx-item" onClick={onOpenWithEmby} type="button">
            {tr("context.playEmby")}
          </button>
        </li>
        <li>
          <button className="ctx-item" onClick={onOpenWithKodi} type="button">
            {tr("context.playKodi")}
          </button>
        </li>
        <li>
          <button className="ctx-item" onClick={onShowInFolder} type="button">
            {tr("context.showFolder")}
          </button>
        </li>
        <li className="ctx-sep" />
        <li>
          <button className="ctx-item" onClick={onRefreshPoster} type="button">
            {tr("context.regeneratePoster")}
          </button>
        </li>
        <li className="ctx-sep" />
        {onTrimMovie && <li><button className="ctx-item" type="button" onClick={onTrimMovie}>{tr("context.trimMovie")}</button></li>}
        <li>
          <button className="ctx-item" onClick={onMove} type="button">
            {tr(movie.libraryMode === "normal" ? "context.moveGentle" : "context.moveNormal")}
          </button>
        </li>
        <li className="ctx-sep" />
        <li>
          <button className="ctx-item" onClick={onToggleSelect} type="button">
            {tr(isSelected ? "context.deselect" : "context.select")}
          </button>
        </li>
        <li className="ctx-sep" />
        <li>
          <button className="ctx-item" onClick={onCopyPath} type="button">
            {tr("context.copyPath")}
          </button>
        </li>
        {movie.videoId && onCopyVideoId && (
          <li>
            <button className="ctx-item" onClick={onCopyVideoId} type="button">
              {tr("context.copyDvdId")}
            </button>
          </li>
        )}
        {onAutoRename && <li><button className="ctx-item" type="button" onClick={onAutoRename}>{tr("context.renameMetadata")}</button></li>}
        {onEditDisplayName && <li><button className="ctx-item" type="button" onClick={onEditDisplayName}>{tr("context.editDisplayName")}</button></li>}
        {onRenameFile && <li><button className="ctx-item" type="button" onClick={onRenameFile}>{tr("context.renameFile")}</button></li>}
        {onRenameAndMove && <li><button className="ctx-item" type="button" onClick={onRenameAndMove}>{tr("context.renameAndMove")}</button></li>}
        {onRemoveLibrary && <li><button className="ctx-item" type="button" onClick={onRemoveLibrary}>{tr("context.removeLibrary")}</button></li>}
        {onTrashFile && <li><button className="ctx-item" type="button" onClick={onTrashFile}>{tr("context.deleteFile")}</button></li>}
        {onDeletePermanently && <li><button className="ctx-item ctx-item-danger" type="button" onClick={onDeletePermanently}>{tr("context.deletePermanent")}</button></li>}
        {onTrashSelection && <li><button className="ctx-item" type="button" onClick={onTrashSelection}>{tr("context.deleteSelection", { count: selectedCount ?? 0 })}</button></li>}
      </ul>
    </div>
  );
}
