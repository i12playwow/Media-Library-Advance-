import React, { useState, useEffect, useRef } from "react";
import type { MovieRecord, OnlineSubtitleResult, PlayerSettings } from "../../../shared/contracts";
import type { } from "react";
import { formatTime, getPosterSourceBadge, getPosterSourceLabel } from "../utils";
import { extractStrictJavVideoIdCandidates, extractVideoIdCandidates } from "../../../shared/videoId";
import styles from './PlayerPage.module.css';
import { resolveMovieTitle } from "../../../shared/titleLanguage";
import { useUiPreferences } from "../hooks/useUiPreferences";
import { useT } from "../hooks/useT";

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
  const tr = useT();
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
            <button aria-label={tr("player.minimizeWindow")} title={tr("player.minimize")} type="button" onClick={() => onWindowAction?.("minimize")}>−</button>
            <button aria-label={windowMaximized ? "Restore player window" : "Maximize player window"} title={windowMaximized ? "Restore" : "Maximize"} type="button" onClick={() => onWindowAction?.("maximize")}>{windowMaximized ? "❐" : "□"}</button>
            <button className="player-window-close" aria-label={tr("player.closeWindow")} title={tr("player.close")} type="button" onClick={() => onWindowAction?.("close")}>×</button>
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
              {playerMovie ? resolveMovieTitle(playerMovie, titleLanguage) : tr("player.noMovie")}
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
            }}>{tr("player.playAll")}</button>
            <button className="ghost-button" type="button" onClick={() => {
              const next = !playerMuted;
              setPlayerMuted(next);
              if (videoRef.current) videoRef.current.muted = next;
            }}>{playerMuted ? tr("player.unmuteAll") : tr("player.muteAll")}</button>
            <button className="ghost-button" type="button" onClick={() => setVideoHidden((v) => !v)}>{videoHidden ? tr("player.showVideo") : tr("player.hideVideo")}</button>
          </div>
          <button
            className={`ghost-button${playerShowSubPanel ? " active" : ""}`}
            onClick={() => setPlayerShowSubPanel((v) => !v)}
            title={tr("player.subtitles")}
            type="button"
          >
            {tr("player.subtitles")} {playerSubSearching ? "…" : playerSubtitles.length > 0 ? `(${playerSubtitles.length})` : ""}
          </button>
          {/* Compact movie picker */}
          <div className="player-movie-selector">
            <button
              className={`ghost-button${playerShowMovieList ? " active" : ""}`}
              onClick={() => setPlayerShowMovieList((v) => !v)}
              type="button"
              title={tr("player.pickMovie")}
            >
              ≡ {tr("player.movies")}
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
                  <p className={`subtle ${styles.noMoviesSubtle}`}>{tr("player.noMovies")}</p>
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
                <p className="eyebrow">{tr("player.hiddenPlayback")}</p>
                <h3>{tr("player.videoHidden")}</h3>
                <p className="subtle">
                  {tr("player.hiddenHelp")}
                </p>
                <div className="player-empty-pills">
                  <span>Space</span>
                  <span>{tr("player.seekWheel")}</span>
                  <span>{tr("nav.generation")}</span>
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
                    ? tr("player.unsupportedFormat")
                    : mediaError?.code === MediaError.MEDIA_ERR_DECODE
                      ? tr("player.decodeFailed")
                      : tr("player.loadFailed");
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
                  label={tr("player.trackLabel")}
                  default
                />
              )}
            </video>
          ) : (
            <div className="player-empty">
              <div className="player-empty-card">
                <p className="eyebrow">{tr("player.ready")}</p>
                <h3>{tr("player.selectMovie")}</h3>
                <p className="subtle">
                  {tr("player.selectMovieHelp")}
                </p>
                <div className="player-empty-pills">
                  <span>{tr("player.previousNext")}</span>
                  <span>{tr("player.speed")}</span>
                  <span>{tr("nav.generation")}</span>
                </div>
              </div>
            </div>
          )}
          {playerPlaybackError && (
            <div className="player-error">
              <strong>{tr("player.playbackError")}</strong>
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
                    {isConverting ? tr("player.converting") : tr("player.convertPlay")}
                  </button>
                )}
                {playerMovie && (
                  <button className="player-btn" type="button" onClick={() => void playerOpenFile(playerMovie.sourcePath)}>
                    {tr("player.openSystemPlayer")}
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
                <label>{tr("player.speed")}</label>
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
                  {tr("player.wheelSeek", { seconds: String(playerSettings.seekDuration) })}
                  <input
                    type="range"
                    min={1}
                    max={60}
                    step={1}
                    value={playerSettings.seekDuration}
                    aria-label={tr("player.seekSeconds")}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, seekDuration: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {tr("player.subtitleSize", { size: String(playerSettings.subtitleFontSize) })}
                  <input id="subtitle-size" type="range" min={12} max={48}
                    value={playerSettings.subtitleFontSize}
                    aria-label={tr("player.fontSize")}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, subtitleFontSize: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {tr("player.subtitleColor")}
                  <input id="subtitle-color" type="color" value={playerSettings.subtitleColor}
                    aria-label={tr("player.subColor")}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, subtitleColor: e.target.value }))}
                  />
                </label>
              </div>
              <div className="player-config-section player-config-row">
                <label className="player-config-row-label">
                  <input id="player-autoplay-next" type="checkbox" checked={playerSettings.autoPlayNext}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, autoPlayNext: e.target.checked }))}
                  />
                  {tr("player.autoplayNext")}
                </label>
              </div>
              <div className="player-config-section player-config-row">
                <label className="player-config-row-label">
                  <input id="player-remember-position" type="checkbox" checked={playerSettings.rememberPosition}
                    onChange={(e) => setPlayerSettings((s) => ({ ...s, rememberPosition: e.target.checked }))}
                  />
                  {tr("player.rememberPosition")}
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {tr("player.videoFilter")}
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
                    <option value="none">{tr("player.filterNone")}</option>
                    <option value="vivid">{tr("player.filterVivid")}</option>
                    <option value="warm">{tr("player.filterWarm")}</option>
                    <option value="cool">{tr("player.filterCool")}</option>
                    <option value="mono">{tr("player.filterMono")}</option>
                    <option value="sepia">{tr("player.filterSepia")}</option>
                  </select>
                </label>
              </div>
              <div className="player-config-section">
                <label>
                  {tr("player.filterStrength", { percent: String(playerSettings.videoFilterStrength) })}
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
                  {tr("player.saveSettings")}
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
            aria-label={tr("player.seekAria")}
            title={tr("player.dragSeek")}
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
              <button className="player-btn" title={tr("player.previous")} type="button" onClick={() => {
                const idx = allPlayerMovies.findIndex((m) => m.id === playerMovieId);
                if (idx > 0) void loadMovieIntoPlayer(allPlayerMovies[idx - 1]);
              }}>⏮</button>
              <button className="player-btn" title={tr("player.seekBack")} type="button" onClick={() => {
                if (!videoRef.current) return;
                videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
                setPlayerCurrentTime(videoRef.current.currentTime);
                void handlePlaybackTimeUpdate(videoRef.current.currentTime);
              }}>⏪</button>
              <button className="player-btn player-btn-main" type="button" title={tr("player.playPause")} onClick={() => {
                if (!videoRef.current) return;
                if (playerPlaying) { videoRef.current.pause(); }
                else { void videoRef.current.play(); }
              }}>
                {playerPlaying ? "⏸" : "▶"}
              </button>
              <button className="player-btn" title={tr("player.seekForward")} type="button" onClick={() => {
                if (!videoRef.current) return;
                videoRef.current.currentTime = Math.min(videoRef.current.duration || 0, videoRef.current.currentTime + 10);
                setPlayerCurrentTime(videoRef.current.currentTime);
                void handlePlaybackTimeUpdate(videoRef.current.currentTime);
              }}>⏩</button>
              <button className="player-btn" title={tr("player.next")} type="button" onClick={() => {
                const idx = allPlayerMovies.findIndex((m) => m.id === playerMovieId);
                if (idx < allPlayerMovies.length - 1) void loadMovieIntoPlayer(allPlayerMovies[idx + 1]);
              }}>⏭</button>
              <span className="player-time">{formatTime(playerCurrentTime)} / {formatTime(playerDuration)}</span>
            </div>
            <div className="player-controls-right">
              <button className="player-btn" title={tr("player.mute")} onClick={() => {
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
                title={tr("player.speedTitle")}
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
                title={tr("player.subtitlesTitle")}
                type="button"
              >CC</button>
              <button className="player-btn" title={tr("player.fullscreen")} type="button"
                onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void (playerContainerRef.current ?? videoRef.current)?.requestFullscreen?.();
                }}>
                {playerIsFullscreen ? "⊡" : "⛶"}
              </button>
              {detachedWindow && onToggleFrameless && (
                <button className={`player-btn${frameless ? " active" : ""}`} title={tr(frameless ? "player.standardFrame" : "player.framelessWindow")} aria-label={tr(frameless ? "player.standardFrame" : "player.framelessWindow")} type="button" onClick={onToggleFrameless}>
                  {frameless ? "▣" : "□"}
                </button>
              )}
              <div ref={playerConfigRef as React.RefObject<HTMLDivElement>} className={styles.configRelative}>                <button
                  className={`player-btn${playerShowConfig ? " active" : ""}`}
                  title={tr("player.playerSettings")}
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
              <strong>{tr("player.subtitlesTitle")}</strong>
              <button className="ghost-button" onClick={() => setPlayerShowSubPanel(false)} type="button">✕</button>
            </div>

            {playerSubTrackUrl && (
              <button className="player-sub-item active" onClick={() => { setPlayerSubTrackUrl(null); }} type="button">
                {tr("player.subtitleActive")}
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

            <div className="player-sub-divider">{tr("player.onlineSubtitle")}</div>


            <div className="player-sub-search-area">
              <div className="player-sub-field">
                <label className="player-sub-id-label" htmlFor="player-sub-lang-select">
                  {tr("player.subtitleLanguage")}
                </label>
                <select
                  id="player-sub-lang-select"
                  className="player-sub-lang-select"
                  aria-label={tr("player.targetLanguage")}
                  value={playerSubTargetLang}
                  onChange={(e) => { setPlayerSubTargetLang(e.target.value); setPlayerSubtitles([]); setPlayerSubHasSearched(false); }}
                >
                  <option value="en">{tr("lang.en")}</option>
                  <option value="ja">{tr("lang.ja")}</option>
                  <option value="zh-hans">{tr("lang.zhHans")}</option>
                  <option value="zh-hant">{tr("lang.zhHant")}</option>
                  <option value="zh">{tr("lang.zh")}</option>
                  <option value="ko">{tr("lang.ko")}</option>
                  <option value="fr">{tr("lang.fr")}</option>
                  <option value="es">{tr("lang.es")}</option>
                  <option value="de">{tr("lang.de")}</option>
                  <option value="pt">{tr("lang.pt")}</option>
                  <option value="th">{tr("lang.th")}</option>
                  <option value="vi">{tr("lang.vi")}</option>
                  <option value="id">{tr("lang.id")}</option>
                  <option value="ar">{tr("lang.ar")}</option>
                  <option value="ru">{tr("lang.ru")}</option>
                  <option value="it">{tr("lang.it")}</option>
                  <option value="all">{tr("lang.all")}</option>
                </select>
              </div>
              <div className="player-sub-field">
                <label className="player-sub-id-label" htmlFor="player-sub-search-query">
                  {tr("player.searchId")}
                </label>
                <input
                  id="player-sub-search-query"
                  className="player-sub-search-input"
                  type="text"
                  value={playerSubSearchQuery}
                  onChange={e => setPlayerSubSearchQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && playerSubSearchQuery.trim() && !playerSubSearching) void handleSearchSubtitles(playerSubSearchQuery.trim()); }}
                  placeholder={tr("player.detectedIdPlaceholder")}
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
                  {tr("player.searchTypedId")}
                </button>
                <button
                  className="player-sub-search-btn player-sub-btn-secondary"
                  type="button"
                  title={tr("player.autoIdTitle")}
                  disabled={playerSubSearching || !detectedSubtitleId}
                  onClick={() => {
                    if (detectedSubtitleId) {
                      setPlayerSubSearchQuery(detectedSubtitleId);
                      setPlayerSubHasSearched(false);
                      void handleSearchSubtitles(detectedSubtitleId);
                    }
                  }}
                >
                  {tr("player.searchAutoId")}
                </button>
              </div>
            </div>

            {!currentVideoSearchId && (
              <p className="player-sub-hint">{tr("player.noDvdId")}</p>
            )}
            {playerSubSearching && (
              <p className="player-sub-hint">{tr("player.searching")}</p>
            )}
            {!playerSubSearching && playerSubtitles.length === 0 && playerSubSearchQuery && (
              <p className="player-sub-hint">
                {playerSubHasSearched
                  ? `No results for "${playerSubSearchQuery}".`
                  : tr("player.searchPrompt")}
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
                  {playerSubDownloadingId === sub.id ? "…" : tr("player.download")}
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
