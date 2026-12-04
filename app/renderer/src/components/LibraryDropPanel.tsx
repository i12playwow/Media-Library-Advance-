import React, { useCallback, useEffect, useRef, useState } from "react";
import type { LibraryMode } from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";

// Floating drop panel for the library grid: drag one or more selected movie
// tiles onto a zone to move them between library modes, move them into a
// folder on disk, or remove them from the library (files stay). The panel
// itself is draggable by its header and remembers its position.

interface LibraryDropPanelProps {
  selectedIds: string[];
  gentleUnlocked: boolean;
  isScanning: boolean;
  onMoveIds: (ids: string[], mode: LibraryMode) => Promise<void>;
  onMoveIdsToFolder: (ids: string[]) => Promise<void>;
  onRemoveIds: (ids: string[]) => Promise<void>;
}

const POSITION_STORAGE_KEY = "mla-drop-panel-pos";
const DRAG_IDS_TYPE = "application/x-mla-movie-ids";

function readIdsFromDataTransfer(dataTransfer: DataTransfer | null, selectedIds: string[]): string[] {
  const raw = dataTransfer?.getData(DRAG_IDS_TYPE);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(id => typeof id === "string")) {
        return [...new Set(parsed)];
      }
    } catch {
      /* fall through to the selection */
    }
  }
  return selectedIds;
}

export function LibraryDropPanel({
  selectedIds,
  gentleUnlocked,
  isScanning,
  onMoveIds,
  onMoveIdsToFolder,
  onRemoveIds,
}: LibraryDropPanelProps) {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  const [position, setPosition] = useState(() => {
    try {
      const saved = localStorage.getItem(POSITION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { x: number; y: number };
        if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) return parsed;
      }
    } catch {
      /* default position */
    }
    return { x: Math.max(24, window.innerWidth - 320), y: Math.max(24, window.innerHeight - 320) };
  });
  const [dragActive, setDragActive] = useState(false);
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const draggingRef = useRef(false);

  const visible = selectedIds.length > 0 || dragActive;

  const handleHeaderPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    draggingRef.current = true;
    dragOffsetRef.current = { x: event.clientX - position.x, y: event.clientY - position.y };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }, [position.x, position.y]);

  const handleHeaderPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const next = {
      x: Math.min(Math.max(8, event.clientX - dragOffsetRef.current.x), window.innerWidth - 120),
      y: Math.min(Math.max(8, event.clientY - dragOffsetRef.current.y), window.innerHeight - 60),
    };
    setPosition(next);
  }, []);

  const handleHeaderPointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
    try {
      localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(position));
    } catch {
      /* persistence is best-effort */
    }
  }, [position]);

  useEffect(() => {
    const start = () => setDragActive(true);
    // dragend fires on the drag source and bubbles; drop also ends the gesture.
    const end = () => setDragActive(false);
    window.addEventListener("mla-tiles-drag", start);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("mla-tiles-drag", start);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, []);

  if (!visible) return null;

  const disabled = isScanning || selectedIds.length === 0;
  const dropCount = selectedIds.length;

  const makeZoneHandlers = (zone: string, run: (ids: string[]) => Promise<void>) => ({
    onDragOver: (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setHoveredZone(zone);
    },
    onDragLeave: () => setHoveredZone(current => (current === zone ? null : current)),
    onDrop: (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setHoveredZone(null);
      const ids = readIdsFromDataTransfer(event.dataTransfer, selectedIds);
      if (ids.length > 0 && !isScanning) void run(ids);
    },
    onClick: () => {
      if (dropCount > 0 && !isScanning) void run(selectedIds);
    },
  });

  const moveMode = (ids: string[], mode: LibraryMode) => {
    if (mode === "gentle" && !gentleUnlocked) return Promise.resolve();
    return onMoveIds(ids, mode);
  };

  return (
    <aside
      aria-label={tr("library.dragActions")}
      className="drop-panel"
      style={{ left: position.x, top: position.y }}
    >
      <div
        className="drop-panel-header"
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        title={tr("library.dragPanel")}
      >
        <span className="drop-panel-title">
          {dropCount > 0
            ? tr("library.dragSelected", { count: dropCount })
            : tr("library.dropSelected")}
        </span>
        <span className="drop-panel-grip" aria-hidden="true">⠿</span>
      </div>
      <div className="drop-panel-zones">
        <div
          className={`drop-zone${hoveredZone === "normal" ? " hovered" : ""}`}
          {...makeZoneHandlers("normal", ids => moveMode(ids, "normal"))}
        >
          <strong>{tr("library.moveNormal").replace(/…$/, "")}</strong>
          <small>{tr("library.moveNormalHelp")}</small>
        </div>
        <div
          className={`drop-zone${hoveredZone === "gentle" ? " hovered" : ""}`}
          aria-disabled={!gentleUnlocked || undefined}
          {...makeZoneHandlers("gentle", ids => moveMode(ids, "gentle"))}
        >
          <strong>{tr("library.moveGentle").replace(/…$/, "")}</strong>
          <small>{gentleUnlocked ? tr("library.moveGentleHelp") : tr("library.lockedHelp")}</small>
        </div>
        <div
          className={`drop-zone danger${hoveredZone === "remove" ? " hovered" : ""}`}
          {...makeZoneHandlers("remove", ids => onRemoveIds(ids))}
        >
          <strong>{tr("library.remove")}</strong>
          <small>{tr("library.removeHelp")}</small>
        </div>
        <div
          className={`drop-zone${hoveredZone === "folder" ? " hovered" : ""}`}
          {...makeZoneHandlers("folder", ids => onMoveIdsToFolder(ids))}
        >
          <strong>{tr("library.moveFolder")}</strong>
          <small>{tr("library.moveFolderHelp")}</small>
        </div>
      </div>
      {disabled && dropCount > 0 && (
        <small className="drop-panel-note">{isScanning ? tr("library.waitScan") : ""}</small>
      )}
    </aside>
  );
}
