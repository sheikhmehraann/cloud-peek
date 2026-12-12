import "server-only";
import { addAddon, listAddons, setAddonEnabled, type AddonEntry } from "@/lib/db/queries";
import { fetchManifest } from "@/lib/addons/client";
import {
  DEFAULT_ADDONS,
  SUGGESTED_ADDONS,
  normalizeAddonUrl,
  parseStoredManifest,
  serializeManifest,
  type AddonManifest,
} from "@/lib/addons/schema";
import { errorMessage } from "@/lib/errors";

export interface InstalledAddon {
  id: string;
  url: string;
  enabled: boolean;
  createdAt: number;
  manifest: AddonManifest;
}

let seedPromise: Promise<{ added: number }> | null = null;

function manifestId(manifest: AddonManifest, url: string): string {
  // Manifest ids are unique per addon but can collide across forks; the URL is
  // the authoritative identity, so the stored row id derives from it.
  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {
    // Keep the raw value.
  }
  const base = `${host}-${manifest.id}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  return base.slice(0, 80).replace(/^-+|-+$/g, "") || "addon";
}

/** Insert the three default addons once, tolerating offline first starts. */
export async function ensureDefaultAddons(): Promise<{ added: number }> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const existing = await listAddons();
    const knownUrls = new Set(existing.map((addon) => addon.url));
    let added = 0;
    for (const entry of DEFAULT_ADDONS) {
      const { url } = normalizeAddonUrl(entry.url);
      if (knownUrls.has(url)) continue;
      try {
        const manifest = await fetchManifest(url);
        await addAddon({
          id: manifestId(manifest, url),
          url,
          manifestJson: serializeManifest(manifest),
        });
        knownUrls.add(url);
        added += 1;
      } catch (error) {
        console.warn(`[addons] could not install ${url}: ${errorMessage(error)}`);
      }
    }
    return { added };
  })().finally(() => {
    // Allow a later attempt when an offline start installed nothing.
    setTimeout(() => {
      seedPromise = null;
    }, 60_000).unref?.();
  });
  return seedPromise;
}

export async function listInstalledAddons(): Promise<InstalledAddon[]> {
  const rows = await listAddons();
  const addons: InstalledAddon[] = [];
  for (const row of rows) {
    const manifest = parseStoredManifest(row.manifestJson);
    if (!manifest) continue;
    addons.push({
      id: row.id,
      url: row.url,
      enabled: row.enabled,
      createdAt: row.createdAt,
      manifest,
    });
  }
  return addons;
}

export async function getEnabledAddons(): Promise<InstalledAddon[]> {
  const addons = await listInstalledAddons();
  return addons.filter((addon) => addon.enabled);
}

export async function refreshAddonManifest(row: AddonEntry): Promise<AddonManifest | null> {
  try {
    const manifest = await fetchManifest(row.url);
    return manifest;
  } catch {
    return null;
  }
}

export async function toggleAddon(id: string, enabled: boolean): Promise<void> {
  await setAddonEnabled(id, enabled);
}

export function suggestedAddonUrls(): string[] {
  return SUGGESTED_ADDONS.map((entry) => normalizeAddonUrl(entry.url).url);
}

export { normalizeAddonUrl };
