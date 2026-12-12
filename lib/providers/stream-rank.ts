import type { StreamSource } from "@/lib/providers/types";

export type StreamAvailability = "ready" | "slow" | "unproven" | "dead";

/**
 * The subset of a torrent probe that decides playback order. Structural so the
 * ranker can be unit-tested without loading the torrent engine.
 */
export interface StreamHealth {
  reachable: boolean;
  firstByteMs: number | null;
  bytesPerSecond: number | null;
  startupSeconds: number | null;
  peers: number;
}

/** Roughly a 12 Mbit/s stream. Below this a release will re-buffer mid-film. */
export const READY_BYTES_PER_SECOND = 1_500_000;
/** A same-origin HTTP/ DASH source starts as soon as its first segment lands. */
export const HTTP_STARTUP_SECONDS = 1.2;

export function availabilityOf(
  source: StreamSource,
  health?: StreamHealth | null,
): StreamAvailability {
  if (source.kind !== "torrent") return "ready";
  if (!health) return "unproven";
  if (!health.reachable) return "dead";
  if (health.firstByteMs === null) return "unproven";
  return (health.bytesPerSecond ?? 0) >= READY_BYTES_PER_SECOND ? "ready" : "slow";
}

const TIER: Record<StreamAvailability, number> = {
  ready: 0,
  slow: 1,
  unproven: 2,
  dead: 3,
};

function compareNumber(a: number, b: number): number {
  if (a === b) return 0;
  if (!Number.isFinite(a)) return Number.isFinite(b) ? 1 : 0;
  if (!Number.isFinite(b)) return -1;
  return a - b;
}

/**
 * Order sources by what will actually start, then how fast.
 *
 * A release the swarm cannot deliver is placed last even when Torrentio lists
 * it first: the player commits to the head of this list, so a dead head costs
 * the viewer a black frame and a ten-second failover on every attempt.
 */
export function rankByHealth(
  sources: StreamSource[],
  healthAt: (index: number) => StreamHealth | undefined,
): { sources: StreamSource[]; availability: Map<number, StreamAvailability> } {
  const availability = new Map<number, StreamAvailability>();
  sources.forEach((source, index) => {
    availability.set(index, availabilityOf(source, healthAt(index)));
  });

  const startup = (index: number): number =>
    sources[index].kind === "torrent"
      ? (healthAt(index)?.startupSeconds ?? Number.POSITIVE_INFINITY)
      : HTTP_STARTUP_SECONDS;

  const ordered = sources
    .map((source, index) => ({ source, index }))
    .sort((a, b) => {
      const tierDelta =
        TIER[availability.get(a.index) ?? "unproven"] -
        TIER[availability.get(b.index) ?? "unproven"];
      if (tierDelta !== 0) return tierDelta;
      const startupDelta = compareNumber(startup(a.index), startup(b.index));
      if (startupDelta !== 0) return startupDelta;
      const peersDelta = (healthAt(b.index)?.peers ?? 0) - (healthAt(a.index)?.peers ?? 0);
      if (peersDelta !== 0) return peersDelta;
      return a.index - b.index;
    })
    .map(({ source }) => source);

  return { sources: ordered, availability };
}
