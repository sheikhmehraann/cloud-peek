import { describe, expect, it } from "vitest";
import {
  READY_BYTES_PER_SECOND,
  availabilityOf,
  rankByHealth,
  type StreamHealth,
} from "@/lib/providers/stream-rank";
import type { StreamSource } from "@/lib/providers/types";

function torrent(id: string): StreamSource {
  return {
    id,
    url: "target",
    quality: "1080p",
    label: id,
    type: "mp4",
    kind: "torrent",
    note: `${id}.mp4`,
  };
}

function http(id: string): StreamSource {
  return {
    id,
    url: "https://cdn.example/stream.mpd",
    quality: "480p",
    label: id,
    type: "dash",
    kind: "http",
  };
}

function health(overrides: Partial<StreamHealth> = {}): StreamHealth {
  return {
    reachable: true,
    firstByteMs: 800,
    bytesPerSecond: READY_BYTES_PER_SECOND * 2,
    startupSeconds: 1.5,
    peers: 20,
    ...overrides,
  };
}

describe("stream availability", () => {
  it("labels an HTTP source ready without a probe", () => {
    expect(availabilityOf(http("web"))).toBe("ready");
  });

  it("distinguishes dead, unproven, slow and ready swarms", () => {
    const source = torrent("a");
    expect(availabilityOf(source)).toBe("unproven");
    expect(availabilityOf(source, health({ reachable: false }))).toBe("dead");
    expect(availabilityOf(source, health({ firstByteMs: null }))).toBe("unproven");
    expect(availabilityOf(source, health({ bytesPerSecond: 300_000 }))).toBe("slow");
    expect(availabilityOf(source, health())).toBe("ready");
  });
});

describe("stream ranking", () => {
  it("keeps a measured fast torrent ahead of a 480p HTTP fallback", () => {
    const sources = [http("web"), torrent("fast")];
    const ranked = rankByHealth(sources, (index) =>
      index === 1 ? health({ startupSeconds: 0.6 }) : undefined,
    );
    expect(ranked.sources.map((source) => source.id)).toEqual(["fast", "web"]);
  });

  it("puts the HTTP source ahead when every swarm is slow or dead", () => {
    const sources = [torrent("dead"), torrent("slow"), http("web")];
    const ranked = rankByHealth(sources, (index) => {
      if (index === 0) return health({ reachable: false });
      if (index === 1) return health({ bytesPerSecond: 120_000 });
      return undefined;
    });
    expect(ranked.sources.map((source) => source.id)).toEqual(["web", "slow", "dead"]);
  });

  it("orders unmeasured swarms after slow ones and before dead ones", () => {
    const sources = [torrent("dead"), torrent("unknown"), torrent("slow")];
    const ranked = rankByHealth(sources, (index) => {
      if (index === 0) return health({ reachable: false });
      if (index === 2) return health({ bytesPerSecond: 400_000 });
      return undefined;
    });
    expect(ranked.sources.map((source) => source.id)).toEqual(["slow", "unknown", "dead"]);
  });

  it("sorts equally tiered torrents by predicted startup", () => {
    const sources = [torrent("slow-start"), torrent("quick-start")];
    const ranked = rankByHealth(sources, (index) =>
      index === 0
        ? health({ startupSeconds: 9 })
        : health({ startupSeconds: 1.4 }),
    );
    expect(ranked.sources.map((source) => source.id)).toEqual(["quick-start", "slow-start"]);
  });

  it("reports availability per original index", () => {
    const sources = [torrent("dead"), http("web")];
    const ranked = rankByHealth(sources, (index) =>
      index === 0 ? health({ reachable: false }) : undefined,
    );
    expect(ranked.availability.get(0)).toBe("dead");
    expect(ranked.availability.get(1)).toBe("ready");
  });
});
