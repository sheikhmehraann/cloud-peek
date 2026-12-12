import "server-only";
import {
  getAppSetting,
  listInstalledPlugins,
  listRepositories,
  setAppSetting,
  setRepositorySyncError,
  updateRepository,
  type RepositoryEntry,
} from "@/lib/db/queries";
import { DEFAULT_REPOSITORY_URL } from "@/lib/db";
import { errorMessage } from "@/lib/errors";
import {
  installPluginFromRepository,
  syncRepository,
} from "@/lib/plugins/repository";
import type { RepositoryCatalog } from "@/lib/plugins/schema";

const STATUS_KEY = "community_sync_status_v1";
const SYNC_TTL_MS = 12 * 60 * 60 * 1000;
const CONCURRENCY = 3;

export interface CommunitySyncStatus {
  running: boolean;
  total: number;
  done: number;
  failed: number;
  installed: number;
  startedAt: number | null;
  finishedAt: number | null;
  lastError: string | null;
}

interface SyncGlobal {
  running?: boolean;
  status?: CommunitySyncStatus;
}

const globalForSync = globalThis as unknown as { __cloudPeekCommunitySync?: SyncGlobal };
const syncGlobal: SyncGlobal = (globalForSync.__cloudPeekCommunitySync ??= {});
let lastAutoCheck = 0;

function idleStatus(): CommunitySyncStatus {
  return {
    running: false,
    total: 0,
    done: 0,
    failed: 0,
    installed: 0,
    startedAt: null,
    finishedAt: null,
    lastError: null,
  };
}

async function persistStatus(status: CommunitySyncStatus): Promise<void> {
  await setAppSetting(STATUS_KEY, JSON.stringify(status));
}

export async function getCommunitySyncStatus(): Promise<CommunitySyncStatus> {
  if (syncGlobal.status) return { ...syncGlobal.status };
  try {
    const raw = await getAppSetting(STATUS_KEY);
    if (!raw) return idleStatus();
    const parsed = JSON.parse(raw) as Partial<CommunitySyncStatus>;
    const status: CommunitySyncStatus = {
      ...idleStatus(),
      ...parsed,
      running: false,
      lastError:
        parsed.running && !parsed.lastError
          ? "The previous sync was interrupted by a server restart."
          : (parsed.lastError ?? null),
    };
    return status;
  } catch {
    return idleStatus();
  }
}

async function installedPluginNames(): Promise<Set<string>> {
  const installed = await listInstalledPlugins();
  const names = new Set<string>();
  for (const plugin of installed) {
    try {
      const manifest = JSON.parse(plugin.manifestJson) as { name?: unknown };
      if (typeof manifest.name === "string") names.add(manifest.name);
    } catch {
      // Ignore malformed manifests; they are surfaced elsewhere.
    }
  }
  return names;
}

/**
 * Installs every browser-compatible plugin in a catalogue, skipping plugins
 * that are already installed. Android `.cs3` entries are never downloaded.
 */
export async function installCompatiblePlugins(
  repositoryId: string,
  catalog: RepositoryCatalog,
  origin: string,
): Promise<number> {
  const compatible = catalog.plugins.filter(
    (plugin) => plugin.compatible && plugin.webManifestUrl,
  );
  if (compatible.length === 0) return 0;
  const installed = await installedPluginNames();
  let count = 0;
  for (const plugin of compatible) {
    if (installed.has(plugin.name)) continue;
    try {
      await installPluginFromRepository(repositoryId, plugin.key, origin);
      installed.add(plugin.name);
      count += 1;
    } catch (error) {
      console.warn(
        `[plugins] could not auto-install ${plugin.name} from ${plugin.repositoryUrl}: ${errorMessage(error)}`,
      );
    }
  }
  return count;
}

async function runSync(
  targets: RepositoryEntry[],
  origin: string,
  status: CommunitySyncStatus,
  autoInstall: boolean,
): Promise<void> {
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < targets.length) {
      const target = targets[cursor++];
      try {
        const synced = await syncRepository(target.url, origin);
        await updateRepository(target.id, {
          name: synced.repository.name,
          description: synced.repository.description ?? null,
          iconUrl: synced.repository.iconUrl ?? null,
          catalogJson: JSON.stringify(synced.catalog),
          syncError: null,
        });
        if (autoInstall) {
          status.installed += await installCompatiblePlugins(
            target.id,
            synced.catalog,
            origin,
          );
        }
      } catch (error) {
        status.failed += 1;
        status.lastError = `${target.url}: ${errorMessage(error)}`;
        await setRepositorySyncError(target.id, errorMessage(error)).catch(() => undefined);
      } finally {
        status.done += 1;
        if (status.done % 5 === 0 || status.done === status.total) {
          await persistStatus(status).catch(() => undefined);
        }
      }
    }
  }

  try {
    const workers = Array.from(
      { length: Math.min(CONCURRENCY, targets.length) },
      () => worker(),
    );
    await Promise.all(workers);
  } catch (error) {
    status.lastError = errorMessage(error);
  } finally {
    status.running = false;
    status.finishedAt = Date.now();
    syncGlobal.running = false;
    await persistStatus(status).catch(() => undefined);
    console.log(
      `[plugins] community sync finished: ${status.done}/${status.total} repositories, ${status.failed} failed, ${status.installed} web plugins installed`,
    );
  }
}

/**
 * Starts one background pass over the community repositories. The function
 * returns immediately; progress is exposed through getCommunitySyncStatus().
 */
async function beginCommunitySync(
  origin: string,
  options: { force?: boolean; autoInstall?: boolean } = {},
): Promise<CommunitySyncStatus> {
  if (syncGlobal.running && syncGlobal.status) return { ...syncGlobal.status };
  syncGlobal.running = true;

  try {
    const rows = await listRepositories();
    const now = Date.now();
    const targets = rows.filter((repository) => {
      if (repository.url === DEFAULT_REPOSITORY_URL) return false;
      if (options.force) return true;
      return (
        !repository.lastSyncedAt ||
        now - repository.lastSyncedAt > SYNC_TTL_MS ||
        repository.syncError !== null
      );
    });

    if (targets.length === 0) {
      const status = { ...(syncGlobal.status ?? (await getCommunitySyncStatus())), running: false };
      syncGlobal.running = false;
      syncGlobal.status = status;
      return { ...status };
    }

    const status: CommunitySyncStatus = {
      running: true,
      total: targets.length,
      done: 0,
      failed: 0,
      installed: 0,
      startedAt: now,
      finishedAt: null,
      lastError: null,
    };
    syncGlobal.status = status;
    await persistStatus(status);
    console.log(`[plugins] starting community sync for ${targets.length} repositories`);

    void runSync(targets, origin, status, options.autoInstall !== false).catch((error) => {
      syncGlobal.running = false;
      status.running = false;
      status.finishedAt = Date.now();
      status.lastError = errorMessage(error);
      void persistStatus(status).catch(() => undefined);
    });

    return { ...status };
  } catch (error) {
    syncGlobal.running = false;
    throw error;
  }
}

/** Called from the repositories API, at most once every five minutes. */
export async function maybeStartCommunitySync(origin: string): Promise<CommunitySyncStatus> {
  const current = await getCommunitySyncStatus();
  if (process.env.COMMUNITY_AUTO_SYNC === "false" || current.running) return current;
  if (Date.now() - lastAutoCheck < 5 * 60 * 1000) return current;
  lastAutoCheck = Date.now();
  return startCommunitySync(origin, { force: false });
}

let startInFlight: Promise<CommunitySyncStatus> | null = null;

/**
 * Serialises concurrent starts: a burst of API requests only launches one
 * background pass, even before the first database read has completed.
 */
export async function startCommunitySync(
  origin: string,
  options: { force?: boolean; autoInstall?: boolean } = {},
): Promise<CommunitySyncStatus> {
  if (syncGlobal.running && syncGlobal.status) return { ...syncGlobal.status };
  if (startInFlight) return startInFlight;
  startInFlight = beginCommunitySync(origin, options);
  try {
    return await startInFlight;
  } finally {
    startInFlight = null;
  }
}
