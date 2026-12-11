import { z } from "zod";
import {
  route,
  jsonResponse,
  assertSameOrigin,
  requireAdmin,
  parseJson,
  adminProtectionEnabled,
  requestOrigin,
} from "@/lib/api";
import {
  getInstalledPlugin,
  listInstalledPlugins,
  removeInstalledPlugin,
  setPluginEnabled,
} from "@/lib/db/queries";
import { installPluginFromRepository } from "@/lib/plugins/repository";
import { webPluginManifestSchema } from "@/lib/plugins/schema";
import { getProviderRegistry, invalidateProviderRegistry } from "@/lib/providers/registry";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return route(async () => {
    // Seed the bundled official plugin before listing (the provider registry
    // performs the one-time install when it is missing).
    const registry = await getProviderRegistry();
    const installed = await listInstalledPlugins(false);
    const plugins = installed.map((plugin) => {
      try {
        const manifest = webPluginManifestSchema.parse(JSON.parse(plugin.manifestJson));
        return {
          id: plugin.id,
          repositoryUrl: plugin.repositoryUrl,
          enabled: plugin.enabled,
          installedAt: plugin.installedAt,
          updatedAt: plugin.updatedAt,
          providerId: `plugin-${plugin.id}`,
          broken: false,
          error: registry.errors[plugin.id] ?? null,
          manifest: {
            id: manifest.id,
            name: manifest.name,
            version: manifest.version,
            author: manifest.author ?? null,
            description: manifest.description ?? null,
            language: manifest.language,
            types: manifest.types,
            icon: manifest.icon ?? null,
            homepage: manifest.homepage ?? null,
            domains: manifest.domains,
            entry: manifest.entry,
          },
        };
      } catch (error) {
        return {
          id: plugin.id,
          repositoryUrl: plugin.repositoryUrl,
          enabled: plugin.enabled,
          installedAt: plugin.installedAt,
          updatedAt: plugin.updatedAt,
          providerId: `plugin-${plugin.id}`,
          broken: true,
          error: error instanceof Error ? error.message : "Invalid manifest",
          manifest: null,
        };
      }
    });
    return jsonResponse({ plugins, adminProtected: adminProtectionEnabled() });
  });
}

const installSchema = z.object({
  repositoryId: z.string().min(1).max(100),
  pluginKey: z.string().min(1).max(100),
});

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const body = installSchema.parse(await parseJson(request));
    const result = await installPluginFromRepository(
      body.repositoryId,
      body.pluginKey,
      requestOrigin(request),
    );
    invalidateProviderRegistry();
    return jsonResponse(
      {
        ok: true,
        plugin: {
          id: result.manifest.id,
          name: result.manifest.name,
          version: result.manifest.version,
        },
      },
      201,
    );
  });
}

const patchSchema = z.object({
  id: z.string().min(1).max(100),
  enabled: z.boolean(),
});

export async function PATCH(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const body = patchSchema.parse(await parseJson(request));
    const plugin = await getInstalledPlugin(body.id);
    if (!plugin) throw new AppError("Plugin not installed", 404, "not_found");
    await setPluginEnabled(body.id, body.enabled);
    invalidateProviderRegistry();
    return jsonResponse({ ok: true, enabled: body.enabled });
  });
}

export async function DELETE(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!id) throw new AppError("Plugin id is required", 400, "invalid_request");
    const plugin = await getInstalledPlugin(id);
    if (!plugin) throw new AppError("Plugin not installed", 404, "not_found");
    await removeInstalledPlugin(id);
    invalidateProviderRegistry();
    return jsonResponse({ ok: true });
  });
}
