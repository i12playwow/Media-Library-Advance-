import type { LibraryMode, OrganizationSettings, ScanAutomationOptions, ScanFileAction } from "../../../shared/contracts";
import { useUiPreferences } from "../hooks/useUiPreferences";

const scanDialogZh: Record<string, string> = {
  "Original locations on connected drives": "已连接磁盘上的原始位置",
  Scan: "扫描", "Normal mode": "普通模式", "Gentle mode": "温和模式", setup: "设置",
  'JAV-only scan: files without a recognizable movie code or a European movie release name (title + year + quality tag) in the filename or immediate folder are skipped. Turn off "JAV-only" below to import all video files.': "仅扫描 JAV：文件名或当前文件夹中没有可识别番号或欧洲电影发布名（片名 + 年份 + 画质标记）的文件将被跳过。关闭下方「仅扫描 JAV」即可导入所有视频文件。",
  "All video files will be imported regardless of filename pattern.": "无论文件名格式如何，都会导入所有视频文件。", " Original files are kept.": " 原始文件将保留。",
  "Whole system": "整个系统", "Saved folders": "已保存的文件夹", "New folder": "新文件夹", Normal: "普通", Gentle: "温和",
  "Scan source": "扫描来源", "Whole system — connected drives, no moving": "整个系统 — 扫描已连接的磁盘，不移动文件", "Scan saved library folders": "扫描已保存的媒体库文件夹", "Choose a new folder": "选择新文件夹",
  "Library folder destination": "媒体库目标文件夹", "Original video locations — no destination folder needed": "视频原始位置 — 无需目标文件夹", "Not set. Imported files stay under the scanned root unless organization options move them.": "尚未设置。除非整理选项移动文件，否则导入的文件会保留在扫描根目录下。", "Set a library path in Settings ": "请在设置中设置媒体库路径 ", "Library storage": "媒体库存储",
  "File handling": "文件处理", "Import in place — keep files in their original folders": "原位导入 — 文件保留在原文件夹", "Rename only — keep files in their current folders": "仅重命名 — 文件保留在当前文件夹", "Move and rename files into library folders": "将文件移动并重命名到媒体库文件夹", "Move to library folder — keep original filename": "移动到媒体库文件夹 — 保留原始文件名",
  "Import in place: files stay where they are, no renaming, no moving.": "原位导入：文件保留在原位置，不重命名、不移动。",
  "Rename only: rename videos and sidecars in their current folder using your filename template.": "仅重命名：使用文件名模板在当前文件夹中重命名视频及附属文件。",
  "Move: move files into your library folder structure, keep original filenames.": "移动：将文件移动到媒体库文件夹结构中，保留原始文件名。",
  "Move and rename: move files into library folders and rename using your templates.": "移动并重命名：将文件移动到媒体库文件夹并使用模板重命名。",
  "Scan options": "扫描选项",
  "JAV-only scan — skip files without a recognizable movie code (e.g. ABC-123, FC2-PPV-123456) or European movie release name (e.g. Movie.Name.2011.1080p.BluRay)": "仅扫描 JAV — 跳过没有可识别番号（例如 ABC-123、FC2-PPV-123456）或欧洲电影发布名（例如 Movie.Name.2011.1080p.BluRay）的文件", "Skip portrait videos — vertical videos are not added to the library": "跳过竖屏视频 — 竖屏视频不会加入媒体库", "Auto-rename using metadata — use online title (JAVDatabase, JavDB, IMDb, TMDB) for file and folder names": "根据元数据自动重命名 — 使用在线标题（JAVDatabase、JavDB、IMDb、TMDB）作为文件和文件夹名称",
  "Skip unfinished or damaged videos (checks file stability and video data)": "跳过未完成或损坏的视频（检查文件稳定性和视频数据）", "Prefer better quality": "优先选择更高画质", "Auto-resolve duplicate videos — keep highest resolution in library; keep all files on disk": "自动处理重复视频 — 媒体库中保留最高分辨率版本；磁盘上的所有文件均保留", "Auto-resolve duplicates and keep the best file (deletes lower-quality duplicates)": "自动处理重复项并保留最佳文件（删除较低画质的重复文件）", "Scan all subfolders": "扫描所有子文件夹", "Resolve long file paths for new MP4 and subtitle files (keep originals unchanged)": "为新建的 MP4 和字幕文件解决路径过长问题（原文件保持不变）", "Resolve long file paths (applies when moving or renaming)": "解决文件路径过长问题（移动或重命名时生效）", "Convert to MP4 — keep original file": "转换为 MP4 — 保留原文件", "Auto-match local subtitle files": "自动匹配本地字幕文件", "Download from SubtitleCat when no local subtitle matches": "没有匹配的本地字幕时从 SubtitleCat 下载", "Preferred SubtitleCat language": "SubtitleCat 首选语言",
  "Chinese Simplified": "简体中文", "Chinese Traditional": "繁体中文", Chinese: "中文", English: "英语", Japanese: "日语", Korean: "韩语", French: "法语", Spanish: "西班牙语", German: "德语", Portuguese: "葡萄牙语", Thai: "泰语", Vietnamese: "越南语", Indonesian: "印度尼西亚语", Arabic: "阿拉伯语", Russian: "俄语", Italian: "意大利语",
  "Add to Normal Mode": "添加到普通模式", "Add to Gentle Mode": "添加到温和模式", "Scan whole system (no moving)": "扫描整个系统（不移动文件）", "Rescan saved folders": "重新扫描已保存的文件夹", "Scan chosen folder": "扫描所选文件夹", Cancel: "取消"
};

interface ScanOptionsDialogProps {
  pendingScanMode: LibraryMode;
  organizationDraft: OrganizationSettings;
  scanOptionsDraft: ScanAutomationOptions;
  scanSourceMode: "saved" | "folder" | "system";
  onChangeScanOption: <K extends keyof ScanAutomationOptions>(key: K, value: ScanAutomationOptions[K]) => void;
  onChangeScanSource: (mode: "saved" | "folder" | "system") => void;
  onConfirm: () => void;
  onClose: () => void;
}

export function ScanOptionsDialog({
  pendingScanMode,
  organizationDraft,
  scanOptionsDraft,
  scanSourceMode,
  onChangeScanOption,
  onChangeScanSource,
  onConfirm,
  onClose,
}: ScanOptionsDialogProps) {
  const { uiLanguage } = useUiPreferences();
  const text = (value: string) => uiLanguage === "zh" ? scanDialogZh[value] ?? value : value;
  const systemScan = scanSourceMode === "system";
  const fileAction = scanOptionsDraft.fileAction;
  const isRename = fileAction === "rename";
  const isInplace = fileAction === "inplace";
  const isMove = fileAction === "move" || fileAction === "move-rename";
  const libraryPath = systemScan ? text("Original locations on connected drives") :
    pendingScanMode === "normal"
      ? organizationDraft.normalLibraryPath
      : organizationDraft.gentleLibraryPath;

  const actionDescriptions: Record<ScanFileAction, string> = {
    inplace: text("Import in place: files stay where they are, no renaming, no moving."),
    rename: text("Rename only: rename videos and sidecars in their current folder using your filename template."),
    move: text("Move: move files into your library folder structure, keep original filenames."),
    "move-rename": text("Move and rename: move files into library folders and rename using your templates."),
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card scan-modal">
        <div className="scan-modal-header">
          <div>
            <p className="eyebrow">{text("Scan")}</p>
            <h3>{text(pendingScanMode === "normal" ? "Normal mode" : "Gentle mode")} {text("setup")}</h3>
            <p className="subtle">
              {text(scanOptionsDraft.javOnly !== false
                ? "JAV-only scan: files without a recognizable movie code or a European movie release name (title + year + quality tag) in the filename or immediate folder are skipped. Turn off \"JAV-only\" below to import all video files."
                : "All video files will be imported regardless of filename pattern.")}
              {text(" Original files are kept.")}
            </p>
          </div>
          <div className="scan-modal-badges">
            <span>{text(systemScan ? "Whole system" : scanSourceMode === "saved" ? "Saved folders" : "New folder")}</span>
            <span>{text(pendingScanMode === "normal" ? "Normal" : "Gentle")}</span>
          </div>
        </div>

        {/* ── SECTION 0: Scan source ── */}
        <div className="scan-section">
          <p className="scan-section-label">🧭 {text("Scan source")}</p>
          <div className="options-grid">
            <label className="toggle-field">
              <input checked={scanSourceMode === "system"} type="radio" name="scan-source" onChange={() => {
                onChangeScanSource("system");
                onChangeScanOption("fileAction", "inplace");
                onChangeScanOption("autoResolveDuplicates", false);
                onChangeScanOption("autoConvertToMp4", false);
                onChangeScanOption("autoDownloadSubtitleFromSubtitleCat", false);
                onChangeScanOption("importOnlyCompleteVideos", true);
                onChangeScanOption("importBetterQuality", false);

                onChangeScanOption("scanAllSubfolders", true);
                onChangeScanOption("autoMatchSubtitle", true);
              }} />
              <span>{text("Whole system — connected drives, no moving")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={scanSourceMode === "saved"}
                onChange={() => onChangeScanSource("saved")}
                type="radio"
                name="scan-source"
              />
              <span>{text("Scan saved library folders")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={scanSourceMode === "folder"}
                onChange={() => onChangeScanSource("folder")}
                type="radio"
                name="scan-source"
              />
              <span>{text("Choose a new folder")}</span>
            </label>
          </div>
        </div>

        {/* ── SECTION 1: Library destination ── */}
        <div className="scan-section">
          <p className="scan-section-label">{text("Library folder destination")}</p>
          <div className="scan-library-path">
            {!isMove ? (
              <span>{text("Original video locations — no destination folder needed")}</span>
            ) : libraryPath || (
              <span className="muted-inline">
                {text("Not set. Imported files stay under the scanned root unless organization options move them.")}
                <br />
                <small>{text("Set a library path in Settings ")}{">"} {text("Library storage")}</small>
              </span>
            )}
            {isMove && libraryPath && (
              <span className="path-chip">{libraryPath}</span>
            )}
          </div>
        </div>

        {/* ── SECTION 2: File handling ── */}
        <div className="scan-section">
          <p className="scan-section-label">{text("File handling")}</p>
          <p className="subtle" style={{ margin: "0.25rem 0 0" }}>
            {actionDescriptions[fileAction]}
          </p>
        </div>

        {/* ── SECTION 3: Scan options ── */}
        <div className="scan-section">
          <p className="scan-section-label">⚙️ {text("Scan options")}</p>
          <div className="scan-options-grid">
            <label className="toggle-field">
              <input
                disabled={systemScan}
                checked={!systemScan && isInplace}
                onChange={() => onChangeScanOption("fileAction", "inplace")}
                type="radio"
                name="import-placement"
              />
              <span>
                {text("Import in place — keep files in their original folders")}
              </span>
            </label>
            <label className="toggle-field">
              <input disabled={systemScan} checked={!systemScan && isRename} type="radio" name="import-placement"
                onChange={() => onChangeScanOption("fileAction", "rename")} />
              <span>{text("Rename only — keep files in their current folders")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={systemScan}
                checked={!systemScan && fileAction === "move"}
                onChange={() => onChangeScanOption("fileAction", "move")}
                type="radio"
                name="import-placement"
              />
              <span>{text("Move to library folder — keep original filename")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={systemScan}
                checked={!systemScan && fileAction === "move-rename"}
                onChange={() => onChangeScanOption("fileAction", "move-rename")}
                type="radio"
                name="import-placement"
              />
              <span>{text("Move and rename files into library folders")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={scanOptionsDraft.javOnly !== false}
                onChange={(e) => onChangeScanOption("javOnly", e.target.checked)}
                type="checkbox"
              />
              <span>{text("JAV-only scan — skip files without a recognizable movie code (e.g. ABC-123, FC2-PPV-123456) or European movie release name (e.g. Movie.Name.2011.1080p.BluRay)")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={scanOptionsDraft.skipPortraitVideos !== false}
                onChange={(e) => onChangeScanOption("skipPortraitVideos", e.target.checked)}
                type="checkbox"
              />
              <span>{text("Skip portrait videos — vertical videos are not added to the library")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={systemScan || !isMove || fileAction !== "move-rename"}
                checked={!systemScan && fileAction === "move-rename" && scanOptionsDraft.autoMetadataRename !== false}
                onChange={(e) => onChangeScanOption("autoMetadataRename", e.target.checked)}
                type="checkbox"
              />
              <span>{text("Auto-rename using metadata — use online title (JAVDatabase, JavDB, IMDb, TMDB) for file and folder names")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={scanOptionsDraft.importOnlyCompleteVideos}
                onChange={(e) => onChangeScanOption("importOnlyCompleteVideos", e.target.checked)}
                type="checkbox"
              />
              <span>{text("Skip unfinished or damaged videos (checks file stability and video data)")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={systemScan || isRename}
                checked={!isRename && scanOptionsDraft.importBetterQuality}
                onChange={(e) => onChangeScanOption("importBetterQuality", e.target.checked)}
                type="checkbox"
              />
              <span>{text("Prefer better quality")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={isRename}
                checked={!isRename && scanOptionsDraft.autoResolveDuplicates}
                onChange={(e) => onChangeScanOption("autoResolveDuplicates", e.target.checked)}
                type="checkbox"
              />
              <span>{text(systemScan ? "Auto-resolve duplicate videos — keep highest resolution in library; keep all files on disk" : "Auto-resolve duplicates and keep the best file (deletes lower-quality duplicates)")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={systemScan}
                checked={scanOptionsDraft.scanAllSubfolders}
                onChange={(e) => onChangeScanOption("scanAllSubfolders", e.target.checked)}
                type="checkbox"
              />
              <span>{text("Scan all subfolders")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={scanOptionsDraft.resolveLongPath}
                onChange={(e) => onChangeScanOption("resolveLongPath", e.target.checked)}
                type="checkbox"
              />
              <span>{text(systemScan ? "Resolve long file paths for new MP4 and subtitle files (keep originals unchanged)" : "Resolve long file paths (applies when moving or renaming)")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={isRename}
                checked={!isRename && scanOptionsDraft.autoConvertToMp4}
                onChange={(e) => onChangeScanOption("autoConvertToMp4", e.target.checked)}
                type="checkbox"
              />
              <span>{text("Convert to MP4 — keep original file")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={systemScan || isRename}
                checked={isRename || scanOptionsDraft.autoMatchSubtitle}
                onChange={(e) => onChangeScanOption("autoMatchSubtitle", e.target.checked)}
                type="checkbox"
              />
              <span>{text("Auto-match local subtitle files")}</span>
            </label>
            <label className="toggle-field">
              <input
                disabled={isRename}
                checked={!isRename && scanOptionsDraft.autoDownloadSubtitleFromSubtitleCat}
                onChange={(e) =>
                  onChangeScanOption("autoDownloadSubtitleFromSubtitleCat", e.target.checked)
                }
                type="checkbox"
              />
              <span>{text("Download from SubtitleCat when no local subtitle matches")}</span>
            </label>
            <label className="toggle-field">
              <span>{text("Preferred SubtitleCat language")}</span>
              <select
                value={scanOptionsDraft.preferredSubtitleLanguage}
                onChange={(e) =>
                  onChangeScanOption("preferredSubtitleLanguage", e.target.value as ScanAutomationOptions["preferredSubtitleLanguage"])
                }
                disabled={isRename || !scanOptionsDraft.autoDownloadSubtitleFromSubtitleCat}
              >
                <option value="zh-hans">{text("Chinese Simplified")}</option>
                <option value="zh-hant">{text("Chinese Traditional")}</option>
                <option value="zh">{text("Chinese")}</option>
                <option value="en">{text("English")}</option>
                <option value="ja">{text("Japanese")}</option>
                <option value="ko">{text("Korean")}</option>
                <option value="fr">{text("French")}</option>
                <option value="es">{text("Spanish")}</option>
                <option value="de">{text("German")}</option>
                <option value="pt">{text("Portuguese")}</option>
                <option value="th">{text("Thai")}</option>
                <option value="vi">{text("Vietnamese")}</option>
                <option value="id">{text("Indonesian")}</option>
                <option value="ar">{text("Arabic")}</option>
                <option value="ru">{text("Russian")}</option>
                <option value="it">{text("Italian")}</option>
              </select>
            </label>
            <label className="toggle-field">
              <input
                checked={scanOptionsDraft.addToNormalModeLibrary}
                onChange={(e) =>
                  onChangeScanOption("addToNormalModeLibrary", e.target.checked)
                }
                type="checkbox"
              />
              <span>{text("Add to Normal Mode")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={scanOptionsDraft.addToGentleModeLibrary}
                onChange={(e) =>
                  onChangeScanOption("addToGentleModeLibrary", e.target.checked)
                }
                type="checkbox"
              />
              <span>{text("Add to Gentle Mode")}</span>
            </label>
          </div>
        </div>

        <div className="inline-actions scan-modal-actions">
          <button className="primary-button" onClick={onConfirm} type="button">
            {text(scanSourceMode === "system" ? "Scan whole system (no moving)" : scanSourceMode === "saved" ? "Rescan saved folders" : "Scan chosen folder")}
          </button>
          <button className="ghost-button" onClick={onClose} type="button">
            {text("Cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
