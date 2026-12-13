import React, { useState, useEffect, useRef } from "react";
import type { MovieRecord, OnlineSubtitleResult, PlayerSettings } from "../../../shared/contracts";
import type { } from "react";
import { formatTime, getPosterSourceBadge, getPosterSourceLabel } from "../utils";
import { extractStrictJavVideoIdCandidates, extractVideoIdCandidates } from "../../../shared/videoId";
import styles from './PlayerPage.module.css';
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { useUiPreferences } from "../hooks/useUiPreferences";
import { t } from "../../../shared/uiStrings";

function buildVideoFilter(settings: PlayerSettings): string {
  const strength = Math.max(0, Math.min(100, settings.videoFilterStrength)) / 100;
  if (settings.videoFilterPreset === "none" || strength === 0) {
    return "none";
  }

  switch (settings.videoFilterPreset) {
    case "vivid":
      return `saturate(${1 + strength * 0.9}) contrast(${1 + strength * 0.3}) brightness(${1 + strength * 0.08})`;
    case "warm":
      return `sepia(${strength * 0.35}) saturate(${1 + strength * 0.25}) hue-rotate(${-10 * strength}deg) contrast(${1 + strength * 0.05})`;
    case "cool":
      return `saturate(${1 + strength * 0.2}) hue-rotate(${10 * strength}deg) brightness(${1 - strength * 0.04})`;
    case "mono":
      return `grayscale(${strength}) contrast(${1 + strength * 0.2})`;
    case "sepia":
      return `sepia(${strength}) saturate(${1 - strength * 0.15}) contrast(${1 + strength * 0.12})`;
    default:
      return "none";
  }
}

interface PlayerPageProps {
  // movie data
  movies: MovieRecord[];
  allMoviesPool: MovieRecord[];
  playerMovieId: string | null;

  // video element refs
  videoRef: React.RefObject<HTMLVideoElement | null>;
  playerContainerRef: React.RefObject<HTMLElement | null>;
  playerConfigRef: React.RefObject<HTMLElement | null>;
  pendingRestorePositionRef: React.RefObject<number | null>;

  // playback state
  playerFileUrl: string | null;
  playerPlaying: boolean;
  playerMuted: boolean;
  playerVolume: number;
  playerRate: number;
  playerCurrentTime: number;
  playerDuration: number;
  playerPlaybackError: string | null;
  playerIsFullscreen: boolean;
  playerSettings: PlayerSettings;

  // UI state
  playerShowConfig: boolean;
  playerShowMovieList: boolean;
  playerHoveredMovieId: string | null;
  playerShowSubPanel: boolean;

  // subtitle state
  playerSubTrackUrl: string | null;
  playerSubTrackLang: string;
  playerSubTargetLang: string;
  playerSubtitles: OnlineSubtitleResult[];
  playerSubSearching: boolean;
  playerSubHasSearched: boolean;
  playerSubDownloadingId: string | null;

  // setters
  setPlayerPlaying: (v: boolean) => void;
  setPlayerMuted: (v: boolean) => void;
  setPlayerVolume: (v: number) => void;
  setPlayerRate: (v: number) => void;
  setPlayerCurrentTime: (v: number) => void;
  setPlayerDuration: (v: number) => void;
  setPlayerPlaybackError: (v: string | null) => void;
  setPlayerSettings: React.Dispatch<React.SetStateAction<PlayerSettings>>;
  setPlayerShowConfig: React.Dispatch<React.SetStateAction<boolean>>;
  setPlayerShowMovieList: React.Dispatch<React.SetStateAction<boolean>>;
  setPlayerHoveredMovieId: (id: string | null) => void;
  setPlayerShowSubPanel: React.Dispatch<React.SetStateAction<boolean>>;
  setPlayerSubTrackUrl: (url: string | null) => void;
  setPlayerSubTargetLang: (lang: string) => void;
  setPlayerSubtitles: React.Dispatch<React.SetStateAction<OnlineSubtitleResult[]>>;
  setPlayerSubHasSearched: (v: boolean) => void;

  // actions
  loadMovieIntoPlayer: (movie: MovieRecord) => Promise<void>;
  navigatePlaylist: (delta: 1 | -1) => void;
  applySubtitle: (content: string, lang: string) => void;
  handleSearchSubtitles: (videoId: string) => Promise<void>;
  handleDownloadSubtitle: (sub: OnlineSubtitleResult) => Promise<void>;
  convertMovieToMp4: (movie: MovieRecord) => Promise<boolean>;
  handlePlaybackTimeUpdate: (positionSeconds: number) => Promise<void>;
  handlePlaybackEnded: () => Promise<void>;

  // desktop api
  playerSaveSettings: (settings: PlayerSettings) => Promise<void>;
  playerDownloadSubtitleFile: (url: string) => Promise<string | null>;
  playerOpenFile: (filePath: string) => Promise<void>;
  playerShowInFolder: (filePath: string) => Promise<void>;
  detachedWindow?: boolean;
  frameless?: boolean;
  windowMaximized?: boolean;
  onToggleFrameless?: () => void;
  onWindowAction?: (action: "minimize" | "maximize" | "close") => void;
}

export function PlayerPage({
  movies,
  allMoviesPool,
  playerMovieId,
  videoRef,
  playerContainerRef,
  playerConfigRef,
  pendingRestorePositionRef,
  playerFileUrl,
  playerPlaying,
  playerMuted,
  playerVolume,
  playerRate,
  playerCurrentTime,
  playerDuration,
  playerPlaybackError,
  playerIsFullscreen,
  playerSettings,
  playerShowConfig,
  playerShowMovieList,
  playerHoveredMovieId,
  playerShowSubPanel,
  playerSubTrackUrl,
  playerSubTrackLang,
  playerSubTargetLang,
  playerSubtitles,
  playerSubSearching,
  playerSubHasSearched,
  playerSubDownloadingId,
  setPlayerPlaying,
  setPlayerMuted,
  setPlayerVolume,
  setPlayerRate,
  setPlayerCurrentTime,
  setPlayerDuration,
  setPlayerPlaybackError,
  setPlayerSettings,
  setPlayerShowConfig,
  setPlayerShowMovieList,
  setPlayerHoveredMovieId,
  setPlayerShowSubPanel,
  setPlayerSubTrackUrl,
  setPlayerSubTargetLang,
  setPlayerSubtitles,
  setPlayerSubHasSearched,
  loadMovieIntoPlayer,
  navigatePlaylist,
  applySubtitle,
  handleSearchSubtitles,
  handleDownloadSubtitle,
  convertMovieToMp4,
  handlePlaybackTimeUpdate,
  handlePlaybackEnded,
  playerSaveSettings,
  playerDownloadSubtitleFile,
  playerOpenFile,
  detachedWindow = false,
  frameless = false,
  windowMaximized = false,
  onToggleFrameless,
  onWindowAction,
}: PlayerPageProps) {
  const [isConverting, setIsConverting] = useState(false);
  const { uiLanguage, titleLanguage } = useUiPreferences();
  const localText = (english: string, chinese: string) => uiLanguage === "zh" ? chinese : english;
  const playerMovie = movies.find((m) => m.id === playerMovieId) ?? allMoviesPool.find((m) => m.id === playerMovieId) ?? null;
  const allPlayerMovies = allMoviesPool.length > 0 ? allMoviesPool : movies;
  const currentVideoSearchId = (() => {
    if (!playerMovie) return "";
    const stem = (playerMovie.sourcePath ?? "").split(/[\\/]/).pop() ?? "";
    const basename = stem.replace(/\.[^/.]+$/, "");
    return (
      extractStrictJavVideoIdCandidates(basename)[0] ??
      extractVideoIdCandidates(basename)[0] ??
      ""
    );
  })();
  const [videoHidden, setVideoHidden] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [closingDropdown, setClosingDropdown] = useState(false);
  const dropdownTimer = useRef<number | null>(null);
  const videoFilter = buildVideoFilter(playerSettings);
  const nowPlayingDetails = playerMovie
    ? [playerMovie.year ? String(playerMovie.year) : null, playerMovie.resolution, playerMovie.libraryMode]
        .filter(Boolean)
        .join(" · ")
    : "";

  // --- Subtitle search query state (auto-filled with videoId + title) ---
  const [playerSubSearchQuery, setPlayerSubSearchQuery] = useState("");
  const detectedSubtitleId = (() => {
    if (!playerMovie) return "";
    const titleCandidate = extractStrictJavVideoIdCandidates(playerMovie.title)[0] ?? "";
    const stem = (playerMovie.sourcePath ?? "").split(/[\\/]/).pop() ?? "";
    const basename = stem.replace(/\.[^/.]+$/, "");
    return (
      extractStrictJavVideoIdCandidates(playerMovie.videoId ?? "")[0] ??
      titleCandidate ??
      extractStrictJavVideoIdCandidates(basename)[0] ??
      ""
    );
  })();
  useEffect(() => {
    if (playerMovie) {
      setPlayerSubSearchQuery(detectedSubtitleId || playerMovie.title);
    }
  }, [playerMovie, detectedSubtitleId]);

  useEffect(() => {
    if (playerShowMovieList) {
      // open immediately
      if (dropdownTimer.current) { window.clearTimeout(dropdownTimer.current); dropdownTimer.current = null; }
      setClosingDropdown(false);
      setShowDropdown(true);
    } else {
      // trigger exit animation then unmount
      setClosingDropdown(true);
      dropdownTimer.current = window.setTimeout(() => {
        setShowDropdown(false);
        setClosingDropdown(false);
        dropdownTimer.current = null;
      }, 260);
    }
    return () => {
      if (dropdownTimer.current) { window.clearTimeout(dropdownTimer.current); dropdownTimer.current = null; }
    };
  }, [playerShowMovieList]);

  // Wheel over the player must never scroll the page behind it. React's
  // onWheel is passive, so the video's own preventDefault() was ignored and
  // gestures leaked to .content (the player slid up/down the page). This
  // non-passive capture listener stops the leak; over the <video> it also
  // drives the wheel-to-seek gesture that the passive onWheel could not.
  // The movie dropdown and subtitle panel keep their native scrolling —
  // the guard exits early when the event target is inside a scrollable
  // player panel.
  useEffect(() => {
    const container = playerContainerRef.current;
    if (!container) return;
    const isScrollablePanel = (target: EventTarget | null): boolean =>
      target instanceof Element && Boolean(target.closest(".player-movie-dropdown, .player-sub-panel, .player-config-panel"));
    const onWheelCapture = (e: WheelEvent) => {
      if (isScrollablePanel(e.target)) return;
      e.preventDefault();
      const video = videoRef.current;
      if (!video || !playerMovieId) return;
      const seekAmount = Math.max(1, Number(playerSettings.seekDuration) || 10);
      const step = e.deltaY < 0 ? seekAmount : -seekAmount;
      video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + step));
      setPlayerCurrentTime(video.currentTime);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (isScrollablePanel(e.target)) return;
      e.preventDefault();
    };
    container.addEventListener("wheel", onWheelCapture, { passive: false, capture: true });
    container.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      container.removeEventListener("wheel", onWheelCapture, { capture: true });
      container.removeEventListener("touchmove", onTouchMove);
    };
  }, [playerContainerRef, videoRef, playerMovieId, playerSettings.seekDuration, setPlayerCurrentTime]);

  return (
    <section className={`page player-page${frameless ? " player-page-frameless" : ""}`} ref={playerContainerRef}>
      {detachedWindow && frameless && (
        <div className="player-window-bar">
          <div className="player-window-actions">
            <button aria-label={t("player.minimizeWindow", uiLanguage)} title={t("player.minimize", uiLanguage)} type="button" onClick={() => onWindowAction?.("minimize")}>−</button>
            <button aria-label={windowMaximized ? "Restore player window" : "Maximize player window"} title={windowMaximized ? "Restore" : "Maximize"} type="button" onClick={() => onWindowAction?.("maximize")}>{windowMaximized ? "❐" : "□"}</button>
            <button className="player-window-close" aria-label={t("player.closeWindow", uiLanguage)} title={t("player.close", uiLanguage)} type="button" onClick={() => onWindowAction?.("close")}>×</button>
          </div>
        </div>
      )}
      {/* Top bar: now-playing title + actions */}
      <div className="player-topbar">
        <div className="player-now-playing">
          {playerMovie?.posterUrl && (
            <img src={playerMovie.posterUrl} alt="" className="player-pick-thumb" />
          )}
          <div className="player-now-playing-copy">
            <span className="player-pick-title">
              {playerMovie ? resolveMovieTitle(playerMovie, titleLanguage) : t("player.noMovie", uiLanguage)}
              {playerMovie && getPosterSourceBadge(playerMovie.posterSource) && (
                <span
                  className="poster-source-badge inline"
                  title={`Poster: ${getPosterSourceLabel(playerMovie.posterSource)}`}
                >
                  {getPosterSourceBadge(playerMovie.posterSource)}
                </span>
              )}
            </span>
            {playerMovie ? (
              <span className="player-pick-subtitle">
                {nowPlayingDetails || playerMovie.sourcePath}
              </span>
            ) : (
              <span className="player-pick-subtitle">
                Pick a title from the movie list to start playback.
              </span>
            )}
          </div>
        </div>
        <div className="player-topbar-actions">
          <div className={styles.topbarFlex}>
            <button className="ghost-button" type="button" onClick={async () => {
              if (allPlayerMovies.length === 0) return;
              // enable autoplay next and start from first
              setPlayerSettings((s) => ({ ...s, autoPlayNext: true }));
              await loadMovieIntoPlayer(allPlayerMovies[0]);
              if (videoRef.current) { void videoRef.current.play().catch(() => {}); }
            }}>{t("player.playAll", uiLanguage)}</button>
            <button className="ghost-button" type="button" onClick={() => {
              const next = !playerMuted;
              setPlayerMuted(next);
              if (videoRef.current) videoRef.current.muted = next;
            }}>{playerMuted ? t("player.unmuteAll", uiLanguage) : t("player.muteAll", uiLanguage)}</button>
            <button className="ghost-button" type="button" onClick={() => setVideoHidden((v) => !v)}>{videoHidden ? t("player.showVideo", uiLanguage) : t("player.hideVideo", uiLanguage)}</button>
          </div>
          <button
            className={`ghost-button${playerShowSubPanel ? " active" : ""}`}
            onClick={() => setPlayerShowSubPanel((v) => !v)}
            title={t("player.subtitles", uiLanguage)}
            type="button"
          >
            {t("player.subtitles", uiLanguage)} {playerSubSearching ? "…" : playerSubtitles.length > 0 ? `(${playerSubtitles.length})` : ""}
          </button>
          {/* Compact movie picker */}
          <div className="player-movie-selector">
            <button
              className={`ghost-button${playerShowMovieList ? " active" : ""}`}
              onClick={() => setPlayerShowMovieList((v) => !v)}
              type="button"
              title={t("player.pickMovie", uiLanguage)}
            >
              ≡ {t("player.movies", uiLanguage)}
            </button>
            {showDropdown && (
              <div className={`player-movie-dropdown ${closingDropdown ? "exit" : "enter"}`}>
                {playerHoveredMovieId && (() => {
                  const hm = allPlayerMovies.find((x) => x.id === playerHoveredMovieId);
                  return hm?.posterUrl ? (
                    <div className="player-poster-preview">
                      <img src={hm.posterUrl} alt={resolveMovieTitle(hm, titleLanguage)} />
                    </div>
                  ) : null;
                })()}
                {allPlayerMovies.length === 0 ? (
                  <p className={`subtle ${styles.noMoviesSubtle}`}>{t("player.noMovies", uiLanguage)}</p>
                ) : allPlayerMovies.map((m) => (
                  <button
                    key={m.id}
                    className={`player-movie-item${m.id === playerMovieId ? " active" : ""}`}
                    onClick={() => { void loadMovieIntoPlayer(m); setPlayerShowMovieList(false); setPlayerHoveredMovieId(null); }}
                    onMouseEnter={() => setPlayerHoveredMovieId(m.id)}
                    onMouseLeave={() => setPlayerHoveredMovieId(null)}
                    type="button"
                  >
                    <div className="player-dropdown-info">
                      <strong>
                        {resolveMovieTitle(m, titleLanguage)}
                        {getPosterSourceBadge(m.posterSource) && (
                          <span className="poster-source-badge inline" title={`Poster: ${getPosterSourceLabel(m.posterSource)}`}>
                            {getPosterSourceBadge(m.posterSource)}
                          </span>
                        )}
                      </strong>
                      <small>{m.videoId ?? m.libraryMode} · {m.year ?? "?"}</small>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

        <div className="player-body">
        {/* Video */}
        <div className="player-video-wrap" onClick={() => {
          if (!videoRef.current) return;
          if (playerPlaying) { videoRef.current.pause(); setPlayerPlaying(false); }
          else { void videoRef.current.play(); setPlayerPlaying(true); }
        }}>
          {videoHidden ? (
            <div className="player-empty">
              <div className="player-empty-card">
                <p className="eyebrow">{t("player.hiddenPlayback", uiLanguage)}</p>
                <h3>{t("player.videoHidden", uiLanguage)}</h3>
                <p className="subtle">
                  {t("player.hiddenHelp", uiLanguage)}
                </p>
                <div className="player-empty-pills">
                  <span>Space</span>
                  <span>{t("player.seekWheel", uiLanguage)}</span>
                  <span>{t("nav.generation", uiLanguage)}</span>
                </div>
              </div>
            </div>
          ) : playerFileUrl ? (
          // The media comes from the custom `mla-media:` scheme, which is
          // cross-origin to the renderer. Without an explicit CORS request the
          // element stays tainted and createMediaElementSource() (used for
          // volume above 100%) outputs silence while the picture plays.
            <video
              ref={videoRef}
              className="player-video"
              src={playerFileUrl}
              crossOrigin="anonymous"
              controls={Boolean(playerPlaybackError)}
              preload="metadata"
              playsInline
              muted={playerMuted}
              onPlay={() => { setPlayerPlaying(true); setPlayerPlaybackError(null); }}
              onPause={() => setPlayerPlaying(false)}
              onTimeUpdate={() => {
                const nextTime = videoRef.current?.currentTime ?? 0;
                setPlayerCurrentTime(nextTime);
                void handlePlaybackTimeUpdate(nextTime);
              }}
              onDurationChange={() => setPlayerDuration(videoRef.current?.duration ?? 0)}
              onLoadedMetadata={() => {
                setPlayerPlaybackError(null);
                if (!videoRef.current) return;
                const restorePosition = pendingRestorePositionRef.current;
                if (typeof restorePosition === "number" && restorePosition > 0) {
                  videoRef.current.currentTime = Math.min(
                    restorePosition,
                    Math.max((videoRef.current.duration || restorePosition) - 1, 0)
                  );
                  setPlayerCurrentTime(videoRef.current.currentTime);
                  pendingRestorePositionRef.current = null;
                }
                void videoRef.current.play().catch(() => {});
              }}
              onError={() => {
                const mediaError = videoRef.current?.error;
                const message =
                  mediaError?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
                    ? t("player.unsupportedFormat", uiLanguage)
                    : mediaError?.code === MediaError.MEDIA_ERR_DECODE
                      ? t("player.decodeFailed", uiLanguage)
                      : t("player.loadFailed", uiLanguage);
                setPlayerPlaybackError(message);
                setPlayerPlaying(false);
              }}
              onEnded={() => {
                setPlayerPlaying(false);
                void handlePlaybackEnded();
                if (playerSettings.autoPlayNext) {
                  navigatePlaylist(1);
                }
              }}
              style={{
                "--sub-size": `${playerSettings.subtitleFontSize}px`,
                "--sub-color": playerSettings.subtitleColor,
                filter: videoFilter,
              } as React.CSSProperties}
            >
              {playerSubTrackUrl && (
                <track
                  key={playerSubTrackUrl}
                  kind="subtitles"
                  src={playerSubTrackUrl}
                  srcLang={playerSubTrackLang}
                  label={t("player.trackLabel", uiLanguage)}
                  default
                />
              )}
            </video>
          ) : (
            <div className="player-empty">
              <div className="player-empty-card">
                <p className="eyebrow">{t("player.ready", uiLanguage)}</p>
                <h3>{t("player.selectMovie", uiLanguage)}</h3>
                <p className="subtle">
                  {t("player.selectMovieHelp", uiLanguage)}
                </p>
                <div className="player-empty-pills">
                  <span>{t("player.previousNext", uiLanguage)}</span>
                  <span>{t("player.speed", uiLanguage)}</span>
                  <span>{t("nav.generation", uiLanguage)}</span>
                </div>
              </div>
            </div>
          )}
          {playerPlaybackError && (
            <div className="player-error">
              <strong>{t("player.playbackError", uiLanguage)}</strong>
              <p>{playerPlaybackError}</p>
              <div className="player-error-actions">
                <button className="player-btn" type="button" onClick={() => { if (playerMovie) void loadMovieIntoPlayer(playerMovie); }}>
                  Retry
                </button>
                {playerMovie && (
                  <button
                    className="player-btn"
                    type="button"
                    disabled={isConverting}
                    onClick={async () => {
                      setIsConverting(true);
                      await convertMovieToMp4(playerMovie);
                      setIsConverting(false);
                    }}
                  >
                    {isConverting ? t("player.converting", uiLanguage) : t("player.convertPlay", uiLanguage)}
                  </button>
                )}
                {playerMovie && (
                  <button className="player-btn" type="button" onClick={() => void playerOpenFile(playerMovie.sourcePath)}>
                    {t("player.openSystemPlayer", uiLanguage)}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="player-controls" onClick={(e) => e.stopPropagation()}>
          {/* Config popover */}
          {playerShowConfig && (
            <div className="player-config-panel">
              <div className="player-config-section">
                <label>{t("player.speed", uiLanguage)}</label>
                <div className="player-speed-grid">
                  {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((s) => (
                    <button
                      key={s}
                      className={`player-speed-item${playerRate === s ? " active" : ""}`}
                      onClick={() => { setPlayerRate(s); if (videoRef.current) videoRef.current.playbackRate = s; }}
                      type="button"
                    >{s}×</button>
                  ))}
                </div>
              </div>
              <div className="player-config-section">
                <label>
                  {t("player.wheelSeek", uiLanguage).replace("{seconds}", String(playerSettings.seekDuration))}
                  <input
                    type="range"
                    min={1}
                    max={60}
                    step={1}
                    value={playerSettings.seekDuration}
                    aria-label={t("player.seekSeconds", uiLanguage)}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, seekDuration: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {t("player.subtitleSize", uiLanguage).replace("{size}", String(playerSettings.subtitleFontSize))}
                  <input id="subtitle-size" type="range" min={12} max={48}
                    value={playerSettings.subtitleFontSize}
                    aria-label={t("player.fontSize", uiLanguage)}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, subtitleFontSize: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {t("player.subtitleColor", uiLanguage)}
                  <input id="subtitle-color" type="color" value={playerSettings.subtitleColor}
                    aria-label={t("player.subColor", uiLanguage)}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, subtitleColor: e.target.value }))}
                  />
                </label>
              </div>
              <div className="player-config-section player-config-row">
                <label className="player-config-row-label">
                  <input id="player-autoplay-next" type="checkbox" checked={playerSettings.autoPlayNext}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, autoPlayNext: e.target.checked }))}
                  />
                  {t("player.autoplayNext", uiLanguage)}
                </label>
              </div>
              <div className="player-config-section player-config-row">
                <label className="player-config-row-label">
                  <input id="player-remember-position" type="checkbox" checked={playerSettings.rememberPosition}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, rememberPosition: e.target.checked }))}
                  />
                  {t("player.rememberPosition", uiLanguage)}
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {t("player.videoFilter", uiLanguage)}
                  <select
                    className="filter-select"
                    value={playerSettings.videoFilterPreset}
                    onChange={(e) =>
                      setPlayerSettings((s) => ({
                        ...s,
                        videoFilterPreset: e.target.value as PlayerSettings["videoFilterPreset"],
                      }))
                    }
                  >
                    <option value="none">{t("player.filterNone", uiLanguage)}</option>
                    <option value="vivid">{t("player.filterVivid", uiLanguage)}</option>
                    <option value="warm">{t("player.filterWarm", uiLanguage)}</option>
                    <option value="cool">{t("player.filterCool", uiLanguage)}</option>
                    <option value="mono">{t("player.filterMono", uiLanguage)}</option>
                    <option value="sepia">{t("player.filterSepia", uiLanguage)}</option>
                  </select>
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {t("player.filterStrength", uiLanguage).replace("{percent}", String(playerSettings.videoFilterStrength))}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={playerSettings.videoFilterStrength}
                    onChange={(e) =>
                      setPlayerSettings((s) => ({
                        ...s,
                        videoFilterStrength: Number(e.target.value),
                      }))
                    }
                  />
                </label>
              </div>
              <div className="player-config-section">
                <button className={`player-btn ${styles.saveBtnFull}`} type="button" 
                  onClick={async () => {
                    await playerSaveSettings(playerSettings);
                    setPlayerVolume(playerSettings.defaultVolume);
                    setPlayerShowConfig(false);
                  }}>
                  {t("player.saveSettings", uiLanguage)}
                </button>
              </div>
            </div>
          )}

          {/* Seek bar */}
          <input
            className="player-seek"
            type="range"
            min={0}
            max={playerDuration || 100}
            value={playerCurrentTime}
            aria-label={t("player.seekAria", uiLanguage)}
            title={t("player.dragSeek", uiLanguage)}
            onChange={(e) => {
              const t = Number(e.target.value);
              if (videoRef.current) videoRef.current.currentTime = t;
              setPlayerCurrentTime(t);
              void handlePlaybackTimeUpdate(t);
            }}
            style={{ "--pct": `${(playerCurrentTime / (playerDuration || 1)) * 100}%` } as React.CSSProperties}
          />
          <div className="player-controls-row">
            <div className="player-controls-left">
              <button className="player-btn" title={t("player.previous", uiLanguage)} type="button" onClick={() => {
                const idx = allPlayerMovies.findIndex((m) => m.id === playerMovieId);
                if (idx > 0) void loadMovieIntoPlayer(allPlayerMovies[idx - 1]);
              }}>⏮</button>
              <button className="player-btn" title={t("player.seekBack", uiLanguage)} type="button" onClick={() => {
                if (!videoRef.current) return;
                videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
                setPlayerCurrentTime(videoRef.current.currentTime);
                void handlePlaybackTimeUpdate(videoRef.current.currentTime);
              }}>⏪</button>
              <button className="player-btn player-btn-main" type="button" title={t("player.playPause", uiLanguage)} onClick={() => {
                if (!videoRef.current) return;
                if (playerPlaying) { videoRef.current.pause(); }
                else { void videoRef.current.play(); }
              }}>
                {playerPlaying ? "⏸" : "▶"}
              </button>
              <button className="player-btn" title={t("player.seekForward", uiLanguage)} type="button" onClick={() => {
                if (!videoRef.current) return;
                videoRef.current.currentTime = Math.min(videoRef.current.duration || 0, videoRef.current.currentTime + 10);
                setPlayerCurrentTime(videoRef.current.currentTime);
                void handlePlaybackTimeUpdate(videoRef.current.currentTime);
              }}>⏩</button>
              <button className="player-btn" title={t("player.next", uiLanguage)} type="button" onClick={() => {
                const idx = allPlayerMovies.findIndex((m) => m.id === playerMovieId);
                if (idx < allPlayerMovies.length - 1) void loadMovieIntoPlayer(allPlayerMovies[idx + 1]);
              }}>⏭</button>
              <span className="player-time">{formatTime(playerCurrentTime)} / {formatTime(playerDuration)}</span>
            </div>
            <div className="player-controls-right">
              <button className="player-btn" title={t("player.mute", uiLanguage)} onClick={() => {
                const next = !playerMuted;
                setPlayerMuted(next);
                if (videoRef.current) videoRef.current.muted = next;
              }} type="button">
                {playerMuted || playerVolume === 0 ? "🔇" : playerVolume > 0.5 ? "🔊" : "🔉"}
              </button>
              <input
                className="player-volume"
                type="range" min={0} max={3} step={0.05}
                value={playerMuted ? 0 : playerVolume}
                aria-label={`Volume level ${Math.round(playerVolume * 100)}%`}
                title={`Volume ${Math.round(playerVolume * 100)}%`}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPlayerVolume(v);
                  setPlayerMuted(v === 0);
                }}
              />
              <span className="player-volume-value">{Math.round((playerMuted ? 0 : playerVolume) * 100)}%</span>
              <button
                className="player-btn"
                title={t("player.speedTitle", uiLanguage)}
                type="button"
                onClick={() => {
                  const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];
                  const next = speeds[(speeds.indexOf(playerRate) + 1) % speeds.length];
                  setPlayerRate(next);
                }}
              >
                {playerRate}×
              </button>
              <button
                className={`player-btn${playerSubTrackUrl ? " active" : ""}`}
                onClick={() => { if (playerSubTrackUrl) setPlayerSubTrackUrl(null); else setPlayerShowSubPanel(true); }}
                title={t("player.subtitlesTitle", uiLanguage)}
                type="button"
              >CC</button>
              <button className="player-btn" title={t("player.fullscreen", uiLanguage)} type="button"
                onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void (playerContainerRef.current ?? videoRef.current)?.requestFullscreen?.();
                }}>
                {playerIsFullscreen ? "⊡" : "⛶"}
              </button>
              {detachedWindow && onToggleFrameless && (
                <button className={`player-btn${frameless ? " active" : ""}`} title={t(frameless ? "player.standardFrame" : "player.framelessWindow", uiLanguage)} aria-label={t(frameless ? "player.standardFrame" : "player.framelessWindow", uiLanguage)} type="button" onClick={onToggleFrameless}>
                  {frameless ? "▣" : "□"}
                </button>
              )}
              <div ref={playerConfigRef as React.RefObject<HTMLDivElement>} className={styles.configRelative}>                <button
                  className={`player-btn${playerShowConfig ? " active" : ""}`}
                  title={t("player.playerSettings", uiLanguage)}
                  type="button"
                  onClick={() => setPlayerShowConfig((v) => !v)}
                >⚙</button>
              </div>
            </div>
          </div>
        </div>

        {/* Subtitle panel */}
        {playerShowSubPanel && (
          <div className="player-sub-panel">
            <div className="player-sub-header">
              <strong>{t("player.subtitlesTitle", uiLanguage)}</strong>
              <button className="ghost-button" onClick={() => setPlayerShowSubPanel(false)} type="button">✕</button>
            </div>

            {playerSubTrackUrl && (
              <button className="player-sub-item active" onClick={() => { setPlayerSubTrackUrl(null); }} type="button">
                {t("player.subtitleActive", uiLanguage)}
              </button>
            )}

            {playerMovie?.subtitles.map((sub) => (
              <button key={sub.id} className="player-sub-item" type="button"
                onClick={async () => {
                  const content = await playerDownloadSubtitleFile(`file:///${sub.path.replace(/\\/g, "/")}`);
                  if (content) { applySubtitle(content, sub.language || "und"); setPlayerShowSubPanel(false); }
                }}>
                📄 {sub.language || sub.path.split(/[\\/]/).pop()}
              </button>
            ))}

            <div className="player-sub-divider">{t("player.onlineSubtitle", uiLanguage)}</div>


            <div className="player-sub-search-area">
              <div className="player-sub-field">
                <label className="player-sub-id-label" htmlFor="player-sub-lang-select">
                  {t("player.subtitleLanguage", uiLanguage)}
                </label>
                <select
                  id="player-sub-lang-select"
                  className="player-sub-lang-select"
                  aria-label={t("player.targetLanguage", uiLanguage)}
                  value={playerSubTargetLang}
                  onChange={(e) => { setPlayerSubTargetLang(e.target.value); setPlayerSubtitles([]); setPlayerSubHasSearched(false); }}
                >
                  <option value="en">{t("lang.en", uiLanguage)}</option>
                  <option value="ja">{t("lang.ja", uiLanguage)}</option>
                  <option value="zh-hans">{t("lang.zhHans", uiLanguage)}</option>
                  <option value="zh-hant">{t("lang.zhHant", uiLanguage)}</option>
                  <option value="zh">{t("lang.zh", uiLanguage)}</option>
                  <option value="ko">{t("lang.ko", uiLanguage)}</option>
                  <option value="fr">{t("lang.fr", uiLanguage)}</option>
                  <option value="es">{t("lang.es", uiLanguage)}</option>
                  <option value="de">{t("lang.de", uiLanguage)}</option>
                  <option value="pt">{t("lang.pt", uiLanguage)}</option>
                  <option value="th">{t("lang.th", uiLanguage)}</option>
                  <option value="vi">{t("lang.vi", uiLanguage)}</option>
                  <option value="id">{t("lang.id", uiLanguage)}</option>
                  <option value="ar">{t("lang.ar", uiLanguage)}</option>
                  <option value="ru">{t("lang.ru", uiLanguage)}</option>
                  <option value="it">{t("lang.it", uiLanguage)}</option>
                  <option value="all">{t("lang.all", uiLanguage)}</option>
                </select>
              </div>
              <div className="player-sub-field">
                <label className="player-sub-id-label" htmlFor="player-sub-search-query">
                  {t("player.searchId", uiLanguage)}
                </label>
                <input
                  id="player-sub-search-query"
                  className="player-sub-search-input"
                  type="text"
                  value={playerSubSearchQuery}
                  onChange={e => setPlayerSubSearchQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && playerSubSearchQuery.trim() && !playerSubSearching) void handleSearchSubtitles(playerSubSearchQuery.trim()); }}
                  placeholder={t("player.detectedIdPlaceholder", uiLanguage)}
                />
              </div>
              <div className="player-sub-actions">
                <button
                  className="player-sub-search-btn"
                  type="button"
                  disabled={playerSubSearching || !playerSubSearchQuery.trim()}
                  onClick={() => {
                    if (playerSubSearchQuery.trim()) {
                      void handleSearchSubtitles(playerSubSearchQuery.trim());
                    }
                  }}
                >
                  {t("player.searchTypedId", uiLanguage)}
                </button>
                <button
                  className="player-sub-search-btn player-sub-btn-secondary"
                  type="button"
                  title={t("player.autoIdTitle", uiLanguage)}
                  disabled={playerSubSearching || !detectedSubtitleId}
                  onClick={() => {
                    if (detectedSubtitleId) {
                      setPlayerSubSearchQuery(detectedSubtitleId);
                      setPlayerSubHasSearched(false);
                      void handleSearchSubtitles(detectedSubtitleId);
                    }
                  }}
                >
                  {t("player.searchAutoId", uiLanguage)}
                </button>
              </div>
            </div>

            {!currentVideoSearchId && (
              <p className="player-sub-hint">{t("player.noDvdId", uiLanguage)}</p>
            )}
            {playerSubSearching && (
              <p className="player-sub-hint">{t("player.searching", uiLanguage)}</p>
            )}
            {!playerSubSearching && playerSubtitles.length === 0 && playerSubSearchQuery && (
              <p className="player-sub-hint">
                {playerSubHasSearched
                  ? `No results for "${playerSubSearchQuery}".`
                  : t("player.searchPrompt", uiLanguage)}
              </p>
            )}

            {playerSubtitles.map((sub) => (
              <div key={sub.id} className="player-sub-result">
                <div className="player-sub-result-info">
                  <span className="player-sub-result-title">{sub.title}</span>
                  <span className="player-sub-result-lang">{sub.language}</span>
                  {sub.downloads > 0 && (
                    <span className="player-sub-result-downloads">⬇ {sub.downloads}</span>
                  )}
                </div>
                <button
                  className="player-sub-download-btn"
                  type="button"
                  disabled={playerSubDownloadingId === sub.id}
                  onClick={() => void handleDownloadSubtitle(sub)}
                >
                  {playerSubDownloadingId === sub.id ? "…" : t("player.download", uiLanguage)}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
// --- Add state for subtitle search query and initialize with videoId + title ---
// (Insert this at the top of the component, after other useState declarations)
//
// const [playerSubSearchQuery, setPlayerSubSearchQuery] = React.useState("");
// React.useEffect(() => {
//   if (playerMovie) {
//     setPlayerSubSearchQuery(
//       [playerMovie.videoId, playerMovie.title].filter(Boolean).join(" ")
//     );
//   }
// }, [playerMovie]);
}
