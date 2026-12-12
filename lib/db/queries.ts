import "server-only";
import { getDb, newId, toNumber } from "@/lib/db/index";
import type { MediaType } from "@/lib/providers/types";

export interface HistoryRow {
  id: string;
  profile_id: string;
  media_key: string;
  title: string;
  type: string;
  poster: string | null;
  provider_id: string | null;
  provider_name: string | null;
  season: number | string;
  episode: number | string;
  episode_title: string | null;
  position: number | string;
  duration: number | string;
  completed: number | string;
  updated_at: number | string;
}

export interface HistoryEntry {
  id: string;
  mediaKey: string;
  title: string;
  type: MediaType;
  poster: string | null;
  providerId: string | null;
  providerName: string | null;
  season: number;
  episode: number;
  episodeTitle: string | null;
  position: number;
  duration: number;
  completed: boolean;
  updatedAt: number;
}

export interface HistoryInput {
  mediaKey: string;
  title: string;
  type: MediaType;
  poster?: string | null;
  providerId?: string | null;
  providerName?: string | null;
  season?: number | null;
  episode?: number | null;
  episodeTitle?: string | null;
  position: number;
  duration: number;
  completed: boolean;
}

function mapHistory(row: HistoryRow): HistoryEntry {
  return {
    id: row.id,
    mediaKey: row.media_key,
    title: row.title,
    type: row.type === "series" ? "series" : "movie",
    poster: row.poster,
    providerId: row.provider_id,
    providerName: row.provider_name,
    season: toNumber(row.season),
    episode: toNumber(row.episode),
    episodeTitle: row.episode_title,
    position: Math.max(0, toNumber(row.position)),
    duration: Math.max(0, toNumber(row.duration)),
    completed: toNumber(row.completed) === 1,
    updatedAt: toNumber(row.updated_at),
  };
}

export async function ensureProfile(profileId: string): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO profiles (id, created_at) VALUES (?, ?)
     ON CONFLICT (id) DO NOTHING`,
    [profileId, Date.now()],
  );
}

export async function upsertHistory(profileId: string, input: HistoryInput): Promise<void> {
  const db = await getDb();
  await ensureProfile(profileId);
  const season = input.season ?? 0;
  const episode = input.episode ?? 0;
  await db.run(
    `INSERT INTO history
      (id, profile_id, media_key, title, type, poster, provider_id, provider_name,
       season, episode, episode_title, position, duration, completed, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (profile_id, media_key, season, episode) DO UPDATE SET
       title = excluded.title,
       type = excluded.type,
       poster = excluded.poster,
       provider_id = excluded.provider_id,
       provider_name = excluded.provider_name,
       episode_title = excluded.episode_title,
       position = excluded.position,
       duration = excluded.duration,
       completed = excluded.completed,
       updated_at = excluded.updated_at`,
    [
      newId(),
      profileId,
      input.mediaKey,
      input.title.slice(0, 300),
      input.type,
      input.poster ?? null,
      input.providerId ?? null,
      input.providerName ?? null,
      season,
      episode,
      input.episodeTitle?.slice(0, 300) ?? null,
      Math.max(0, input.position),
      Math.max(0, input.duration),
      input.completed ? 1 : 0,
      Date.now(),
    ],
  );
}

export async function listHistory(profileId: string, limit = 100): Promise<HistoryEntry[]> {
  const db = await getDb();
  const rows = await db.all<HistoryRow>(
    `SELECT * FROM history WHERE profile_id = ? ORDER BY updated_at DESC LIMIT ?`,
    [profileId, Math.min(300, Math.max(1, limit))],
  );
  return rows.map(mapHistory);
}

export async function getProgress(
  profileId: string,
  mediaKey: string,
  season: number,
  episode: number,
): Promise<HistoryEntry | null> {
  const db = await getDb();
  const row = await db.get<HistoryRow>(
    `SELECT * FROM history
     WHERE profile_id = ? AND media_key = ? AND season = ? AND episode = ?`,
    [profileId, mediaKey, season, episode],
  );
  return row ? mapHistory(row) : null;
}

export async function continueWatching(profileId: string, limit = 20): Promise<HistoryEntry[]> {
  const entries = await listHistory(profileId, 250);
  const seen = new Set<string>();
  const result: HistoryEntry[] = [];

  for (const entry of entries) {
    if (seen.has(entry.mediaKey)) continue;
    if (entry.completed) continue;
    if (entry.position < 10) continue;
    if (entry.duration > 0 && entry.position / entry.duration >= 0.95) continue;
    seen.add(entry.mediaKey);
    result.push(entry);
    if (result.length >= limit) break;
  }
  return result;
}

export async function deleteHistoryEntry(
  profileId: string,
  mediaKey: string,
  season: number,
  episode: number,
): Promise<void> {
  const db = await getDb();
  await db.run(
    `DELETE FROM history WHERE profile_id = ? AND media_key = ? AND season = ? AND episode = ?`,
    [profileId, mediaKey, season, episode],
  );
}

export async function clearHistory(profileId: string): Promise<void> {
  const db = await getDb();
  await db.run(`DELETE FROM history WHERE profile_id = ?`, [profileId]);
}

export interface FavoriteRow {
  id: string;
  profile_id: string;
  media_key: string;
  title: string;
  type: string;
  poster: string | null;
  provider_id: string | null;
  provider_name: string | null;
  year: number | string | null;
  created_at: number | string;
}

export interface FavoriteEntry {
  id: string;
  mediaKey: string;
  title: string;
  type: MediaType;
  poster: string | null;
  providerId: string | null;
  providerName: string | null;
  year: number | null;
  createdAt: number;
}

function mapFavorite(row: FavoriteRow): FavoriteEntry {
  const year = row.year === null ? null : toNumber(row.year);
  return {
    id: row.id,
    mediaKey: row.media_key,
    title: row.title,
    type: row.type === "series" ? "series" : "movie",
    poster: row.poster,
    providerId: row.provider_id,
    providerName: row.provider_name,
    year: year && year > 0 ? year : null,
    createdAt: toNumber(row.created_at),
  };
}

export async function listFavorites(profileId: string): Promise<FavoriteEntry[]> {
  const db = await getDb();
  const rows = await db.all<FavoriteRow>(
    `SELECT * FROM favorites WHERE profile_id = ? ORDER BY created_at DESC`,
    [profileId],
  );
  return rows.map(mapFavorite);
}

export async function addFavorite(
  profileId: string,
  input: Omit<FavoriteEntry, "id" | "createdAt">,
): Promise<void> {
  const db = await getDb();
  await ensureProfile(profileId);
  await db.run(
    `INSERT INTO favorites
      (id, profile_id, media_key, title, type, poster, provider_id, provider_name, year, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (profile_id, media_key) DO UPDATE SET
       title = excluded.title,
       poster = excluded.poster,
       provider_id = excluded.provider_id,
       provider_name = excluded.provider_name,
       year = excluded.year`,
    [
      newId(),
      profileId,
      input.mediaKey,
      input.title.slice(0, 300),
      input.type,
      input.poster ?? null,
      input.providerId ?? null,
      input.providerName ?? null,
      input.year ?? null,
      Date.now(),
    ],
  );
}

export async function removeFavorite(profileId: string, mediaKey: string): Promise<void> {
  const db = await getDb();
  await db.run(`DELETE FROM favorites WHERE profile_id = ? AND media_key = ?`, [profileId, mediaKey]);
}

export async function clearFavorites(profileId: string): Promise<void> {
  const db = await getDb();
  await db.run(`DELETE FROM favorites WHERE profile_id = ?`, [profileId]);
}

export async function resetProfile(profileId: string): Promise<void> {
  const db = await getDb();
  await db.run(`DELETE FROM history WHERE profile_id = ?`, [profileId]);
  await db.run(`DELETE FROM favorites WHERE profile_id = ?`, [profileId]);
  await db.run(`DELETE FROM profiles WHERE id = ?`, [profileId]);
}

export async function getAppSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.get<{ value: string }>(`SELECT value FROM app_settings WHERE key = ?`, [key]);
  return row?.value ?? null;
}

export async function setAppSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

export async function getDisabledProviderIds(): Promise<string[]> {
  const raw = await getAppSetting("disabled_providers");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string");
  } catch {
    return [];
  }
}

export async function setProviderEnabled(providerId: string, enabled: boolean): Promise<void> {
  const disabled = new Set(await getDisabledProviderIds());
  if (enabled) disabled.delete(providerId);
  else disabled.add(providerId);
  await setAppSetting("disabled_providers", JSON.stringify([...disabled]));
}

export interface RepositoryRow {
  id: string;
  url: string;
  name: string | null;
  description: string | null;
  icon_url: string | null;
  catalog_json: string | null;
  sync_error: string | null;
  last_synced_at: number | string | null;
  created_at: number | string;
}

export interface RepositoryEntry {
  id: string;
  url: string;
  name: string | null;
  description: string | null;
  iconUrl: string | null;
  catalogJson: string | null;
  syncError: string | null;
  lastSyncedAt: number | null;
  createdAt: number;
}

function mapRepository(row: RepositoryRow): RepositoryEntry {
  return {
    id: row.id,
    url: row.url,
    name: row.name,
    description: row.description,
    iconUrl: row.icon_url,
    catalogJson: row.catalog_json,
    syncError: row.sync_error,
    lastSyncedAt: row.last_synced_at === null ? null : toNumber(row.last_synced_at),
    createdAt: toNumber(row.created_at),
  };
}

export async function listRepositories(): Promise<RepositoryEntry[]> {
  const db = await getDb();
  const rows = await db.all<RepositoryRow>(`SELECT * FROM repositories ORDER BY created_at ASC`);
  return rows.map(mapRepository);
}

export async function getRepository(id: string): Promise<RepositoryEntry | null> {
  const db = await getDb();
  const row = await db.get<RepositoryRow>(`SELECT * FROM repositories WHERE id = ?`, [id]);
  return row ? mapRepository(row) : null;
}

export async function addRepository(input: {
  url: string;
  name?: string | null;
  description?: string | null;
  iconUrl?: string | null;
  catalogJson?: string | null;
}): Promise<string> {
  const db = await getDb();
  const existing = await db.get<{ id: string }>(`SELECT id FROM repositories WHERE url = ?`, [
    input.url,
  ]);
  if (existing) {
    if (input.catalogJson === undefined) {
      // Seeding only fills in display metadata and must never wipe a synced catalogue.
      await db.run(
        `UPDATE repositories SET
           name = COALESCE(?, name),
           description = COALESCE(?, description),
           icon_url = COALESCE(?, icon_url)
         WHERE url = ?`,
        [
          input.name ?? null,
          input.description ?? null,
          input.iconUrl ?? null,
          input.url,
        ],
      );
      return existing.id;
    }
    await db.run(
      `UPDATE repositories SET name = ?, description = ?, icon_url = ?, catalog_json = ?, last_synced_at = ?, sync_error = NULL
       WHERE url = ?`,
      [
        input.name ?? null,
        input.description ?? null,
        input.iconUrl ?? null,
        input.catalogJson,
        Date.now(),
        input.url,
      ],
    );
    return existing.id;
  }
  const id = newId();
  await db.run(
    `INSERT INTO repositories (id, url, name, description, icon_url, catalog_json, last_synced_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.url,
      input.name ?? null,
      input.description ?? null,
      input.iconUrl ?? null,
      input.catalogJson ?? null,
      input.catalogJson ? Date.now() : null,
      Date.now(),
    ],
  );
  return id;
}

export async function updateRepository(
  id: string,
  input: {
    name?: string | null;
    description?: string | null;
    iconUrl?: string | null;
    catalogJson: string;
    syncError?: string | null;
  },
): Promise<void> {
  const db = await getDb();
  await db.run(
    `UPDATE repositories SET name = ?, description = ?, icon_url = ?, catalog_json = ?, last_synced_at = ?, sync_error = ?
     WHERE id = ?`,
    [
      input.name ?? null,
      input.description ?? null,
      input.iconUrl ?? null,
      input.catalogJson,
      Date.now(),
      input.syncError?.slice(0, 1000) ?? null,
      id,
    ],
  );
}

export async function setRepositorySyncError(id: string, error: string | null): Promise<void> {
  const db = await getDb();
  await db.run(`UPDATE repositories SET sync_error = ? WHERE id = ?`, [
    error?.slice(0, 1000) ?? null,
    id,
  ]);
}

export async function removeRepository(id: string): Promise<void> {
  const db = await getDb();
  await db.run(`DELETE FROM repositories WHERE id = ? AND url <> ?`, [
    id,
    "/repo/repository.json",
  ]);
}

export interface AddonRow {
  id: string;
  url: string;
  manifest_json: string;
  enabled: number | string;
  created_at: number | string;
}

export interface AddonEntry {
  id: string;
  url: string;
  manifestJson: string;
  enabled: boolean;
  createdAt: number;
}

function mapAddon(row: AddonRow): AddonEntry {
  return {
    id: row.id,
    url: row.url,
    manifestJson: row.manifest_json,
    enabled: toNumber(row.enabled) === 1,
    createdAt: toNumber(row.created_at),
  };
}

export async function listAddons(): Promise<AddonEntry[]> {
  const db = await getDb();
  const rows = await db.all<AddonRow>(`SELECT * FROM addons ORDER BY created_at ASC`);
  return rows.map(mapAddon);
}

export async function getAddon(id: string): Promise<AddonEntry | null> {
  const db = await getDb();
  const row = await db.get<AddonRow>(`SELECT * FROM addons WHERE id = ?`, [id]);
  return row ? mapAddon(row) : null;
}

export async function getAddonByUrl(url: string): Promise<AddonEntry | null> {
  const db = await getDb();
  const row = await db.get<AddonRow>(`SELECT * FROM addons WHERE url = ?`, [url]);
  return row ? mapAddon(row) : null;
}

export async function addAddon(input: {
  id: string;
  url: string;
  manifestJson: string;
}): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO addons (id, url, manifest_json, enabled, created_at)
     VALUES (?, ?, ?, 1, ?)
     ON CONFLICT (id) DO UPDATE SET url = excluded.url, manifest_json = excluded.manifest_json`,
    [input.id, input.url, input.manifestJson, Date.now()],
  );
}

export async function updateAddonManifest(id: string, manifestJson: string): Promise<void> {
  const db = await getDb();
  await db.run(`UPDATE addons SET manifest_json = ? WHERE id = ?`, [manifestJson, id]);
}

export async function setAddonEnabled(id: string, enabled: boolean): Promise<void> {
  const db = await getDb();
  await db.run(`UPDATE addons SET enabled = ? WHERE id = ?`, [enabled ? 1 : 0, id]);
}

export async function removeAddon(id: string): Promise<void> {
  const db = await getDb();
  await db.run(`DELETE FROM addons WHERE id = ?`, [id]);
}

export interface PluginRow {
  id: string;
  repository_url: string | null;
  manifest_json: string;
  code: string;
  enabled: number | string;
  installed_at: number | string;
  updated_at: number | string;
}

export interface InstalledPlugin {
  id: string;
  repositoryUrl: string | null;
  manifestJson: string;
  code: string;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
}

function mapPlugin(row: PluginRow): InstalledPlugin {
  return {
    id: row.id,
    repositoryUrl: row.repository_url,
    manifestJson: row.manifest_json,
    code: row.code,
    enabled: toNumber(row.enabled) === 1,
    installedAt: toNumber(row.installed_at),
    updatedAt: toNumber(row.updated_at),
  };
}

export async function listInstalledPlugins(includeCode = false): Promise<InstalledPlugin[]> {
  const db = await getDb();
  const rows = await db.all<PluginRow>(`SELECT * FROM plugins ORDER BY installed_at ASC`);
  return rows.map((row) => {
    const plugin = mapPlugin(row);
    if (!includeCode) plugin.code = "";
    return plugin;
  });
}

export async function getInstalledPlugin(id: string): Promise<InstalledPlugin | null> {
  const db = await getDb();
  const row = await db.get<PluginRow>(`SELECT * FROM plugins WHERE id = ?`, [id]);
  return row ? mapPlugin(row) : null;
}

export async function saveInstalledPlugin(input: {
  id: string;
  repositoryUrl: string | null;
  manifestJson: string;
  code: string;
}): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO plugins (id, repository_url, manifest_json, code, enabled, installed_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       repository_url = excluded.repository_url,
       manifest_json = excluded.manifest_json,
       code = excluded.code,
       updated_at = excluded.updated_at`,
    [input.id, input.repositoryUrl, input.manifestJson, input.code, Date.now(), Date.now()],
  );
}

export async function setPluginEnabled(id: string, enabled: boolean): Promise<void> {
  const db = await getDb();
  await db.run(`UPDATE plugins SET enabled = ?, updated_at = ? WHERE id = ?`, [
    enabled ? 1 : 0,
    Date.now(),
    id,
  ]);
}

export async function removeInstalledPlugin(id: string): Promise<void> {
  const db = await getDb();
  await db.run(`DELETE FROM plugins WHERE id = ?`, [id]);
}
