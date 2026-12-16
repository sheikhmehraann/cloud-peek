"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import type HlsType from "hls.js";
import type { MediaInfo, MediaPlayerClass } from "dashjs";
import {
  Check,
  Languages,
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
import {
  DEFAULT_PLAYBACK_PREFERENCES,
  languageMatches,
  normalizeLanguageTag,
  orderSourcesForPreferences,
  orderSubtitlesForPreferences,
  pickAudioTrack,
  pickSubtitle,
  qualityPreferenceFromLabel,
  qualityRank,
  readPlaybackPreferences,
  type PlaybackPreferences,
  type PlaybackQuality,
} from "@/lib/playback/preferences";

type Menu = "none" | "subtitles" | "settings";

interface AudioChoice {
  id: string;
  label: string;
  language: string;
}

interface QualityChoice {
  id: string;
  label: string;
  height: number;
}

interface NativeAudioTrack {
  id?: string;
  label?: string;
  language?: string;
  enabled: boolean;
}

interface NativeAudioTrackList {
  length: number;
  [index: number]: NativeAudioTrack;
}

interface DashQualityRep {
  index: number;
  height: number;
  bandwidth: number;
}

export interface VideoPlayerProps {
  sources: PlaybackData["sources"];
  subtitles: PlaybackData["subtitles"];
  poster?: string | null;
  title: string;
  startPosition?: number;
  nextLabel?: string | null;
  preferences?: PlaybackPreferences;
  onPreferencesChange?: (patch: Partial<PlaybackPreferences>) => void;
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
  preferences,
  onPreferencesChange,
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
  const prefs = preferences ?? DEFAULT_PLAYBACK_PREFERENCES;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  // Read once per mount: the source ranking and the initial subtitle track
  // need the stored values before the preference hook's effect runs. Read
  // lazily so a `timeupdate` render never parses localStorage again.
  const initialPreferencesRef = useRef<PlaybackPreferences | null>(null);
  if (initialPreferencesRef.current === null) {
    initialPreferencesRef.current = readPlaybackPreferences();
  }
  const initialPreferences = initialPreferencesRef.current;

  const [sourceIndex, setSourceIndex] = useState(0);
  const orderedSources = useMemo(
    () => orderSourcesForPreferences(sources, initialPreferences),
    [initialPreferences, sources],
  );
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
  const [subtitleId, setSubtitleId] = useState<string | "off">(() => {
    if (initialPreferences.subtitles !== "auto") return "off";
    return pickSubtitle(subtitles, initialPreferences.subtitleLanguage)?.id ?? "off";
  });
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [audioChoices, setAudioChoices] = useState<AudioChoice[]>([]);
  const [audioTrackId, setAudioTrackId] = useState<string | null>(null);
  const [qualityChoices, setQualityChoices] = useState<QualityChoice[]>([]);
  const [qualityId, setQualityId] = useState("auto");

  const dashRef = useRef<MediaPlayerClass | null>(null);
  const hlsRef = useRef<HlsType | null>(null);
  const dashQuality = useRef<DashQualityRep[]>([]);
  const nativeAudio = useRef<NativeAudioTrack[]>([]);
  const audioByChoice = useRef<Map<string, MediaInfo>>(new Map());
  const dashPreferencesApplied = useRef(false);
  const dashQualityApplied = useRef(false);

  const activeSource = orderedSources[sourceIndex];
  const sourceIndexRef = useRef(sourceIndex);
  sourceIndexRef.current = sourceIndex;
  const activeSourceRef = useRef(activeSource);
  activeSourceRef.current = activeSource;
  const autoSwitches = useRef(0);
  const sourceRetries = useRef(0);
  const lastSwitchAt = useRef(0);
  const autoplayNext = useRef(false);
  const stallTimer = useRef<number | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const [attachNonce, setAttachNonce] = useState(0);

  const flashNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 7000);
  }, []);

  const orderedSubtitles = useMemo(
    () => orderSubtitlesForPreferences(subtitles, prefs),
    [prefs, subtitles],
  );

  const applyDashQuality = useCallback(
    (player: MediaPlayerClass, preference: PlaybackQuality) => {
      if (!dashQuality.current.length) return;
      if (preference === "auto") {
        player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: true } } } });
        setQualityId("auto");
        return;
      }
      const targetRank = preference === "highest" ? 5 : qualityRank(preference);
      const target = [...dashQuality.current].sort((a, b) => {
        const aDistance = Math.abs(qualityRank(`${a.height}p`) - targetRank);
        const bDistance = Math.abs(qualityRank(`${b.height}p`) - targetRank);
        if (aDistance !== bDistance) return aDistance - bDistance;
        if (a.height !== b.height) return b.height - a.height;
        return b.bandwidth - a.bandwidth;
      })[0];
      if (!target) return;
      player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: false } } } });
      player.setRepresentationForTypeByIndex("video", target.index, true);
      setQualityId(String(target.height));
    },
    [],
  );

  const syncDashTracks = useCallback(
    (player: MediaPlayerClass) => {
      const audio = player.getTracksFor("audio") ?? [];
      const map = new Map<string, MediaInfo>();
      const choices: AudioChoice[] = audio.map((track, index) => {
        const id = String(track.index ?? index);
        map.set(id, track);
        return {
          id,
          label:
            track.labels?.[0]?.text?.trim() ||
            (track.lang ? languageLabel(track.lang) : "") ||
            `Audio ${index + 1}`,
          language: track.lang ?? "",
        };
      });
      audioByChoice.current = map;
      setAudioChoices(choices);

      const preferred = pickAudioTrack(
        audio.map((track, index) => ({
          track,
          index,
          lang: track.lang,
          label: track.labels?.[0]?.text,
        })),
        prefsRef.current.audioLanguage,
      );
      if (!dashPreferencesApplied.current) {
        dashPreferencesApplied.current = true;
        if (preferred) {
          player.setCurrentTrack(preferred.track);
          setAudioTrackId(String(preferred.track.index ?? preferred.index));
        } else {
          const current = player.getCurrentTrackFor("audio");
          setAudioTrackId(
            current?.index !== null && current?.index !== undefined
              ? String(current.index)
              : null,
          );
        }
      }

      const video = player.getTracksFor("video") ?? [];
      const reps: DashQualityRep[] = [];
      let offset = 0;
      for (const track of video) {
        const bitrates = track.bitrateList ?? [];
        bitrates.forEach((bitrate, bitrateIndex) => {
          if (!bitrate.height) return;
          reps.push({
            index: offset + bitrateIndex,
            height: bitrate.height,
            bandwidth: bitrate.bandwidth ?? 0,
          });
        });
        offset += bitrates.length;
      }
      dashQuality.current = reps;
      const heights = [...new Set(reps.map((rep) => rep.height))].sort((a, b) => b - a);
      setQualityChoices(
        heights.map((height) => ({ id: String(height), label: `${height}p`, height })),
      );
      if (!dashQualityApplied.current) {
        dashQualityApplied.current = true;
        applyDashQuality(player, prefsRef.current.quality);
      }
    },
    [applyDashQuality],
  );

  const applyHlsQuality = useCallback((hls: HlsType, preference: PlaybackQuality) => {
    const levels = hls.levels ?? [];
    if (levels.length <= 1) return;
    if (preference === "auto") {
      hls.currentLevel = -1;
      setQualityId("auto");
      return;
    }
    const targetRank = preference === "highest" ? 5 : qualityRank(preference);
    const target = levels
      .map((level, index) => ({ level, index }))
      .filter(({ level }) => (level.height ?? 0) > 0)
      .sort((a, b) => {
        const aDistance = Math.abs(qualityRank(`${a.level.height}p`) - targetRank);
        const bDistance = Math.abs(qualityRank(`${b.level.height}p`) - targetRank);
        if (aDistance !== bDistance) return aDistance - bDistance;
        return (b.level.height ?? 0) - (a.level.height ?? 0);
      })[0];
    if (!target) return;
    hls.currentLevel = target.index;
    setQualityId(String(target.level.height));
  }, []);

  const syncHlsTracks = useCallback(
    (hls: HlsType) => {
      const tracks = hls.audioTracks ?? [];
      const choices: AudioChoice[] = tracks.map((track, index) => ({
        id: `hls-${index}`,
        label: track.name?.trim() || (track.lang ? languageLabel(track.lang) : "") || `Audio ${index + 1}`,
        language: track.lang ?? "",
      }));
      setAudioChoices(choices);
      const preferred = tracks.findIndex(
        (track) =>
          languageMatches(track.lang, prefsRef.current.audioLanguage) ||
          languageMatches(track.name, prefsRef.current.audioLanguage),
      );
      if (preferred >= 0) {
        hls.audioTrack = preferred;
        setAudioTrackId(`hls-${preferred}`);
      } else if (tracks.length > 0) {
        setAudioTrackId(`hls-${Math.max(0, hls.audioTrack)}`);
      }

      const levels = hls.levels ?? [];
      if (levels.length > 1) {
        const heights = [...new Set(levels.map((level) => level.height).filter(Boolean))].sort(
          (a, b) => b - a,
        );
        setQualityChoices(
          heights.map((height) => ({ id: String(height), label: `${height}p`, height })),
        );
      }
      applyHlsQuality(hls, prefsRef.current.quality);
    },
    [applyHlsQuality],
  );

  useEffect(() => {
    setAudioChoices([]);
    setAudioTrackId(null);
    setQualityChoices([]);
    setQualityId("auto");
    dashQuality.current = [];
    audioByChoice.current = new Map();
    nativeAudio.current = [];
    dashPreferencesApplied.current = false;
    dashQualityApplied.current = false;
  }, [activeSource?.id]);

  const restartSource = useCallback(
    (message: string) => {
      const video = videoRef.current;
      resumeTime.current = video?.currentTime ?? resumeTime.current;
      if (stallTimer.current) {
        window.clearTimeout(stallTimer.current);
        stallTimer.current = null;
      }
      flashNotice(message);
      setError(null);
      setWaiting(true);
      setStarted(true);
      autoplayNext.current = true;
      setAttachNonce((value) => value + 1);
    },
    [flashNotice],
  );

  const switchSource = useCallback(
    (reason: "stall" | "error"): boolean => {
      // A stall is not proof the release is dead. Re-attaching the same source
      // costs a second and keeps the position; walking the list instead threw
      // away a working direct stream and then chained through unproven
      // torrents, each of which needed longer to start than the verdict gave.
      // Two attaches match the edge's own cold-start budget (manifest, init and
      // the first fragment on a loaded CDN can take half a minute).
      if (sourceRetries.current < 2) {
        sourceRetries.current += 1;
        lastSwitchAt.current = Date.now();
        restartSource("Reconnecting to this release…");
        return true;
      }
      let next = -1;
      for (let index = sourceIndexRef.current + 1; index < orderedSources.length; index++) {
        const candidate = orderedSources[index];
        if (candidate.availability !== "ready") continue;
        // Only a source the server measured as able to start now is worth
        // abandoning the picture for; an unproven torrent can spend minutes
        // connecting, and that wait is the buffering the viewer complains
        // about. Remaining sources stay one click away in the menu.
        next = index;
        break;
      }
      if (next === -1 || autoSwitches.current >= 8) return false;
      autoSwitches.current += 1;
      sourceRetries.current = 0;
      lastSwitchAt.current = Date.now();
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
    [flashNotice, orderedSources, restartSource],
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

  const keepControlsForFocus = useCallback(() => {
    if (hideTimer.current) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    setControlsVisible(true);
  }, []);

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
        dashRef.current = player;
        // The proxy prefetches ahead of the playhead, so asking dash.js to keep
        // a deep buffer lets those requests land before the viewer needs them.
        // Retries cover the CDN's occasional cold-edge 5xx without a source
        // switch; 40 s of buffer is roughly eight five-second segments.
        player.updateSettings({
          streaming: {
            buffer: {
              fastSwitchEnabled: true,
              bufferTimeDefault: 40,
              bufferTimeAtTopQuality: 60,
              bufferTimeAtTopQualityLongForm: 90,
              bufferToKeep: 20,
              bufferPruningInterval: 10,
              stallThreshold: 1.2,
            },
            abr: {
              autoSwitchBitrate: { video: true, audio: true },
            },
            retryAttempts: {
              MPD: 3,
              MediaSegment: 5,
              InitializationSegment: 4,
              IndexSegment: 3,
            },
            retryIntervals: {
              MPD: 3000,
              MediaSegment: 4000,
              InitializationSegment: 4000,
              IndexSegment: 1000,
            },
            gaps: { jumpGaps: true, smallGapLimit: 1.5 },
            text: { defaultEnabled: false },
          },
        });
        player.on(MediaPlayer.events.STREAM_INITIALIZED, () => {
          if (disposed) return;
          syncDashTracks(player);
        });
        player.on(MediaPlayer.events.TRACK_CHANGE_RENDERED, () => {
          if (disposed) return;
          const current = player.getCurrentTrackFor("audio");
          if (current?.index !== null && current?.index !== undefined) {
            setAudioTrackId(String(current.index));
          }
        });
        // dash.js reports segment errors here and retries them itself. Its
        // retry budget is shorter than a cold edge can take, but the player's
        // own watchdog restarts the attach instead of showing a failure while
        // the proxy is still working on the same segment.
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
            backBufferLength: 30,
            maxBufferLength: 60,
            maxMaxBufferLength: 120,
            maxBufferSize: 180 * 1000 * 1000,
            maxBufferHole: 0.5,
            startFragPrefetch: true,
            // Fewer, larger fragment requests keep slow CDN edges from
            // starving the buffer while still allowing quick recovery.
            fragLoadingMaxRetry: 6,
            fragLoadingRetryDelay: 600,
            manifestLoadingMaxRetry: 3,
            levelLoadingMaxRetry: 4,
          });
          hlsRef.current = hls;
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (disposed) return;
            syncHlsTracks(hls as HlsType);
          });
          hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
            if (disposed) return;
            // `data.id` is the manifest track id; the picker keys on the
            // audioTracks index, so map one to the other.
            const index = (hls?.audioTracks ?? []).findIndex((track) => track.id === data.id);
            setAudioTrackId(`hls-${index >= 0 ? index : Math.max(0, hls?.audioTrack ?? 0)}`);
          });
          hls.loadSource(activeSource.url);
          hls.attachMedia(video);
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 2) {
              networkRetries += 1;
              hls?.startLoad();
              return;
            }
            if (!switchSource("error")) {
              setError(
                "The stream could not be loaded. It may be offline or blocked upstream.",
              );
              setWaiting(false);
            }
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

      // A reconnect must keep the element in the playing state; a paused
      // element never fires `waiting`, so the stall timer would never re-arm
      // and the spinner would sit there until the viewer gave up.
      if (autoplayNext.current) {
        void video.play().catch(() => undefined);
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
      if (hlsRef.current === hls) hlsRef.current = null;
      if (dashRef.current === dash) dashRef.current = null;
      videoElement.pause();
      videoElement.removeAttribute("src");
      videoElement.load();
    };
  }, [activeSource, attachNonce, switchSource, syncDashTracks, syncHlsTracks]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let index = 0; index < tracks.length; index++) {
      const id = orderedSubtitles[index]?.id;
      tracks[index].mode = subtitleId !== "off" && id === subtitleId ? "showing" : "disabled";
    }
  }, [subtitleId, orderedSubtitles]);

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

    const syncNativeAudio = () => {
      const list = (video as HTMLVideoElement & { audioTracks?: NativeAudioTrackList })
        .audioTracks;
      if (!list || list.length <= 1) return;
      const tracks: NativeAudioTrack[] = [];
      for (let index = 0; index < list.length; index++) tracks.push(list[index]);
      nativeAudio.current = tracks;
      setAudioChoices(
        tracks.map((track, index) => ({
          id: `native-${index}`,
          label:
            track.label?.trim() ||
            (track.language ? languageLabel(track.language) : "") ||
            `Audio ${index + 1}`,
          language: track.language ?? "",
        })),
      );
      const preferred = tracks.findIndex(
        (track) =>
          languageMatches(track.language, prefsRef.current.audioLanguage) ||
          languageMatches(track.label, prefsRef.current.audioLanguage),
      );
      if (preferred >= 0) {
        tracks[preferred].enabled = true;
        setAudioTrackId(`native-${preferred}`);
      }
    };
    const onLoadedMetadata = () => {
      setDuration(video.duration || 0);
      setWaiting(false);
      syncNativeAudio();
    };
    const clearStallTimer = () => {
      if (stallTimer.current) {
        window.clearTimeout(stallTimer.current);
        stallTimer.current = null;
      }
    };
    const bufferedAhead = () => {
      if (video.buffered.length === 0) return 0;
      return video.buffered.end(video.buffered.length - 1) - video.currentTime;
    };
    const onTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      if (video.buffered.length > 0) {
        setBuffered(video.buffered.end(video.buffered.length - 1));
      }
      // Data caught up with the playhead: whatever caused `waiting` has been
      // resolved even if the `playing` event is a tick late.
      if (bufferedAhead() >= 2) clearStallTimer();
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
    const onWaiting = () => {
      setWaiting(true);
      // A cold torrent can legitimately take up to a minute to connect, and a
      // direct HTTP segment either lands within seconds or the edge is stuck.
      // The current source is read through a ref: this listener survives
      // source switches, so a captured value would belong to the old release.
      clearStallTimer();
      const source = activeSourceRef.current;
      const predicted = source?.startupSeconds;
      const delay =
        source?.kind === "torrent"
          ? video.currentTime > 1
            ? 20_000
            : predicted
              ? Math.min(45_000, Math.max(20_000, predicted * 1000 + 5_000))
              : 35_000
          : video.seeking
            ? 25_000
            : video.currentTime > 1
              ? 12_000
              : 20_000;
      stallTimer.current = window.setTimeout(() => {
        setWaiting(false);
        if (!switchSource("stall")) {
          setError(
            "This release is not buffering. Other sources stay available — pick one from Playback settings.",
          );
        }
      }, delay);
    };
    const onProgress = () => {
      if (video.buffered.length > 0) {
        setBuffered(video.buffered.end(video.buffered.length - 1));
      }
      if (bufferedAhead() >= 2) clearStallTimer();
    };
    const onPlaying = () => {
      clearStallTimer();
      setWaiting(false);
      // The failure notice can outlive a source that recovered on its own
      // retry; once a picture is on screen it must not sit over the film.
      setError(null);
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
          "This release stopped responding. Retry reconnects it at the same position; other sources are in Playback settings.",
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
        const now = Date.now();
        // A source that recovered and then played cleanly earns its retries
        // back; otherwise eight stalls spread over a long film would use up
        // the failover budget for good.
        if (now - lastProgressAt > 30_000) sourceRetries.current = 0;
        if (now - lastSwitchAt.current > 60_000) autoSwitches.current = 0;
        lastTime = video.currentTime;
        lastProgressAt = now;
        return;
      }
      // The `waiting` handler owns the normal stall path.
      if (stallTimer.current) return;
      // A cold seek is allowed to fetch for longer than a mid-play stall: the
      // edge has to seek its own chunk index before it can send anything.
      if (Date.now() - lastProgressAt < (video.seeking ? 24_000 : 12_000)) return;
      lastProgressAt = Date.now();
      if (!switchSource("stall")) {
        setWaiting(false);
        setError(
          "This release stopped advancing. Retry reconnects it at the same position; other sources are in Playback settings.",
        );
      }
    }, 4_000);

    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("durationchange", onLoadedMetadata);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("progress", onProgress);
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
      video.removeEventListener("progress", onProgress);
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

  const applySubtitlePreference = useCallback(
    (id: string | "off") => {
      setSubtitleId(id);
      if (id === "off") {
        onPreferencesChange?.({ subtitles: "off" });
        return;
      }
      // Persist the track's language so the next title opens the same subtitle.
      const subtitle = orderedSubtitles.find((entry) => entry.id === id);
      const language = subtitle ? normalizeLanguageTag(subtitle.language) : null;
      onPreferencesChange?.({
        subtitles: "auto",
        ...(language ? { subtitleLanguage: language } : {}),
      });
    },
    [onPreferencesChange, orderedSubtitles],
  );

  const cycleSubtitles = useCallback(() => {
    if (!orderedSubtitles.length) return;
    const ids: Array<string | "off"> = ["off", ...orderedSubtitles.map((subtitle) => subtitle.id)];
    const index = ids.indexOf(subtitleId);
    applySubtitlePreference(ids[(index + 1) % ids.length]);
  }, [applySubtitlePreference, subtitleId, orderedSubtitles]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (target?.isContentEditable) return;
      if (event.key === "Escape") {
        setMenu("none");
        return;
      }
      // Space on a focused control should activate that control, not toggle play.
      if (event.key === " " && target?.closest("button")) return;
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
    // Re-picking the source already on screen must not tear down the attach,
    // and must not rewrite the stored quality from a stray click.
    if (index === sourceIndex) {
      setMenu("none");
      return;
    }
    const video = videoRef.current;
    resumeTime.current = video?.currentTime ?? 0;
    autoSwitches.current = 0;
    sourceRetries.current = 0;
    if (stallTimer.current) {
      window.clearTimeout(stallTimer.current);
      stallTimer.current = null;
    }
    setNotice(null);
    setSourceIndex(index);
    setStarted(true);
    setWaiting(true);
    setMenu("none");
    const quality = orderedSources[index]?.quality;
    const preference = quality ? qualityPreferenceFromLabel(quality) : null;
    if (preference) onPreferencesChange?.({ quality: preference });
  }

  function selectSubtitle(id: string | "off") {
    applySubtitlePreference(id);
    setMenu("none");
  }

  function selectAudio(id: string) {
    setAudioTrackId(id);
    const track = audioByChoice.current.get(id);
    if (dashRef.current && track) {
      dashRef.current.setCurrentTrack(track);
    } else if (hlsRef.current) {
      const index = Number(id.replace("hls-", ""));
      if (Number.isInteger(index)) hlsRef.current.audioTrack = index;
    } else {
      const nativeIndex = Number(id.replace("native-", ""));
      if (Number.isInteger(nativeIndex) && nativeAudio.current[nativeIndex]) {
        nativeAudio.current[nativeIndex].enabled = true;
      }
    }
    const choice = audioChoices.find((entry) => entry.id === id);
    const language =
      normalizeLanguageTag(choice?.language) ?? normalizeLanguageTag(choice?.label);
    if (language) onPreferencesChange?.({ audioLanguage: language });
    setMenu("none");
  }

  function selectQuality(id: string) {
    if (id === "auto") {
      dashRef.current?.updateSettings({
        streaming: { abr: { autoSwitchBitrate: { video: true } } },
      });
      if (hlsRef.current) hlsRef.current.currentLevel = -1;
      setQualityId("auto");
      onPreferencesChange?.({ quality: "auto" });
      return;
    }
    const height = Number(id);
    if (!Number.isFinite(height)) return;
    if (dashRef.current) {
      const target = [...dashQuality.current]
        .filter((rep) => rep.height === height)
        .sort((a, b) => b.bandwidth - a.bandwidth)[0];
      if (target) {
        dashRef.current.updateSettings({
          streaming: { abr: { autoSwitchBitrate: { video: false } } },
        });
        dashRef.current.setRepresentationForTypeByIndex("video", target.index, true);
      }
    }
    if (hlsRef.current) {
      const index = hlsRef.current.levels.findIndex((level) => level.height === height);
      if (index >= 0) hlsRef.current.currentLevel = index;
    }
    setQualityId(id);
    const preference = qualityPreferenceFromLabel(`${height}p`);
    if (preference) onPreferencesChange?.({ quality: preference });
  }

  function changeSpeed(value: number) {
    const video = videoRef.current;
    if (video) video.playbackRate = value;
    setSpeed(value);
    setMenu("none");
  }

  function onVideoClick(event: MouseEvent<HTMLVideoElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    if (menu !== "none") {
      setMenu("none");
      return;
    }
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
        "video-shell relative aspect-[4/3] w-full overflow-hidden bg-black select-none sm:aspect-video",
        !controlsVisible && playing && "cursor-none",
      )}
      onMouseMove={showControls}
      onMouseLeave={() => playing && !containerRef.current?.contains(document.activeElement) && setControlsVisible(false)}
      onFocusCapture={keepControlsForFocus}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) showControls();
      }}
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
        {orderedSubtitles.map((subtitle) => (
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
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/15">
          <div className="flex flex-col items-center gap-4">
            <span className="grid size-14 place-items-center rounded-full border border-white/15 bg-black/65 shadow-[0_0_40px_-10px_rgba(233,180,76,0.5)]">
              <LoaderCircle className="size-6 spinner text-accent" />
            </span>
            {activeSource?.kind === "torrent" && (
              <p className="glass max-w-xs rounded-full px-4 py-1.5 text-center text-[0.68rem] leading-5 text-white/75">
                Connecting to the swarm — the stream starts on its own.
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-black/88 p-6 text-center">
          <div className="max-w-md">
            <p className="eyebrow eyebrow-accent">Projection interrupted</p>
            <p className="display mt-2 text-2xl text-[#f6f0e3]">Playback error</p>
            <p className="mt-2 text-sm leading-6 text-mist">{error}</p>
            <button
              type="button"
              onClick={() => {
                autoSwitches.current = 0;
                sourceRetries.current = 0;
                restartSource("Reconnecting to this release…");
              }}
              className="btn-primary mt-5 h-11 px-5"
            >
              <RotateCcw className="size-4" />
              Retry
            </button>
          </div>
        </div>
      )}

      {(!started || ended) && !error && !waiting && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-gradient-to-t from-black/90 via-black/40 to-black/50 p-6 text-center">
          {ended ? (
            <>
              <p className="eyebrow eyebrow-accent">The end</p>
              <h2 className="display mt-2 max-w-lg text-3xl text-[#f6f0e3]">{title}</h2>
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
                  className="btn-glass h-11 px-5"
                >
                  <RotateCcw className="size-4" />
                  Watch again
                </button>
                {nextLabel && onNext && (
                  <button type="button" onClick={onNext} className="btn-primary h-11 px-5">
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
                className="grid size-[4.5rem] place-items-center rounded-full bg-[#f6f0e3] text-[#14110c] shadow-[0_24px_70px_-18px_rgba(233,180,76,0.55)] transition hover:scale-105 hover:bg-white"
                aria-label="Play"
              >
                <Play className="ml-1 size-7 fill-current" />
              </button>
              <p className="eyebrow mt-6">Cloud Peek presents</p>
              <h2 className="display mt-2 max-w-xl text-3xl text-[#f6f0e3]">{title}</h2>
              <p className="mono mt-2 text-[0.68rem] uppercase tracking-[0.16em] text-white/55">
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
          "absolute inset-x-0 top-0 z-20 hidden bg-gradient-to-b from-black/80 via-black/35 to-transparent p-4 pb-14 transition-opacity duration-300 sm:block sm:p-5",
          controlsVisible || !playing ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <p className="line-clamp-1 text-sm font-medium text-white/90">{title}</p>
        {activeSource && (
          <p className="mono mt-1 text-[0.66rem] uppercase tracking-[0.16em] text-white/60">
            {activeSource.quality} · {activeSource.type.toUpperCase()} · Signed proxy
          </p>
        )}
      </div>

      {notice && (
        <div className="absolute left-1/2 top-16 z-40 w-[min(92%,28rem)] -translate-x-1/2">
          <div className="glass rounded-xl px-4 py-2.5 text-center text-[0.7rem] leading-5 text-white/85">
            {notice}
          </div>
        </div>
      )}

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-30 px-1.5 pb-1.5 pt-6 transition-opacity duration-300 sm:px-5 sm:pb-4 sm:pt-20",
          controlsVisible || !playing || menu !== "none"
            ? "opacity-100"
            : "pointer-events-none opacity-0",
        )}
        onMouseEnter={keepControlsForFocus}
        onMouseLeave={() => playing && showControls()}
      >
        <div className="glass-strong mx-auto max-w-[1180px] rounded-2xl px-2 pb-1 pt-2 sm:rounded-xl sm:px-4 sm:pb-2 sm:pt-3">
        <div className="relative mb-1.5 sm:mb-2">
          <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-white/15">
            <div className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${bufferedPercent}%` }} />
            <div
              className="absolute inset-y-0 left-0 rounded-r-full bg-[linear-gradient(90deg,#e9b44c,#ffe1a1)] shadow-[0_0_10px_rgba(233,180,76,0.8)]"
              style={{ width: `${progressPercent}%` }}
            />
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

        <div className="flex items-center gap-0.5 sm:gap-2">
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
              className="grid size-9 place-items-center rounded-full text-white/85 transition hover:bg-white/10 hover:text-white"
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
              className="player-range hidden w-0 opacity-0 transition-all duration-200 group-hover/volume:w-20 group-hover/volume:opacity-100 sm:block"
            />
          </div>

          <span className="mono ml-0.5 whitespace-nowrap text-[0.68rem] tracking-[0.02em] text-white/75 sm:ml-1 sm:text-[0.68rem]">
            {formatTime(currentTime)} <span className="text-white/55">/</span>{" "}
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
                  <div className="glass-strong fixed inset-x-3 bottom-24 z-[60] max-h-[60vh] overflow-y-auto rounded-2xl p-1.5 sm:absolute sm:inset-x-auto sm:bottom-12 sm:right-0 sm:z-auto sm:max-h-[min(60vh,28rem)] sm:w-60 sm:rounded-xl">
                    <p className="mono px-3 py-2 text-[0.66rem] uppercase tracking-[0.18em] text-mist/60">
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
                    {orderedSubtitles.map((subtitle) => (
                      <button
                        key={subtitle.id}
                        type="button"
                        onClick={() => selectSubtitle(subtitle.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-white/80 hover:bg-white/[0.05]"
                      >
                        <span className="truncate">
                          {subtitle.label}
                          <span className="ml-1.5 text-white/55">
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
                <div className="glass-strong fixed inset-x-3 bottom-24 z-[60] max-h-[70vh] overflow-y-auto rounded-2xl p-1.5 sm:absolute sm:inset-x-auto sm:bottom-12 sm:right-0 sm:z-auto sm:max-h-[min(70vh,34rem)] sm:w-[min(19rem,calc(100vw-2.5rem))] sm:rounded-xl">
                  <p className="mono flex items-center gap-1.5 px-3 py-2 text-[0.66rem] uppercase tracking-[0.18em] text-mist/60">
                    <Languages className="size-3 text-accent" />
                    Audio language
                  </p>
                  {audioChoices.length > 0 ? (
                    audioChoices.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        onClick={() => selectAudio(choice.id)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-white/[0.05]",
                          audioTrackId === choice.id ? "text-accent-soft" : "text-white/80",
                        )}
                      >
                        <span className="truncate">{choice.label}</span>
                        {audioTrackId === choice.id && <Check className="size-3.5 shrink-0 text-accent" />}
                      </button>
                    ))
                  ) : (
                    <p className="px-3 pb-2 text-[0.68rem] leading-5 text-white/60">
                      {activeSource?.languages
                        ? `Audio: ${activeSource.languages
                            .split(",")
                            .map((code) => languageLabel(code.trim()))
                            .join(" · ")}`
                        : "This release carries one audio track."}
                    </p>
                  )}

                  {qualityChoices.length > 1 && (
                    <>
                      <p className="mono mt-1 border-t border-white/[0.06] px-3 pb-1 pt-3 text-[0.66rem] uppercase tracking-[0.18em] text-mist/60">
                        Resolution
                      </p>
                      <div className="flex flex-wrap gap-1 px-2 pb-2 pt-1">
                        <button
                          type="button"
                          onClick={() => selectQuality("auto")}
                          className={cn(
                            "rounded-md px-2.5 py-1.5 text-[0.7rem] transition",
                            qualityId === "auto"
                              ? "bg-accent text-ink"
                              : "bg-white/[0.04] text-white/70 hover:bg-white/[0.08]",
                          )}
                        >
                          Auto
                        </button>
                        {qualityChoices.map((choice) => (
                          <button
                            key={choice.id}
                            type="button"
                            onClick={() => selectQuality(choice.id)}
                            className={cn(
                              "rounded-md px-2.5 py-1.5 text-[0.7rem] transition",
                              qualityId === choice.id
                                ? "bg-accent text-ink"
                                : "bg-white/[0.04] text-white/70 hover:bg-white/[0.08]",
                            )}
                          >
                            {choice.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  <p className="mono mt-1 border-t border-white/[0.06] px-3 pb-1 pt-3 text-[0.66rem] uppercase tracking-[0.18em] text-mist/60">
                    Sources · highest first
                  </p>
                  {orderedSources.map((source, index) => (
                    <button
                      key={source.id}
                      type="button"
                      onClick={() => selectSource(index)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-white/80 hover:bg-white/[0.05]"
                    >
                      <span className="min-w-0 truncate">
                        {source.quality}
                        {source.languages && (
                          <span className="ml-1.5 text-white/60">
                            {source.languages
                              .split(",")
                              .map((code) => languageLabel(code.trim()))
                              .join(" · ")}
                          </span>
                        )}
                        <span className="ml-1.5 text-white/60">{source.type.toUpperCase()}</span>
                        <span className="block truncate text-[0.68rem] text-white/55">
                          {source.note ?? source.label}
                        </span>
                      </span>
                      {index === sourceIndex && <Check className="size-3.5 shrink-0 text-accent" />}
                    </button>
                  ))}

                  <p className="mono mt-1 border-t border-white/[0.06] px-3 pb-1 pt-3 text-[0.66rem] uppercase tracking-[0.18em] text-mist/60">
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
