import { z } from "zod";
import {
  route,
  jsonResponse,
  assertSameOrigin,
  requireAdmin,
  parseJson,
  adminProtectionEnabled,
} from "@/lib/api";
import {
  addAddon,
  getAddon,
  removeAddon,
  updateAddonManifest,
} from "@/lib/db/queries";
import { fetchManifest, clearAddonCaches } from "@/lib/addons/client";
import {
  addonHasResource,
  normalizeAddonUrl,
  parseStoredManifest,
  serializeManifest,
  SUGGESTED_ADDONS,
} from "@/lib/addons/schema";
import { ensureDefaultAddons, listInstalledAddons, toggleAddon } from "@/lib/addons/registry";
import { invalidateProviderRegistry } from "@/lib/providers/registry";
import { AppError, errorMessage } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function present(addon: Awaited<ReturnType<typeof listInstalledAddons>>[number]) {
  const { manifest } = addon;
  return {
    id: addon.id,
    url: addon.url,
    enabled: addon.enabled,
    createdAt: addon.createdAt,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description ?? null,
    logo: manifest.logo ?? null,
    types: manifest.types,
    catalogs: manifest.catalogs.map((catalog) => ({
      type: catalog.type,
      id: catalog.id,
      name: catalog.name ?? catalog.id,
    })),
    capabilities: {
      catalog: addonHasResource(manifest, "catalog"),
      meta: addonHasResource(manifest, "meta"),
      stream: addonHasResource(manifest, "stream"),
      subtitles: addonHasResource(manifest, "subtitles"),
    },
    p2p: manifest.behaviorHints?.p2p === true || addonHasResource(manifest, "stream"),
  };
}

export async function GET() {
  return route(async () => {
    await ensureDefaultAddons();
    const addons = await listInstalledAddons();
    return jsonResponse({
      addons: addons.map(present),
      adminProtected: adminProtectionEnabled(),
      suggested: SUGGESTED_ADDONS,
      torrentEngine: process.env.TORRENT_DISABLE === "true" ? "disabled" : "enabled",
    });
  });
}

const installSchema = z.object({
  url: z.string().trim().min(4).max(2048),
});

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const body = installSchema.parse(await parseJson(request));
    const { url } = normalizeAddonUrl(body.url);

    let manifest;
    try {
      manifest = await fetchManifest(url);
    } catch (error) {
      throw new AppError(
        `Could not read that addon manifest: ${errorMessage(error)}`,
        400,
        "invalid_addon",
      );
    }

    const id = `${new URL(url).hostname}-${manifest.id}`
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .slice(0, 80)
      .replace(/^-+|-+$/g, "");

    const existing = await getAddon(id);
    if (existing) {
      await updateAddonManifest(id, serializeManifest(manifest));
      await toggleAddon(id, true);
    } else {
      await addAddon({ id, url, manifestJson: serializeManifest(manifest) });
    }
    clearAddonCaches();
    invalidateProviderRegistry();
    return jsonResponse(
      { ok: true, addon: { id, url, name: manifest.name } },
      existing ? 200 : 201,
    );
  });
}

const patchSchema = z.object({
  id: z.string().min(1).max(120),
  enabled: z.boolean(),
});

export async function PATCH(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const body = patchSchema.parse(await parseJson(request));
    const addon = await getAddon(body.id);
    if (!addon) throw new AppError("Addon not installed", 404, "not_found");
    await toggleAddon(body.id, body.enabled);
    invalidateProviderRegistry();
    return jsonResponse({ ok: true, enabled: body.enabled });
  });
}

export async function DELETE(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!id) throw new AppError("Addon id is required", 400, "invalid_request");
    const addon = await getAddon(id);
    if (!addon) throw new AppError("Addon not installed", 404, "not_found");
    const manifest = parseStoredManifest(addon.manifestJson);
    if (manifest && addonHasResource(manifest, "catalog") && addonHasResource(manifest, "meta")) {
      // Removing the last catalogue addon would leave the app with no search.
      const remaining = (await listInstalledAddons()).filter((entry) => entry.id !== id);
      const hasCatalog = remaining.some(
        (entry) =>
          entry.enabled &&
          addonHasResource(entry.manifest, "catalog") &&
          addonHasResource(entry.manifest, "meta"),
      );
      if (!hasCatalog) {
        throw new AppError(
          "Install another catalogue addon before removing the last one",
          400,
          "last_catalogue",
        );
      }
    }
    await removeAddon(id);
    clearAddonCaches();
    invalidateProviderRegistry();
    return jsonResponse({ ok: true });
  });
}
