import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HomeCore } from "@/lib/providers/home-snapshot";

function core(signature: string, title = "Popular movies"): HomeCore {
  return {
    signature,
    shelves: [
      {
        id: "stremio:0",
        title,
        provider: { id: "stremio", name: "Worldwide Addons" },
        items: [],
      },
    ],
    featured: null,
    providerErrors: [],
  };
}

let directory = "";
let snapshotPath = "";

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "cloud-peek-home-"));
  snapshotPath = join(directory, "home.json");
  process.env.HOME_SNAPSHOT_PATH = snapshotPath;
  vi.resetModules();
});

afterEach(async () => {
  delete process.env.HOME_SNAPSHOT_PATH;
  await rm(directory, { recursive: true, force: true });
});

async function module() {
  return import("@/lib/providers/home-snapshot");
}

describe("home snapshot", () => {
  it("builds once, persists the result and serves the memory copy after that", async () => {
    const snapshot = await module();
    let builds = 0;
    const build = async () => {
      builds += 1;
      return core("sig-a");
    };

    const first = await snapshot.loadHomeCore("sig-a", build);
    expect(first.shelves[0]?.title).toBe("Popular movies");
    expect(builds).toBe(1);

    const persisted = JSON.parse(await readFile(snapshotPath, "utf8")) as HomeCore;
    expect(persisted.signature).toBe("sig-a");

    await snapshot.loadHomeCore("sig-a", build);
    expect(builds).toBe(1);
  });

  it("rebuilds when the provider signature changes", async () => {
    const snapshot = await module();
    await snapshot.loadHomeCore("sig-a", async () => core("sig-a", "Old"));
    const next = await snapshot.loadHomeCore("sig-b", async () => core("sig-b", "New"));
    expect(next.signature).toBe("sig-b");
    expect(next.shelves[0]?.title).toBe("New");
  });

  it("serves a persisted snapshot immediately and refreshes it in the background", async () => {
    await writeFile(snapshotPath, JSON.stringify(core("sig-a", "Stale")), "utf8");
    const snapshot = await module();
    let builds = 0;
    const build = async () => {
      builds += 1;
      return core("sig-a", "Fresh");
    };

    const immediate = await snapshot.loadHomeCore("sig-a", build);
    expect(immediate.shelves[0]?.title).toBe("Stale");

    await vi.waitFor(async () => {
      const current = await snapshot.loadHomeCore("sig-a", build);
      expect(current.shelves[0]?.title).toBe("Fresh");
    });
    expect(builds).toBe(1);
  });

  it("ignores a snapshot written by a different provider set", async () => {
    await writeFile(snapshotPath, JSON.stringify(core("sig-old", "Stale")), "utf8");
    const snapshot = await module();
    const value = await snapshot.loadHomeCore("sig-new", async () => core("sig-new", "Rebuilt"));
    expect(value.signature).toBe("sig-new");
    expect(value.shelves[0]?.title).toBe("Rebuilt");
  });

  it("rejects when the first build fails and nothing was persisted", async () => {
    const snapshot = await module();
    await expect(
      snapshot.loadHomeCore("sig-a", async () => {
        throw new Error("registry offline");
      }),
    ).rejects.toThrow("registry offline");
  });

  it("keeps serving a persisted snapshot when the refresh fails", async () => {
    await writeFile(snapshotPath, JSON.stringify(core("sig-a", "Known")), "utf8");
    const snapshot = await module();
    const build = async () => {
      throw new Error("temporary outage");
    };

    const first = await snapshot.loadHomeCore("sig-a", build);
    expect(first.shelves[0]?.title).toBe("Known");

    const second = await snapshot.loadHomeCore("sig-a", build);
    expect(second.shelves[0]?.title).toBe("Known");
  });
});
