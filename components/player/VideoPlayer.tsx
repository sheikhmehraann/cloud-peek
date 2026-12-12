"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import type HlsType from "hls.js";
import {
  Check,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Settings,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { PlaybackData } from "@/lib/client/types";
import { formatTime, languageLabel } from "@/lib/format";
import { cn } from "@/lib/cn";

type Menu = "none" | "subtitles" | "settings";

export interface VideoPlayerProps {
  sources: PlaybackData["sources"];
  subtitles: PlaybackData["subtitles"];
  poster?: string | null;
  title: string;
  startPosition?: number;
  nextLabel?: string | null;
  onProgress: (position: number, duration: number) => void;
  onPause?: (position: number, duration: number) => void;
  onEnded?: (position: number, duration: number) => void;
  onNext?: () => void;
}

export function VideoPlayer({
  sources,
  subtitles,
  poster,
  title,
  startPosition = 0,
  nextLabel,
  onProgress,
  onPause,
  onEnded,
  onNext,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimer = useRef<number | null>(null);
  const lastSave = useRef(0);
  const resumeTime = useRef(startPosition);

  const [sourceIndex, setSourceIndex] = useState(0);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [menu, setMenu] = useState<Menu>("none");
  const [subtitleId, setSubtitleId] = useState<string | "off">(
    subtitles.find((subtitle) => subtitle.default)?.id ?? "off",
  );
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const activeSource = sources[sourceIndex];
  const sourceIndexRef = useRef(sourceIndex);
  sourceIndexRef.current = sourceIndex;
  const autoSwitches = useRef(0);
  const autoplayNext = useRef(false);
  const stallTimer = useRef<number | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const flashNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 7000);
  }, []);

  const switchSource = useCallback(
    (reason: "stall" | "error"): boolean => {
      // Skip swarms the server measured as dead: retrying them costs another
      // ten seconds of black frame per release and never produces a picture.
      let next = -1;
      for (let index = sourceIndexRef.current + 1; index < sources.length; index++) {
        if (sources[index].availability !== "dead") {
          next = index;
          break;
        }
      }
      if (next === -1 || autoSwitches.current >= 8) return false;
      autoSwitches.current += 1;
      const video = videoRef.current;
      resumeTime.current = video?.currentTime ?? resumeTime.current;
      flashNotice(
        reason === "stall"
          ? "This release is buffering slowly — switching to the next best source…"
          : "This source failed — trying another release…",
      );
      setError(null);
      setWaiting(true);
      setStarted(true);
      autoplayNext.current = true;
      setSourceIndex(next);
      return true;
    },
    [flashNotice, sources],
  );

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    if (playing) {
      hideTimer.current = window.setTimeout(() => {
        setControlsVisible(false);
        setMenu("none");
      }, 2800);
    }
  }, [playing]);

  useEffect(() => {
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, []);

  useEffect(() => {
    showControls();
  }, [showControls]);

  // Attach the selected source through HLS.js or the native media pipeline.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeSource) return;

    let disposed = false;
    let hls: HlsType | null = null;
    let dash: { destroy: () => void } | null = null;
    let networkRetries = 0;
    setError(null);
    setWaiting(true);
    setEnded(false);

    const attach = async () => {
      if (activeSource.type === "dash") {
        // MPEG-DASH has no native media-element support in Chromium; dash.js
        // drives MSE and requests every segment through the signed proxy.
        const { MediaPlayer } = await import("dashjs");
        if (disposed) return;
        const player = MediaPlayer().create();
        dash = player;
        // The proxy prefetches ahead of the playhead, so asking dash.js to keep
        // a deep buffer lets those requests land before the viewer needs them.
        player.updateSettings({
          streaming: {
            buffer: {
              bufferTimeDefault: 30,
              bufferTimeAtTopQuality: 45,
              bufferTimeAtTopQualityLongForm: 60,
            },
          },
        });
        player.on(MediaPlayer.events.ERROR, () => {
          if (disposed) return;
          setWaiting(false);
          if (!switchSource("error")) {
            setError(
              "This DASH source failed. HEVC playback depends on the browser and OS codecs — try another release.",
            );
          }
        });
        player.initialize(video, activeSource.url, false);
      } else if (activeSource.type === "hls") {
        const nativeHls = video.canPlayType("application/vnd.apple.mpegurl");
        if (nativeHls) {
          video.src = activeSource.url;
        } else {
          const { default: Hls } = await import("hls.js");
          if (disposed) return;
          if (!Hls.isSupported()) {
            setError("This browser cannot play HLS streams.");
            setWaiting(false);
            return;
          }
          hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 90,
          });
          hls.loadSource(activeSource.url);
          hls.attachMedia(video);
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 1) {
              networkRetries += 1;
              hls?.startLoad();
              return;
            }
            setError("The stream could not be loaded. It may be offline or blocked upstream.");
            setWaiting(false);
          });
        }
      } else {
        video.src = activeSource.url;
      }

      const restore = resumeTime.current;
      if (restore > 0) {
        const apply = () => {
          if (!disposed && Number.isFinite(video.duration) && restore < video.duration - 5) {
            video.currentTime = restore;
          }
          video.removeEventListener("loadedmetadata", apply);
        };
        video.addEventListener("loadedmetadata", apply);
      }
    };

    void attach();

    // After an automatic source switch, resume playback as soon as the new
    // release has data. The original click gesture no longer applies, so a
    // blocked autoplay falls back to the large Play overlay instead of an
    // error screen.
    const maybeAutoplay = () => {
      video.removeEventListener("canplay", maybeAutoplay);
      if (disposed || !autoplayNext.current || !video.paused) return;
      autoplayNext.current = false;
      void video.play().catch((playError: unknown) => {
        if (disposed) return;
        if ((playError as DOMException)?.name === "NotAllowedError") {
          setStarted(false);
          setWaiting(false);
        }
      });
    };
    video.addEventListener("canplay", maybeAutoplay);

    const videoElement = video;
    return () => {
      disposed = true;
      video.removeEventListener("canplay", maybeAutoplay);
      if (hls) hls.destroy();
      if (dash) dash.destroy();
      videoElement.pause();
      videoElement.removeAttribute("src");
      videoElement.load();
    };
  }, [activeSource, switchSource]);

  // A source can fail before it ever fires `waiting` (and the next source may
  // never autoplay because playback was paused by the previous failure). Give
  // every source an explicit load deadline once the viewer has pressed play:
  // if no media data arrives in time, move on instead of leaving a frozen
  // "Connecting" screen forever.
  useEffect(() => {
    if (!started || !activeSource) return;
    const video = videoRef.current;
    if (!video) return;

    const predicted = activeSource.startupSeconds;
    // DASH starts through MSE: manifest, init segment and the first media
    // fragment. On a cold edge that is slower than a torrent handshake, and
    // abandoning it early is how a working 480p stream used to get replaced by
    // a dead swarm.
    const deadline =
      activeSource.type === "dash"
        ? 20_000
        : predicted === undefined
          ? 7_000
          : predicted > 100
            ? 4_000
            : Math.min(20_000, Math.max(6_000, predicted * 1000 + 4_000));

    let cleared = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("loadeddata", clear);
      video.removeEventListener("canplay", clear);
      video.removeEventListener("playing", clear);
    };
    const clear = () => {
      if (cleared) return;
      cleared = true;
      cleanup();
    };
    const timer = window.setTimeout(() => {
      if (cleared) return;
      cleared = true;
      cleanup();
      if (video.readyState >= 2) return;
      if (!switchSource("stall")) {
        setWaiting(false);
        setError(
          "No ranked release started. Other sources stay available — pick one from Playback settings.",
        );
      }
    }, deadline);

    video.addEventListener("loadeddata", clear);
    video.addEventListener("canplay", clear);
    video.addEventListener("playing", clear);
    return clear;
  }, [activeSource, sourceIndex, started, switchSource]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let index = 0; index < tracks.length; index++) {
      const id = subtitles[index]?.id;
      tracks[index].mode = subtitleId !== "off" && id === subtitleId ? "showing" : "disabled";
    }
  }, [subtitleId, subtitles]);

  const persistProgress = useCallback(
    (force = false) => {
      const video = videoRef.current;
      if (!video) return;
      const position = video.currentTime;
      const total = video.duration;
      if (!Number.isFinite(position) || position < 1) return;
      if (!force && Date.now() - lastSave.current < 8000) return;
      lastSave.current = Date.now();
      onProgress(position, Number.isFinite(total) ? total : 0);
    },
    [onProgress],
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let disposed = false;

    const onLoadedMetadata = () => {
      setDuration(video.duration || 0);
      setWaiting(false);
    };
    const onTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      if (video.buffered.length > 0) {
        setBuffered(video.buffered.end(video.buffered.length - 1));
      }
      persistProgress();
    };
    const onPlay = () => {
      setPlaying(true);
      setStarted(true);
      setEnded(false);
      showControls();
    };
    const handlePause = () => {
      setPlaying(false);
      setControlsVisible(true);
      onPause?.(video.currentTime, Number.isFinite(video.duration) ? video.duration : 0);
      persistProgress(true);
    };
    const clearStallTimer = () => {
      if (stallTimer.current) {
        window.clearTimeout(stallTimer.current);
        stallTimer.current = null;
      }
    };
    const onWaiting = () => {
      setWaiting(true);
      // A cold torrent can legitimately take up to a minute to connect; a
      // mid-playback stall is a real problem much sooner. Never leave the
      // viewer on a dead spinner: switch to the next ranked release.
      clearStallTimer();
      const predicted = activeSource.startupSeconds;
      const delay =
        video.currentTime > 1
          ? 12_000
          : predicted && predicted > 100
            ? 5_000
            : predicted
              ? Math.min(30_000, Math.max(15_000, predicted * 1000 + 5_000))
              : 25_000;
      stallTimer.current = window.setTimeout(() => {
        setWaiting(false);
        if (!switchSource("stall")) {
          setError(
            "This release is not buffering. Other sources stay available — pick one from Playback settings.",
          );
        }
      }, delay);
    };
    const onPlaying = () => {
      clearStallTimer();
      setWaiting(false);
    };
    const onEndedEvent = () => {
      setEnded(true);
      setPlaying(false);
      setControlsVisible(true);
      persistProgress(true);
      onEnded?.(video.currentTime, Number.isFinite(video.duration) ? video.duration : 0);
    };
    const onVolume = () => {
      setVolume(video.volume);
      setMuted(video.muted);
    };
    const onError = () => {
      clearStallTimer();
      if (!video.error) return;
      setWaiting(false);
      if (!switchSource("error")) {
        setError(
          "Playback failed on this release. Pick another source from Playback settings or refresh the page.",
        );
      }
    };

    // Some wedged streams never emit `waiting` (the decoder or the HTTP fetch
    // just stops advancing). Poll for that case and fail over instead of
    // leaving a frozen frame on screen forever.
    let lastProgressAt = Date.now();
    let lastTime = video.currentTime;
    const watchdog = window.setInterval(() => {
      if (disposed) return;
      if (video.paused || video.ended) {
        lastProgressAt = Date.now();
        lastTime = video.currentTime;
        return;
      }
      if (video.currentTime > lastTime + 0.05) {
        lastTime = video.currentTime;
        lastProgressAt = Date.now();
        return;
      }
      // The `waiting` handler owns the normal stall path.
      if (stallTimer.current) return;
      if (Date.now() - lastProgressAt < 12_000) return;
      lastProgressAt = Date.now();
      if (!switchSource("stall")) {
        setWaiting(false);
        setError(
          "This release stopped advancing. Other sources stay available — pick one from Playback settings.",
        );
      }
    }, 4_000);

    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("durationchange", onLoadedMetadata);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("canplay", onPlaying);
    video.addEventListener("ended", onEndedEvent);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("error", onError);

    return () => {
      disposed = true;
      window.clearInterval(watchdog);
      if (stallTimer.current) {
        window.clearTimeout(stallTimer.current);
        stallTimer.current = null;
      }
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("durationchange", onLoadedMetadata);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("canplay", onPlaying);
      video.removeEventListener("ended", onEndedEvent);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("error", onError);
    };
  }, [onEnded, onPause, persistProgress, showControls, switchSource]);

  useEffect(() => {
    const onFullscreen = () => setFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!started) setStarted(true);
    if (video.paused) {
      video.play().catch((playError: unknown) => {
        // A pending play() rejects with AbortError when the source changes;
        // the new source is already loading, so this is not a failure.
        if ((playError as DOMException)?.name === "AbortError") return;
        setWaiting(false);
        if ((playError as DOMException)?.name === "NotAllowedError") {
          setError("Autoplay was blocked. Press play again.");
        }
      });
    } else {
      video.pause();
    }
  }, [started]);

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.min(
      Math.max(0, video.currentTime + delta),
      Number.isFinite(video.duration) ? video.duration : Infinity,
    );
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await container.requestFullscreen();
    } catch {
      // Fullscreen can be denied; playback continues inline.
    }
  }, []);

  const togglePiP = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      // Picture-in-picture is optional.
    }
  }, []);

  const cycleSubtitles = useCallback(() => {
    if (!subtitles.length) return;
    const ids: Array<string | "off"> = ["off", ...subtitles.map((subtitle) => subtitle.id)];
    const index = ids.indexOf(subtitleId);
    setSubtitleId(ids[(index + 1) % ids.length]);
  }, [subtitleId, subtitles]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName)) return;
      switch (event.key.toLowerCase()) {
        case " ":
        case "k":
          event.preventDefault();
          togglePlay();
          break;
        case "arrowleft":
          event.preventDefault();
          seekBy(-10);
          break;
        case "arrowright":
          event.preventDefault();
          seekBy(10);
          break;
        case "m":
          toggleMute();
          break;
        case "f":
          void toggleFullscreen();
          break;
        case "c":
          cycleSubtitles();
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cycleSubtitles, seekBy, toggleFullscreen, toggleMute, togglePlay]);

  function selectSource(index: number) {
    const video = videoRef.current;
    resumeTime.current = video?.currentTime ?? 0;
    autoSwitches.current = 0;
    setNotice(null);
    setSourceIndex(index);
    setStarted(true);
    setMenu("none");
  }

  function selectSubtitle(id: string | "off") {
    setSubtitleId(id);
    setMenu("none");
  }

  function changeSpeed(value: number) {
    const video = videoRef.current;
    if (video) video.playbackRate = value;
    setSpeed(value);
    setMenu("none");
  }

  function onVideoClick(event: MouseEvent<HTMLVideoElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    togglePlay();
    showControls();
  }

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0;
  const hasPlayableTime = Number.isFinite(duration) && duration > 0;

  return (
    <div
      ref={containerRef}
      className={cn(
        "video-shell relative aspect-video w-full overflow-hidden bg-black select-none",
        !controlsVisible && playing && "cursor-none",
      )}
      onMouseMove={showControls}
      onMouseLeave={() => playing && setControlsVisible(false)}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 size-full object-contain"
        playsInline
        preload="auto"
        poster={poster ?? undefined}
        onClick={onVideoClick}
        onDoubleClick={() => void toggleFullscreen()}
      >
        {subtitles.map((subtitle) => (
          <track
            key={subtitle.id}
            kind="subtitles"
            src={subtitle.url}
            srcLang={subtitle.language || "en"}
            label={subtitle.label}
          />
        ))}
      </video>

      {waiting && !error && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/10">
          <div className="flex flex-col items-center gap-3">
            <LoaderCircle className="size-11 spinner text-accent" />
            {activeSource?.kind === "torrent" && (
              <p className="glass max-w-xs rounded-full px-4 py-1.5 text-center text-[0.7rem] leading-5 text-white/75">
                Connecting to the swarm — the stream starts on its own.
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-black/85 p-6 text-center">
          <div className="max-w-md">
            <p className="font-display text-xl font-semibold text-white">Playback error</p>
            <p className="mt-2 text-sm leading-6 text-mist">{error}</p>
            <button
              type="button"
              onClick={() => {
                autoSwitches.current = 0;
                const video = videoRef.current;
                setError(null);
                setWaiting(true);
                if (video) {
                  video.load();
                  if (started) void video.play().catch(() => undefined);
                }
              }}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#0a0b0f]"
            >
              <RotateCcw className="size-4" />
              Retry
            </button>
          </div>
        </div>
      )}

      {(!started || ended) && !error && !waiting && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-gradient-to-t from-black/85 via-black/30 to-black/40 p-6 text-center">
          {ended ? (
            <>
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-accent/80">
                Playback finished
              </p>
              <h2 className="mt-2 max-w-lg font-display text-3xl font-semibold text-white">{title}</h2>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const video = videoRef.current;
                    if (video) {
                      video.currentTime = 0;
                      setEnded(false);
                      void video.play();
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-5 py-3 text-sm font-medium text-white"
                >
                  <RotateCcw className="size-4" />
                  Watch again
                </button>
                {nextLabel && onNext && (
                  <button
                    type="button"
                    onClick={onNext}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-[#0a0b0f]"
                  >
                    <SkipForward className="size-4" />
                    {nextLabel}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={togglePlay}
                className="grid size-20 place-items-center rounded-full bg-white text-[#0a0a0c] shadow-[0_20px_60px_-15px_rgba(255,255,255,0.45)] transition hover:scale-105"
                aria-label="Play"
              >
                <Play className="ml-1 size-8 fill-current" />
              </button>
              <h2 className="mt-6 max-w-xl font-display text-2xl font-semibold text-white">{title}</h2>
              <p className="mt-2 text-sm text-white/55">
                {startPosition > 10
                  ? `Resume from ${formatTime(startPosition)}`
                  : "Press play to start streaming"}
              </p>
            </>
          )}
        </div>
      )}

      <div
        className={cn(
          "absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/75 to-transparent p-4 pb-12 transition-opacity duration-300 sm:p-5",
          controlsVisible || !playing ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <p className="line-clamp-1 text-sm font-medium text-white/85">{title}</p>
        {activeSource && (
          <p className="mt-0.5 text-[0.68rem] uppercase tracking-[0.16em] text-white/40">
            {activeSource.quality} · {activeSource.type.toUpperCase()}
          </p>
        )}
      </div>

      {notice && (
        <div className="absolute left-1/2 top-16 z-40 w-[min(92%,28rem)] -translate-x-1/2">
          <div className="glass rounded-2xl px-4 py-2.5 text-center text-[0.7rem] leading-5 text-white/85">
            {notice}
          </div>
        </div>
      )}

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-30 px-3 pb-3 pt-20 transition-opacity duration-300 sm:px-5 sm:pb-4",
          controlsVisible || !playing || menu !== "none"
            ? "opacity-100"
            : "pointer-events-none opacity-0",
        )}
      >
        <div className="glass-strong mx-auto max-w-[1180px] rounded-[1.15rem] px-3 pb-2 pt-3 sm:px-4">
        <div className="relative mb-2">
          <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/15">
            <div className="absolute inset-y-0 left-0 bg-white/20" style={{ width: `${bufferedPercent}%` }} />
            <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${progressPercent}%` }} />
          </div>
          <input
            type="range"
            min={0}
            max={hasPlayableTime ? duration : 100}
            step={0.1}
            value={hasPlayableTime ? currentTime : 0}
            onChange={(event) => {
              const video = videoRef.current;
              if (!video || !hasPlayableTime) return;
              video.currentTime = Number(event.target.value);
              setCurrentTime(Number(event.target.value));
            }}
            aria-label="Seek"
            className="player-range relative z-10 w-full"
          />
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={togglePlay}
            className="grid size-9 place-items-center rounded-full text-white transition hover:bg-white/10"
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause className="size-5 fill-current" /> : <Play className="ml-0.5 size-5 fill-current" />}
          </button>

          <button
            type="button"
            onClick={() => seekBy(-10)}
            className="hidden size-9 place-items-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white sm:grid"
            aria-label="Back 10 seconds"
            title="Back 10 seconds (←)"
          >
            <RotateCcw className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => seekBy(10)}
            className="hidden size-9 place-items-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white sm:grid"
            aria-label="Forward 10 seconds"
            title="Forward 10 seconds (→)"
          >
            <RotateCcw className="size-4 -scale-x-100" />
          </button>

          <div className="group/volume relative flex items-center">
            <button
              type="button"
              onClick={toggleMute}
              className="grid size-9 place-items-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white"
              aria-label={muted ? "Unmute" : "Mute"}
            >
              {muted || volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(event) => {
                const video = videoRef.current;
                if (!video) return;
                const next = Number(event.target.value);
                video.volume = next;
                video.muted = next === 0;
              }}
              className="player-range w-0 opacity-0 transition-all duration-200 group-hover/volume:w-20 group-hover/volume:opacity-100"
            />
          </div>

          <span className="ml-1 text-[0.7rem] tabular-nums text-white/65 sm:text-xs">
            {formatTime(currentTime)} <span className="text-white/30">/</span>{" "}
            {hasPlayableTime ? formatTime(duration) : "—"}
          </span>

          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            {subtitles.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenu((current) => (current === "subtitles" ? "none" : "subtitles"))}
                  className={cn(
                    "grid size-9 place-items-center rounded-full transition hover:bg-white/10",
                    subtitleId !== "off" ? "text-accent" : "text-white/80",
                  )}
                  aria-label="Subtitles"
                  aria-expanded={menu === "subtitles"}
                >
                  <Subtitles className="size-[18px]" />
                </button>
                {menu === "subtitles" && (
                  <div className="glass-strong absolute bottom-12 right-0 w-60 overflow-hidden rounded-2xl p-1.5">
                    <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-mist/60">
                      Subtitles
                    </p>
                    <button
                      type="button"
                      onClick={() => selectSubtitle("off")}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-white/80 hover:bg-white/[0.05]"
                    >
                      Off
                      {subtitleId === "off" && <Check className="size-3.5 text-accent" />}
                    </button>
                    {subtitles.map((subtitle) => (
                      <button
                        key={subtitle.id}
                        type="button"
                        onClick={() => selectSubtitle(subtitle.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-white/80 hover:bg-white/[0.05]"
                      >
                        <span className="truncate">
                          {subtitle.label}
                          <span className="ml-1.5 text-white/35">
                            {languageLabel(subtitle.language)}
                          </span>
                        </span>
                        {subtitleId === subtitle.id && <Check className="size-3.5 text-accent" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenu((current) => (current === "settings" ? "none" : "settings"))}
                className="grid size-9 place-items-center rounded-full text-white/80 transition hover:bg-white/10"
                aria-label="Playback settings"
                aria-expanded={menu === "settings"}
              >
                <Settings className={cn("size-[18px] transition", menu === "settings" && "rotate-45 text-accent")} />
              </button>
              {menu === "settings" && (
                <div className="glass-strong absolute bottom-12 right-0 w-64 overflow-hidden rounded-2xl p-1.5">
                  <p className="px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-mist/60">
                    Quality
                  </p>
                  {sources.map((source, index) => (
                    <button
                      key={source.id}
                      type="button"
                      onClick={() => selectSource(index)}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-white/80 hover:bg-white/[0.05]"
                    >
                      <span className="truncate">
                        {source.label}
                        <span className="ml-1.5 text-white/35">{source.type.toUpperCase()}</span>
                      </span>
                      {index === sourceIndex && <Check className="size-3.5 text-accent" />}
                    </button>
                  ))}
                  <p className="mt-1 border-t border-white/[0.06] px-3 pb-1 pt-3 text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-mist/60">
                    Speed
                  </p>
                  <div className="flex flex-wrap gap-1 px-2 pb-2 pt-1">
                    {[0.75, 1, 1.25, 1.5, 2].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => changeSpeed(value)}
                        className={cn(
                          "rounded-md px-2.5 py-1.5 text-[0.7rem] transition",
                          speed === value
                            ? "bg-accent text-ink"
                            : "bg-white/[0.04] text-white/70 hover:bg-white/[0.08]",
                        )}
                      >
                        {value}×
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void togglePiP()}
              className="hidden size-9 place-items-center rounded-full text-white/80 transition hover:bg-white/10 sm:grid"
              aria-label="Picture in picture"
            >
              <PictureInPicture2 className="size-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="grid size-9 place-items-center rounded-full text-white/85 transition hover:bg-white/10"
              aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            >
              {fullscreen ? <Minimize className="size-[18px]" /> : <Maximize className="size-[18px]" />}
            </button>
          </div>
        </div>
        </div>
      </div>

    </div>
  );
}
