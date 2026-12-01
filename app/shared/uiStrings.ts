// UI string catalogue for the app chrome (sidebar, top bar, settings
// sections). The operator picks English or 中文 in Settings → Language; every
// translated surface reads its strings through `t(key, uiLanguage)`. Keys not
// yet translated fall back to the English copy, so the catalogue can grow one
// surface at a time without blank labels.
import type { UiLanguage } from "./contracts";

type StringTable = Record<string, string>;

const en: StringTable = {
  "nav.home": "Home",
  "nav.library": "Library",
  "nav.generation": "Subtitles",
  "nav.player": "▶ Player",
  "nav.settings": "Settings",
  "nav.browser": "Browser",
  "sidebar.eyebrow": "Electron Desktop",
  "sidebar.copy": "Local-first media management with Electron main process logic, React renderer pages, SQLite storage, and room for FFmpeg automation.",
  "sidebar.expand": "Expand sidebar",
  "sidebar.collapse": "Collapse sidebar",
  "sidebar.scanFirst": "Scan your library first to access this page",
  "sidebar.scanOptions": "Scan options",
  "sidebar.scan": "Scan",
  "sidebar.scanNormal": "Scan normal folder",
  "sidebar.scanGentle": "Scan gentle folder",
  "sidebar.scanning": "Scanning…",
  "sidebar.stopScan": "Stop scan",
  "sidebar.stopScanHint": "Stop the running scan",
  "sidebar.movies": "Movies",
  "sidebar.resize": "Drag to resize sidebar",
  "topbar.search": "Search",
  "topbar.searchPlaceholder": "Search titles, video IDs, filenames...",
  "topbar.searchHint": "Search titles, video IDs, filenames, keywords",
  "topbar.gentleOn": "Gentle on",
  "topbar.gentleOff": "Gentle off",
  "topbar.monitorScan": "Scan",
  "topbar.monitorConvert": "Convert",
  "topbar.monitorSubtitles": "Subtitles",
  "settings.language": "Language",
  "settings.languageHint": "Interface language. Applies immediately.",
  "settings.titleLanguage": "Title language",
  "settings.titleLanguageHint": "Which title the library shows: the original metadata title, the English title, or the Chinese title (falls back to the original when a title is missing).",
  "settings.titleOriginal": "Original title",
  "settings.titleEnglish": "English title",
  "settings.titleChinese": "Chinese title",
  "settings.uiEnglish": "English",
  "settings.uiChinese": "中文",
  "detail.titlesHeading": "Bilingual titles",
  "detail.titleEn": "English title",
  "detail.titleZh": "Chinese title",
  "detail.titlePlaceholder": "Leave empty to keep using the original title."
};

const zh: StringTable = {
  "nav.home": "首页",
  "nav.library": "媒体库",
  "nav.generation": "字幕",
  "nav.player": "▶ 播放器",
  "nav.settings": "设置",
  "nav.browser": "浏览器",
  "sidebar.eyebrow": "Electron 桌面版",
  "sidebar.copy": "本地优先的媒体管理：Electron 主进程逻辑、React 渲染页面、SQLite 存储，并预留 FFmpeg 自动化能力。",
  "sidebar.expand": "展开侧边栏",
  "sidebar.collapse": "收起侧边栏",
  "sidebar.scanFirst": "请先扫描媒体库才能访问此页面",
  "sidebar.scanOptions": "扫描选项",
  "sidebar.scan": "扫描",
  "sidebar.scanNormal": "扫描普通文件夹",
  "sidebar.scanGentle": "扫描 Gentle 文件夹",
  "sidebar.scanning": "扫描中…",
  "sidebar.stopScan": "停止扫描",
  "sidebar.stopScanHint": "停止正在运行的扫描",
  "sidebar.movies": "影片",
  "sidebar.resize": "拖动调整侧边栏宽度",
  "topbar.search": "搜索",
  "topbar.searchPlaceholder": "搜索片名、番号、文件名…",
  "topbar.searchHint": "搜索片名、番号、文件名、关键词",
  "topbar.gentleOn": "Gentle 已开启",
  "topbar.gentleOff": "Gentle 已关闭",
  "topbar.monitorScan": "扫描",
  "topbar.monitorConvert": "转码",
  "topbar.monitorSubtitles": "字幕",
  "settings.language": "界面语言",
  "settings.languageHint": "界面显示语言，选择后立即生效。",
  "settings.titleLanguage": "片名语言",
  "settings.titleLanguageHint": "媒体库显示哪种片名：原始片名、英文片名或中文片名（缺少对应语言时回退到原始片名）。",
  "settings.titleOriginal": "原始片名",
  "settings.titleEnglish": "英文片名",
  "settings.titleChinese": "中文片名",
  "settings.uiEnglish": "English",
  "settings.uiChinese": "中文",
  "detail.titlesHeading": "双语言片名",
  "detail.titleEn": "英文片名",
  "detail.titleZh": "中文片名",
  "detail.titlePlaceholder": "留空则继续使用原始片名。"
};

const tables: Record<UiLanguage, StringTable> = { en, zh };

/** Looks up one chrome string. Missing translations fall back to English, and
 *  a fully unknown key returns the key itself so the bug is visible. */
export function t(key: string, uiLanguage: UiLanguage): string {
  return tables[uiLanguage]?.[key] ?? en[key] ?? key;
}
