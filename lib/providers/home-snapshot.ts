import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ProviderFailure, PublicDetails, PublicShelf } from "@/lib/providers/types";

export interface HomeCore {
  /** Registry signature the shelves were built from; a mismatch invalidates the snapshot. */
  signature: string;
  shelves: PublicShelf[];
  featured: PublicDetails | null;
  providerErrors: ProviderFailure[];
}

const TTL_MS = 10 * 60 * 1000;
const RETRY_MS = 60 * 1000;
// Cloud Run only allows writes under /tmp, so the snapshot lives there and stays
// best-effort: a failed write must never break the home response.
const SNAPSHOT_PATH =
  process.env.HOME_SNAPSHOT_PATH?.trim() || join(tmpdir(), "cloud-peek-home.json");

let cached: HomeCore | null = null;
let freshUntil = 0;
let inFlight: { signature: string; promise: Promise<HomeCore> } | null = null;
let activeSignature = "";
let diskRead: Promise<HomeCore | null> | null = null;

function isHomeCore(value: unknown): value is HomeCore {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<HomeCore>;
  return (
    typeof candidate.signature === "string" &&
    Array.isArray(candidate.shelves) &&
    candidate.shelves.length > 0
  );
}

async function readSnapshot(): Promise<HomeCore | null> {
  try {
    const raw = await readFile(SNAPSHOT_PATH, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return isHomeCore(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function writeSnapshot(core: HomeCore): Promise<void> {
  const temporary = `${SNAPSHOT_PATH}.${process.pid}.tmp`;
  try {
    await mkdir(dirname(SNAPSHOT_PATH), { recursive: true });
    await writeFile(temporary, JSON.stringify(core), "utf8");
    await rename(temporary, SNAPSHOT_PATH);
  } catch {
    // Ephemeral or read-only filesystems keep the in-memory copy only.
  }
}

function refresh(signature: string, build: () => Promise<HomeCore>): Promise<HomeCore> {
  if (inFlight && inFlight.signature === signature) return inFlight.promise;
  activeSignature = signature;
  let promise: Promise<HomeCore>;
  promise = build()
    .then(async (core) => {
      if (activeSignature === signature) {
        cached = core;
        freshUntil = Date.now() + TTL_MS;
        await writeSnapshot(core);
      }
      return core;
    })
    .catch((error: unknown) => {
      if (cached && cached.signature === signature) {
        // Keep the stale shell and slow the retry cadence during an outage.
        freshUntil = Date.now() + RETRY_MS;
        return cached;
      }
      throw error;
    })
    .finally(() => {
      if (inFlight?.promise === promise) inFlight = null;
    });
  inFlight = { signature, promise };
  return promise;
}

/**
 * Returns the catalogue shell of the home page, stale-while-revalidate.
 *
 * Building it fans out to every provider, and a cold process can wait twenty
 * seconds for the slowest addon. The last successful build is persisted to
 * /tmp so a restart serves yesterday's shelves immediately and refreshes them
 * in the background.
 */
export async function loadHomeCore(
  signature: string,
  build: () => Promise<HomeCore>,
): Promise<HomeCore> {
  if (cached && cached.signature === signature && Date.now() < freshUntil) return cached;

  if (!cached) {
    diskRead ??= readSnapshot();
    const snapshot = await diskRead;
    if (snapshot && snapshot.signature === signature) cached = snapshot;
  }

  if (cached && cached.signature === signature) {
    void refresh(signature, build).catch(() => undefined);
    return cached;
  }

  return refresh(signature, build);
}
