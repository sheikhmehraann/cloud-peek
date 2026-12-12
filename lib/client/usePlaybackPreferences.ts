"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_PLAYBACK_PREFERENCES,
  PLAYBACK_STORAGE_KEY,
  readPlaybackPreferences,
  writePlaybackPreferences,
  type PlaybackPreferences,
} from "@/lib/playback/preferences";

/**
 * Local playback defaults. Read after mount so server-rendered markup matches
 * the defaults, then persisted per browser. `ready` tells the player when the
 * stored language and quality have landed.
 */
export function usePlaybackPreferences(): {
  preferences: PlaybackPreferences;
  update: (patch: Partial<PlaybackPreferences>) => void;
  ready: boolean;
} {
  const [preferences, setPreferences] = useState<PlaybackPreferences>({
    ...DEFAULT_PLAYBACK_PREFERENCES,
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPreferences(readPlaybackPreferences());
    setReady(true);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== PLAYBACK_STORAGE_KEY) return;
      setPreferences(readPlaybackPreferences());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const update = useCallback((patch: Partial<PlaybackPreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...patch };
      writePlaybackPreferences(next);
      return next;
    });
  }, []);

  return { preferences, update, ready };
}
