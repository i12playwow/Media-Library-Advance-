import React, { useEffect, useState } from "react";
import { GuardsChainSection } from "./GuardsChainCard";
import { LibraryBackupSection } from "./LibraryBackupSection";
import { CatalogSnapshotSection } from "./CatalogSnapshotSection";
import { LibraryHealthSection } from "./LibraryHealthSection";
import type {
  AppShellState,
  MetadataSettings,
  MovieLabelField,
  OrganizationSettings,
  PlayerSettings,
  SubtitleGenerationModel,
  SubtitleModelAvailability,
  SubtitleScanResult,
  SubtitleTranslationProvider,
  TitleLanguage,
  UiLanguage,
} from "../../../shared/contracts";
import { t } from "../../../shared/uiStrings";
import { useUiPreferences } from "../hooks/useUiPreferences";
import {
  DEFAULT_MOVIE_LABEL_FIELDS,
  MOVIE_LABEL_FIELDS,
  normalizeMovieLabelFields,
} from "../../../shared/movieLabels";
import {
  DEFAULT_ORGANIZATION_SETTINGS,
  ORGANIZATION_TEMPLATE_TOKENS,
} from "../../../shared/organizationTemplates";

interface OrganizationPreview {
  normalPath: string;
  gentlePath: string;
  fileName: string;
}

// Baked at build time by vite's define (see vite.config.ts): the package
// version and the build date, shown in Settings → System.
declare const __BUILD_STAMP__: string;
const BUILD_STAMP = __BUILD_STAMP__;

interface GentleSaveStatus {
  message: string;
  tone: "success" | "error";
}

/** Swaps one field with its neighbour so the operator can order the rows the
 *  way the cards should read. Out-of-range moves are a no-op. */
function moveLabelField(
  fields: readonly MovieLabelField[],
  index: number,
  delta: -1 | 1
): MovieLabelField[] {
  const next = [...fields];
  const target = index + delta;
  if (index < 0 || target < 0 || target >= next.length) {
    return next;
  }
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

interface SettingsPageProps {
  appState: AppShellState;

  /** Movies currently selected on the Library page; the backup panel offers
   *  them as a narrower scope than "the whole library". */
  selectedMovieIds?: string[];

  // metadata settings
  metadataDraft: MetadataSettings;
  setMetadataDraft: React.Dispatch<React.SetStateAction<MetadataSettings>>;
  onSaveMetadataSettings: () => Promise<void>;
  onBackfillPosters: () => Promise<void>;

  // organization settings
  organizationDraft: OrganizationSettings;
  setOrganizationDraft: React.Dispatch<React.SetStateAction<OrganizationSettings>>;
  themeModeDraft: "dark" | "light";
  setThemeModeDraft: React.Dispatch<React.SetStateAction<"dark" | "light">>;
  onSaveThemeMode: () => Promise<void>;
  onSaveMovieLabelFields: (fields: MovieLabelField[]) => Promise<void>;
  organizationPreview: OrganizationPreview;
  onSaveOrganizationSettings: () => Promise<void>;
  applyOrganizationPreset: (preset: OrganizationSettings) => void;
  insertOrganizationToken: (token: string) => void;
  setFocusedOrganizationField: React.Dispatch<React.SetStateAction<keyof OrganizationSettings>>;

  // player settings (for the settings panel sliders)
  playerSettings: PlayerSettings;
  setPlayerSettings: React.Dispatch<React.SetStateAction<PlayerSettings>>;
  setPlayerVolume: (v: number) => void;
  onSavePlayerSettings: () => Promise<void>;

  // subtitle dirs
  subtitleScanRunning: boolean;
  subtitleScanResult: SubtitleScanResult | null;
  onAddSubtitleDir: () => Promise<void>;
  onRemoveSubtitleDir: (dir: string) => Promise<void>;
  onRunSubtitleScan: () => Promise<void>;

  // library path browse
  onPickLibraryFolder: () => Promise<string | undefined>;
}

export function SettingsPage({
  appState,
  selectedMovieIds,
  metadataDraft,
  setMetadataDraft,
  onSaveMetadataSettings,
  onBackfillPosters,
  organizationDraft,
  setOrganizationDraft,
  themeModeDraft,
  setThemeModeDraft,
  onSaveThemeMode,
  onSaveMovieLabelFields,
  organizationPreview,
  onSaveOrganizationSettings,
  applyOrganizationPreset,
  insertOrganizationToken,
  setFocusedOrganizationField,
  playerSettings,
  setPlayerSettings,
  setPlayerVolume,
  onSavePlayerSettings,
  subtitleScanRunning,
  subtitleScanResult,
  onAddSubtitleDir,
  onRemoveSubtitleDir,
  onRunSubtitleScan,
  onPickLibraryFolder
}: SettingsPageProps) {
  const { uiLanguage } = useUiPreferences();
  const tr = (key: string, values?: Record<string, string | number>) => {
    let value = t(key, uiLanguage);
    for (const [name, replacement] of Object.entries(values ?? {})) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  };
  const whisperModels: SubtitleGenerationModel[] = ["small", "medium", "large-v3"];
  const gentleShortcutInputId = "gentle-shortcut-key";
  const [gentleShortcutDraft, setGentleShortcutDraft] = useState("");
  const [gentleSaveStatus, setGentleSaveStatus] = useState<GentleSaveStatus | null>(null);
  const [displayNameDraft, setDisplayNameDraft] = useState(appState.displayName);
  const [displayNameSaved, setDisplayNameSaved] = useState(false);
  const [movieLabelFieldsDraft, setMovieLabelFieldsDraft] = useState<MovieLabelField[]>(
    () => normalizeMovieLabelFields(appState.movieLabelFields)
  );
  const [movieLabelFieldsSaved, setMovieLabelFieldsSaved] = useState(false);
  const [subtitleModelStatuses, setSubtitleModelStatuses] = useState<SubtitleModelAvailability[]>([]);
  const [isRefreshingSubtitleModels, setIsRefreshingSubtitleModels] = useState(false);
  const [translationProviderDraft, setTranslationProviderDraft] = useState<SubtitleTranslationProvider>("local");
  const [googleApiKeyDraft, setGoogleApiKeyDraft] = useState("");
  const [hasGoogleApiKey, setHasGoogleApiKey] = useState(false);
  const [translationSettingsMessage, setTranslationSettingsMessage] = useState("");

  const refreshSubtitleModelStatuses = async () => {
    setIsRefreshingSubtitleModels(true);
    try {
      const statuses = await Promise.all(
        whisperModels.map((model) => window.desktopApi.getSubtitleModelAvailability(model))
      );
      setSubtitleModelStatuses(statuses);
    } catch {
      setSubtitleModelStatuses(
        whisperModels.map((model) => ({
          model,
          available: false,
          modelPath: null,
          message: tr("settings.modelStatusUnavailable"),
        }))
      );
    } finally {
      setIsRefreshingSubtitleModels(false);
    }
  };

  useEffect(() => {
    // Load current shortcut on mount
    void window.desktopApi.getGentleShortcut().then(setGentleShortcutDraft);
    void window.desktopApi.getSubtitleTranslationSettings().then((settings) => {
      setTranslationProviderDraft(settings.provider);
      setHasGoogleApiKey(settings.hasGoogleApiKey);
    });
    void refreshSubtitleModelStatuses();
  }, []);

  const handleSaveGentleShortcut = async () => {
    setGentleSaveStatus(null);
    try {
      const nextShortcut = gentleShortcutDraft.trim() || "Ctrl+Alt+D";
      await window.desktopApi.setGentleShortcut(nextShortcut);
      window.dispatchEvent(
        new CustomEvent("mla:gentleShortcutChanged", {
          detail: nextShortcut,
        })
      );
      setGentleShortcutDraft(nextShortcut);
      setGentleSaveStatus({ message: tr("settings.savedExclaim"), tone: "success" });
    } catch (e) {
      setGentleSaveStatus({ message: tr("settings.saveFailed"), tone: "error" });
    }
  };

  const handleSaveDisplayName = async () => {
    try {
      await window.desktopApi.setDisplayName(displayNameDraft);
      setDisplayNameSaved(true);
      window.setTimeout(() => setDisplayNameSaved(false), 1800);
    } catch {
      setDisplayNameSaved(false);
    }
  };

  const handleSaveMovieLabelFields = async () => {
    try {
      await onSaveMovieLabelFields(normalizeMovieLabelFields(movieLabelFieldsDraft));
      setMovieLabelFieldsSaved(true);
      window.setTimeout(() => setMovieLabelFieldsSaved(false), 1800);
    } catch {
      setMovieLabelFieldsSaved(false);
    }
  };
  return (
    <section className="page settings-page">
      <div className="settings-grid">

        {/* ── Web posters ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.webPostersEyebrow")}</p>
          <h3>{tr("settings.onlineMetadata")}</h3>
          <p className="subtle">
            {tr("settings.onlineMetadataHelp")}
          </p>
          <p className="subtle">
            {tr("settings.tokenSource")}{" "}
            <a
              href="https://developer.themoviedb.org/docs/getting-started"
              rel="noreferrer"
              target="_blank"
            >
              TMDB Getting Started
            </a>
            {tr("settings.tokenSourceTail")}
          </p>
          <div className="settings-form">
            <label className="form-field">
              <span>{tr("settings.tmdbTokenLabel")}</span>
              <input
                className="search-input"
                onChange={(event) =>
                  setMetadataDraft((current) => ({
                    ...current,
                    tmdbReadAccessToken: event.target.value,
                  }))
                }
                placeholder={tr("settings.tmdbTokenPlaceholder")}
                type="password"
                value={metadataDraft.tmdbReadAccessToken}
              />
            </label>
            <label className="form-field">
              <span>{tr("settings.theporndbTokenLabel")}</span>
              <input
                className="search-input"
                onChange={(event) =>
                  setMetadataDraft((current) => ({
                    ...current,
                    theporndbApiKey: event.target.value,
                  }))
                }
                placeholder={tr("settings.theporndbTokenPlaceholder")}
                type="password"
                value={metadataDraft.theporndbApiKey}
              />
            </label>
            <label className="form-field">
              <span>{tr("settings.metadataLanguage")}</span>
              <input
                className="search-input"
                onChange={(event) =>
                  setMetadataDraft((current) => ({
                    ...current,
                    language: event.target.value,
                  }))
                }
                placeholder="en-US"
                type="text"
                value={metadataDraft.language}
              />
            </label>
            <label className="form-field">
              <span>{tr("settings.metadataRegion")}</span>
              <input
                className="search-input"
                onChange={(event) =>
                  setMetadataDraft((current) => ({
                    ...current,
                    region: event.target.value,
                  }))
                }
                placeholder="US"
                type="text"
                value={metadataDraft.region}
              />
            </label>
            <label className="form-field">
              <span>{tr("settings.sourceProfile")}</span>
              <select
                className="search-input"
                onChange={(event) =>
                  setMetadataDraft((current) => ({
                    ...current,
                    sourceProfile: event.target.value as
                      | "auto"
                      | "adult-first"
                      | "mainstream-first"
                      | "local-only",
                  }))
                }
                value={metadataDraft.sourceProfile}
              >
                <option value="auto">{tr("settings.sourceAuto")}</option>
                <option value="adult-first">{tr("settings.sourceAdultFirst")}</option>
                <option value="mainstream-first">{tr("settings.sourceMainstreamFirst")}</option>
                <option value="local-only">{tr("settings.sourceLocalOnly")}</option>
              </select>
            </label>
            <label className="toggle-field">
              <input
                checked={metadataDraft.autoFetchWebPosters}
                onChange={(event) =>
                  setMetadataDraft((current) => ({
                    ...current,
                    autoFetchWebPosters: event.target.checked,
                  }))
                }
                type="checkbox"
              />
              <span>{tr("settings.autoFetchPosters")}</span>
            </label>
            <label className="toggle-field">
              <input
                checked={metadataDraft.tmdbNonCommercialUse}
                onChange={(event) =>
                  setMetadataDraft((current) => ({
                    ...current,
                    tmdbNonCommercialUse: event.target.checked,
                  }))
                }
                type="checkbox"
              />
                <span>{tr("settings.tmdbTerms")}</span>
              </label>
            <p className="subtle">
              {tr("settings.sourceProfileHelp")}
            </p>
            <div className="inline-actions">
              <button
                className="primary-button"
                onClick={() => void onSaveMetadataSettings()}
                type="button"
              >
                {tr("settings.saveMetadata")}
              </button>
              <button
                className="secondary-button"
                onClick={() => void onBackfillPosters()}
                type="button"
              >
                {tr("settings.refreshPosters")}
              </button>
            </div>
          </div>
          <p className="subtle">
            {tr("settings.tmdbDisclaimer")}
          </p>
        </div>

        {/* ── Naming setup ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.namingEyebrow")}</p>
          <h3>{tr("settings.namingHeading")}</h3>
          <p className="subtle">
            {tr("settings.namingHelp")}
          </p>
          <div className="settings-form">
            <div className="inline-actions">
              <button
                className="secondary-button"
                onClick={() => applyOrganizationPreset({ ...DEFAULT_ORGANIZATION_SETTINGS })}
                type="button"
              >
                {tr("settings.useDefault")}
              </button>
              <button
                className="ghost-button"
                onClick={() =>
                  applyOrganizationPreset({
                    normalPathTemplate: "{dvdId} {title}",
                    gentlePathTemplate: "{studio}/{actress}/{dvdId} {title}",
                    fileNameTemplate: "{dvdId} {title}",
                    normalLibraryPath: organizationDraft.normalLibraryPath,
                    gentleLibraryPath: organizationDraft.gentleLibraryPath,
                  })
                }
                type="button"
              >
                {tr("settings.idTitlePreset")}
              </button>
            </div>

            <div className="token-bank">
              {ORGANIZATION_TEMPLATE_TOKENS.map((item) => (
                <button
                  className="token-chip"
                  key={item.token}
                  onClick={() => insertOrganizationToken(item.token)}
                  type="button"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <p className="subtle">
              {tr("settings.tokenBankHelp")}
            </p>

            <label className="form-field">
              <span>{tr("settings.normalPathTemplate")}</span>
              <input
                className="search-input template-input"
                onChange={(event) =>
                  setOrganizationDraft((current) => ({
                    ...current,
                    normalPathTemplate: event.target.value,
                  }))
                }
                onFocus={() => setFocusedOrganizationField("normalPathTemplate")}
                placeholder="{title} ({year})"
                type="text"
                value={organizationDraft.normalPathTemplate}
              />
            </label>

            <label className="form-field">
              <span>{tr("settings.gentlePathTemplate")}</span>
              <input
                className="search-input template-input"
                onChange={(event) =>
                  setOrganizationDraft((current) => ({
                    ...current,
                    gentlePathTemplate: event.target.value,
                  }))
                }
                onFocus={() => setFocusedOrganizationField("gentlePathTemplate")}
                placeholder="{studio}/{actress}/{dvdId}"
                type="text"
                value={organizationDraft.gentlePathTemplate}
              />
            </label>

            <label className="form-field">
              <span>{tr("settings.fileNameTemplate")}</span>
              <input
                className="search-input template-input"
                onChange={(event) =>
                  setOrganizationDraft((current) => ({
                    ...current,
                    fileNameTemplate: event.target.value,
                  }))
                }
                onFocus={() => setFocusedOrganizationField("fileNameTemplate")}
                placeholder="{dvdId}"
                type="text"
                value={organizationDraft.fileNameTemplate}
              />
            </label>

            <div className="template-preview-card">
              <span className="label">{tr("settings.previewLabel")}</span>
              <code>{tr("settings.previewNormal", { path: organizationPreview.normalPath })}</code>
              <code>{tr("settings.previewGentle", { path: organizationPreview.gentlePath })}</code>
              <code>
                {tr("settings.previewFiles", { name: organizationPreview.fileName })}
              </code>
            </div>

            <div className="inline-actions">
              <button
                className="primary-button"
                onClick={() => void onSaveOrganizationSettings()}
                type="button"
              >
                {tr("settings.saveNaming")}
              </button>
            </div>
          </div>
        </div>

        {/* ── Library storage ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.storageEyebrow")}</p>
          <h3>{tr("settings.storageHeading")}</h3>
          <p className="subtle">{tr("settings.storageHelp")}</p>
          <div className="settings-form">
            <div className="form-field">
              <span>{tr("settings.normalBasePath")}</span>
              <div className="path-picker-row">
                <input
                  className="search-input"
                  onChange={(event) =>
                    setOrganizationDraft((current) => ({
                      ...current,
                      normalLibraryPath: event.target.value,
                    }))
                  }
                  placeholder={tr("settings.pathPlaceholder", { path: "D:\\Library\\Normal" })}
                  type="text"
                  value={organizationDraft.normalLibraryPath}
                />
                <button
                  className="secondary-button"
                  onClick={async () => {
                    const picked = await onPickLibraryFolder();
                    if (picked) {
                      setOrganizationDraft((current) => ({
                        ...current,
                        normalLibraryPath: picked,
                      }));
                    }
                  }}
                  type="button"
                >
                  {tr("settings.browse")}
                </button>
                {organizationDraft.normalLibraryPath && (
                  <button
                    className="ghost-button"
                    onClick={() =>
                      setOrganizationDraft((current) => ({
                        ...current,
                        normalLibraryPath: "",
                      }))
                    }
                    type="button"
                  >
                    {tr("settings.clear")}
                  </button>
                )}
              </div>
            </div>
            <div className="form-field">
              <span>{tr("settings.gentleBasePath")}</span>
              <div className="path-picker-row">
                <input
                  className="search-input"
                  onChange={(event) =>
                    setOrganizationDraft((current) => ({
                      ...current,
                      gentleLibraryPath: event.target.value,
                    }))
                  }
                  placeholder={tr("settings.pathPlaceholder", { path: "E:\\Library\\Gentle" })}
                  type="text"
                  value={organizationDraft.gentleLibraryPath}
                />
                <button
                  className="secondary-button"
                  onClick={async () => {
                    const picked = await onPickLibraryFolder();
                    if (picked) {
                      setOrganizationDraft((current) => ({
                        ...current,
                        gentleLibraryPath: picked,
                      }));
                    }
                  }}
                  type="button"
                >
                  {tr("settings.browse")}
                </button>
                {organizationDraft.gentleLibraryPath && (
                  <button
                    className="ghost-button"
                    onClick={() =>
                      setOrganizationDraft((current) => ({
                        ...current,
                        gentleLibraryPath: "",
                      }))
                    }
                    type="button"
                  >
                    {tr("settings.clear")}
                  </button>
                )}
              </div>
            </div>
            <div className="inline-actions">
              <button
                className="primary-button"
                onClick={() => void onSaveOrganizationSettings()}
                type="button"
              >
                {tr("settings.saveLibraryPaths")}
              </button>
            </div>
          </div>
        </div>


        {/* ── Gentle mode security ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.gentleSecurityEyebrow")}</p>
          <h3>{tr("settings.gentleSecurityHeading")}</h3>
          <div className="settings-form">
            <label className="form-field" htmlFor={gentleShortcutInputId}>
              <span>{tr("settings.shortcutKey")}</span>
              <input
                id={gentleShortcutInputId}
                type="text"
                placeholder="Ctrl+Alt+D"
                value={gentleShortcutDraft}
                onChange={e => setGentleShortcutDraft(e.target.value)}
              />
            </label>
            <p className="subtle">{tr("settings.shortcutHelp")}</p>
            <div className="inline-actions">
              <button
                className="primary-button"
                type="button"
                onClick={handleSaveGentleShortcut}
              >
                {tr("settings.saveUnlockShortcut")}
              </button>
              <span
                className={`gentle-save-status${gentleSaveStatus?.tone === "error" ? " is-error" : ""}`}
                aria-live="polite"
              >
                {gentleSaveStatus?.message ?? ""}
              </span>
            </div>
          </div>
        </div>

        <div className="panel">
          <p className="eyebrow">{tr("settings.subtitleTranslationEyebrow")}</p>
          <h3>{tr("settings.translationProviderHeading")}</h3>
          <p className="subtle">{tr("settings.translationHelp")}</p>
          <div className="settings-form">
            <label className="form-field">
              <span>{tr("settings.defaultProvider")}</span>
              <select className="search-input" value={translationProviderDraft} onChange={(event) => setTranslationProviderDraft(event.target.value as SubtitleTranslationProvider)}>
                <option value="local">{tr("settings.providerLocal")}</option>
                <option value="google">{tr("settings.providerGoogle")}</option>
              </select>
            </label>
            <label className="form-field">
              <span>{hasGoogleApiKey ? tr("settings.googleApiKeySaved") : tr("settings.googleApiKeyMissing")}</span>
              <input className="search-input" type="password" autoComplete="new-password" value={googleApiKeyDraft} onChange={(event) => setGoogleApiKeyDraft(event.target.value)} placeholder={tr("settings.googleApiKeyPlaceholder")} />
            </label>
            <div className="inline-actions">
              <button className="ghost-button" type="button" disabled={!hasGoogleApiKey} onClick={async () => { const settings = await window.desktopApi.saveSubtitleTranslationSettings({ provider: translationProviderDraft, clearGoogleApiKey: true }); setHasGoogleApiKey(settings.hasGoogleApiKey); setTranslationSettingsMessage(tr("settings.keyRemoved")); }}>{tr("settings.removeGoogleKey")}</button>
            </div>
            <div className="inline-actions">
              <button className="primary-button" type="button" onClick={async () => { try { const settings = await window.desktopApi.saveSubtitleTranslationSettings({ provider: translationProviderDraft, googleApiKey: googleApiKeyDraft }); setHasGoogleApiKey(settings.hasGoogleApiKey); setGoogleApiKeyDraft(""); setTranslationSettingsMessage(tr("settings.translationSaved")); } catch (error) { setTranslationSettingsMessage(error instanceof Error ? error.message : tr("settings.translationSaveFailed")); } }}>{tr("settings.saveTranslation")}</button>
              <span className="subtle" role="status">{translationSettingsMessage}</span>
            </div>
          </div>
        </div>

        <div className="panel">
          <p className="eyebrow">{tr("settings.whisperEyebrow")}</p>
          <h3>{tr("settings.subgenHeading")}</h3>
          <p className="subtle">{tr("settings.whisperHelp")}</p>
          <div className="inline-actions" style={{ marginBottom: "0.75rem" }}>
            <button
              className="secondary-button"
              disabled={isRefreshingSubtitleModels}
              onClick={() => void refreshSubtitleModelStatuses()}
              type="button"
            >
              {isRefreshingSubtitleModels ? tr("settings.refreshing") : tr("settings.refreshModelStatus")}
            </button>
          </div>
          <div className="home-status-list" style={{ marginTop: 0 }}>
            {subtitleModelStatuses.map((status) => (
              <div key={status.model}>
                <strong>{status.model}</strong>
                <span>
                  {status.available ? tr("settings.installed") : status.message ?? tr("settings.notInstalled")}
                </span>
                {status.modelPath && (
                  <span>{status.modelPath}</span>
                )}
              </div>
            ))}
            {subtitleModelStatuses.length === 0 && (
              <div>
                <strong>{tr("settings.status")}</strong>
                <span>{isRefreshingSubtitleModels ? tr("settings.checkingModels") : tr("settings.noModelStatus")}</span>
              </div>
            )}
          </div>
        </div>

        {/* ── Share ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.devicesEyebrow")}</p>
          <h3>{tr("settings.shareHeading")}</h3>
          <p className="subtle">{tr("settings.shareHelp")}</p>
          <div data-device-share-slot />
        </div>

        {/* ── Language ── */}
        <LanguagePanel />

        {/* ── Appearance ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.appearanceEyebrow")}</p>
          <h3>{tr("settings.themeHeading")}</h3>
          <div className="settings-form">
            <label className="toggle-field">
              <input
                checked={themeModeDraft === "light"}
                onChange={(event) => setThemeModeDraft(event.target.checked ? "light" : "dark")}
                type="checkbox"
              />
              <span>{tr("settings.useLightTheme")}</span>
            </label>
            <label className="form-field">
              <span>{tr("settings.displayName")}</span>
              <input
                className="search-input"
                maxLength={60}
                onChange={(event) => setDisplayNameDraft(event.target.value)}
                placeholder={tr("settings.displayNamePlaceholder")}
                type="text"
                value={displayNameDraft}
              />
            </label>
            <div className="form-field">
              <span>{tr("settings.movieTileLabels")}</span>
              <p className="subtle">{tr("settings.tileLabelsHelp")}</p>
              <ul className="label-field-list">
                {MOVIE_LABEL_FIELDS.map((meta) => {
                  const index = movieLabelFieldsDraft.indexOf(meta.field);
                  const checked = index !== -1;
                  return (
                    <li
                      className={`label-field${checked ? " checked" : ""}`}
                      key={meta.field}
                    >
                      <label className="toggle-field">
                        <input
                          checked={checked || meta.required === true}
                          disabled={meta.required === true}
                          onChange={(event) => {
                            setMovieLabelFieldsDraft((current) =>
                              event.target.checked
                                ? normalizeMovieLabelFields([...current, meta.field])
                                : normalizeMovieLabelFields(
                                    current.filter((field) => field !== meta.field)
                                  )
                            );
                          }}
                          type="checkbox"
                        />
                        <span>{tr(`labelField.${meta.field}.label`)}</span>
                      </label>
                      <small className="label-field-hint">{tr(`labelField.${meta.field}.hint`)}</small>
                      {checked && (
                        <span className="label-field-order">
                          <button
                            aria-label={tr("settings.moveUpLabel", { label: tr(`labelField.${meta.field}.label`) })}
                            disabled={index === 0}
                            onClick={() => setMovieLabelFieldsDraft((current) => moveLabelField(current, index, -1))}
                            title={tr("settings.moveUp")}
                            type="button"
                          >
                            ↑
                          </button>
                          <button
                            aria-label={tr("settings.moveDownLabel", { label: tr(`labelField.${meta.field}.label`) })}
                            disabled={index === movieLabelFieldsDraft.length - 1}
                            onClick={() => setMovieLabelFieldsDraft((current) => moveLabelField(current, index, 1))}
                            title={tr("settings.moveDown")}
                            type="button"
                          >
                            ↓
                          </button>
                          <em>{index + 1}</em>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="inline-actions">
                <button
                  className="ghost-button"
                  onClick={() => setMovieLabelFieldsDraft([...DEFAULT_MOVIE_LABEL_FIELDS])}
                  type="button"
                >
                  {tr("settings.resetDefaults")}
                </button>
                <button
                  className="ghost-button"
                  onClick={() => setMovieLabelFieldsDraft([...MOVIE_LABEL_FIELDS.map((entry) => entry.field)])}
                  type="button"
                >
                  {tr("settings.selectAll")}
                </button>
              </div>
            </div>
            <div className="inline-actions">
              <button
                className="primary-button"
                onClick={() => void handleSaveDisplayName()}
                type="button"
              >
                {displayNameSaved ? tr("settings.savedExclaim") : tr("settings.saveDisplayName")}
              </button>
              <button
                className="primary-button"
                onClick={() => void handleSaveMovieLabelFields()}
                type="button"
              >
                {movieLabelFieldsSaved ? tr("settings.savedExclaim") : tr("settings.saveMovieLabels")}
              </button>
              <button
                className="primary-button"
                onClick={() => void onSaveThemeMode()}
                type="button"
              >
                {tr("settings.saveTheme")}
              </button>
            </div>
          </div>
        </div>

        {/* ── Built-in player ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.playerEyebrow")}</p>
          <h3>{tr("settings.playerHeading")}</h3>
          <div className="settings-form">
            <label>
              {tr("settings.defaultVolume", { percent: Math.round(playerSettings.defaultVolume * 100) })}
              <input
                type="range" min={0} max={3} step={0.05}
                value={playerSettings.defaultVolume}
                onChange={(e) =>
                  setPlayerSettings((s) => ({ ...s, defaultVolume: Number(e.target.value) }))
                }
              />
            </label>
            <label>
              {tr("settings.subtitleFontSize", { size: playerSettings.subtitleFontSize })}
              <input
                type="range" min={12} max={48} step={1}
                value={playerSettings.subtitleFontSize}
                onChange={(e) =>
                  setPlayerSettings((s) => ({ ...s, subtitleFontSize: Number(e.target.value) }))
                }
              />
            </label>
            <label>
              {tr("settings.subtitleColor")}
              <input
                type="color" value={playerSettings.subtitleColor}
                onChange={(e) => setPlayerSettings((s) => ({ ...s, subtitleColor: e.target.value }))}
              />
            </label>
            <label style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <input
                type="checkbox" checked={playerSettings.autoPlayNext}
                onChange={(e) => setPlayerSettings((s) => ({ ...s, autoPlayNext: e.target.checked }))}
              />
              {tr("settings.autoPlayNext")}
            </label>
            <label style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <input
                type="checkbox" checked={playerSettings.rememberPosition}
                onChange={(e) => setPlayerSettings((s) => ({ ...s, rememberPosition: e.target.checked }))}
              />
              {tr("settings.rememberPosition")}
            </label>
            <label>
              {tr("settings.videoFilterPreset")}
              <select
                value={playerSettings.videoFilterPreset}
                onChange={(e) =>
                  setPlayerSettings((s) => ({
                    ...s,
                    videoFilterPreset: e.target.value as PlayerSettings["videoFilterPreset"],
                  }))
                }
              >
                <option value="none">{tr("settings.filterNone")}</option>
                <option value="vivid">{tr("settings.filterVivid")}</option>
                <option value="warm">{tr("settings.filterWarm")}</option>
                <option value="cool">{tr("settings.filterCool")}</option>
                <option value="mono">{tr("settings.filterMono")}</option>
                <option value="sepia">{tr("settings.filterSepia")}</option>
              </select>
            </label>
            <label>
              {tr("settings.filterStrength", { percent: playerSettings.videoFilterStrength })}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={playerSettings.videoFilterStrength}
                onChange={(e) =>
                  setPlayerSettings((s) => ({ ...s, videoFilterStrength: Number(e.target.value) }))
                }
              />
            </label>
            <div className="inline-actions">
              <button
                className="primary-button"
                type="button"
                onClick={async () => {
                  await onSavePlayerSettings();
                  setPlayerVolume(playerSettings.defaultVolume);
                }}
              >
                {tr("settings.savePlayer")}
              </button>
            </div>
          </div>
        </div>

        {/* ── Small backup (catalog snapshot) ── */}
        <CatalogSnapshotSection />

        {/* ── Back up all movies ── */}
        <LibraryBackupSection selectedIds={selectedMovieIds} />

        {/* ── Library health ── */}
        <LibraryHealthSection />

        {/* ── Guards chain ── */}
        <GuardsChainSection />

        {/* ── System ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.systemEyebrow")}</p>
          <h3>{tr("settings.appStateHeading")}</h3>
          <ul className="plain-list">
            <li>{tr("settings.platform", { platform: appState.platform })}</li>
            <li>{tr("settings.version", { version: appState.version })}</li>
            <li>{tr("settings.build", { build: BUILD_STAMP })}</li>
            <li>{tr("settings.gentleUnlockedState", { state: appState.gentleUnlocked ? tr("settings.yes") : tr("settings.no") })}</li>
            <li>{tr("settings.defaultShortcut", { shortcut: "Ctrl+Alt+D" })}</li>
          </ul>
        </div>

        {/* ── Library roots ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.libraryRootsEyebrow")}</p>
          <h3>{tr("library.normal")}</h3>
          <ul className="plain-list">
            {appState.roots.normal.length > 0 ? (
              appState.roots.normal.map((root) => <li key={root}>{root}</li>)
            ) : (
              <li>{tr("settings.noNormalRoots")}</li>
            )}
          </ul>
          <h3>{tr("library.gentle")}</h3>
          <ul className="plain-list">
            {appState.roots.gentle.length > 0 ? (
              appState.roots.gentle.map((root) => <li key={root}>{root}</li>)
            ) : (
              <li>{tr("settings.noGentleRoots")}</li>
            )}
          </ul>
        </div>

        {/* ── Subtitle Directories ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.subtitleFoldersEyebrow")}</p>
          <p className="subtle" style={{ marginBottom: "0.75rem" }}>
            {tr("settings.subtitleFoldersHelp")}
          </p>
          <ul className="plain-list" style={{ marginBottom: "0.75rem" }}>
            {appState.subtitleDirs.length > 0 ? (
              appState.subtitleDirs.map((dir) => (
                <li key={dir} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <span style={{ flex: 1, wordBreak: "break-all" }}>{dir}</span>
                  <button
                    aria-label={tr("settings.removeSubtitleDir", { dir })}
                    className="ghost-button"
                    type="button"
                    onClick={() => void onRemoveSubtitleDir(dir)}
                  >✕</button>
                </li>
              ))
            ) : (
              <li className="muted-inline">{tr("settings.noSubtitleDirs")}</li>
            )}
          </ul>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <button
              className="secondary-button"
              type="button"
              onClick={() => void onAddSubtitleDir()}
            >
              {tr("settings.addDirectory")}
            </button>
            <button
              className="primary-button"
              type="button"
              disabled={subtitleScanRunning || appState.subtitleDirs.length === 0}
              onClick={() => void onRunSubtitleScan()}
            >
              {subtitleScanRunning ? tr("settings.scanning") : tr("settings.scanSubtitles")}
            </button>
          </div>
          {subtitleScanResult && (
            <div className="subtitle-scan-result">
              <strong>{tr("settings.scanComplete")}</strong> — {tr("settings.scanFilesFound", { count: subtitleScanResult.total })} ·{" "}
              <span style={{ color: "var(--success, #4caf50)" }}>{tr("settings.scanMatched", { count: subtitleScanResult.matched })}</span> ·{" "}
              {tr("settings.scanUnmatched", { count: subtitleScanResult.unmatched })} · {tr("settings.scanSkipped", { count: subtitleScanResult.skipped })}
            </div>
          )}
        </div>

        {/* ── Architecture ── */}
        <div className="panel">
          <p className="eyebrow">{tr("settings.architectureEyebrow")}</p>
          <h3>{tr("settings.architectureHeading")}</h3>
          <ul className="plain-list">
            <li>{tr("settings.archScan")}</li>
            <li>{tr("settings.archSqlite")}</li>
            <li>{tr("settings.archPosters")}</li>
            <li>{tr("settings.archIpc")}</li>
          </ul>
        </div>

      </div>
    </section>
  );
}

/** Language preferences: interface language + which title language the
 *  library shows. Both apply immediately through the shared preferences
 *  context — no draft state, no separate save button. */
function LanguagePanel() {
  const { titleLanguage, uiLanguage, setTitleLanguage, setUiLanguage } = useUiPreferences();
  const tr = (key: string) => t(key, uiLanguage);
  return (
    <div className="panel">
      <p className="eyebrow">{tr("settings.language")}</p>
      <h3>{tr("settings.language")}</h3>
      <div className="settings-form">
        <label className="form-field">
          <span>{tr("settings.language")}</span>
          <select
            onChange={(event) => setUiLanguage(event.target.value as UiLanguage)}
            value={uiLanguage}
          >
            <option value="en">{tr("settings.uiEnglish")}</option>
            <option value="zh">{tr("settings.uiChinese")}</option>
          </select>
          <p className="subtle">{tr("settings.languageHint")}</p>
        </label>
        <label className="form-field">
          <span>{tr("settings.titleLanguage")}</span>
          <select
            onChange={(event) => setTitleLanguage(event.target.value as TitleLanguage)}
            value={titleLanguage}
          >
            <option value="original">{tr("settings.titleOriginal")}</option>
            <option value="en">{tr("settings.titleEnglish")}</option>
            <option value="zh">{tr("settings.titleChinese")}</option>
          </select>
          <p className="subtle">{tr("settings.titleLanguageHint")}</p>
        </label>
      </div>
    </div>
  );
}
