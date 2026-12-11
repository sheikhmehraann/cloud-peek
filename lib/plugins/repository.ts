import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { safeFetch } from "@/lib/net/ssrf";
import {
  cloudstreamPluginListSchema,
  cloudstreamRepositorySchema,
  classifyCloudstreamPlugin,
  formatZodError,
  normalizeRepositoryUrl,
  validateManifestInput,
  webPluginManifestSchema,
  type CatalogPlugin,
  type RepositoryCatalog,
  type WebPluginManifest,
} from "@/lib/plugins/schema";
export { normalizeRepositoryUrl } from "@/lib/plugins/schema";
import { compilePlugin } from "@/lib/plugins/sandbox";
import { ValidationError } from "@/lib/errors";
import { getRepository, saveInstalledPlugin } from "@/lib/db/queries";

const MAX_REPOSITORY_BYTES = 512 * 1024;
const MAX_PLUGIN_LIST_BYTES = 2 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_PLUGIN_CODE_BYTES = 1.5 * 1024 * 1024;

export interface LoadedRepository {
  repository: ReturnType<typeof cloudstreamRepositorySchema.parse>;
  baseUrl: string;
  catalog: RepositoryCatalog;
}

async function readLocalPublic(pathname: string, maxBytes: number): Promise<string> {
  const publicRoot = path.resolve(process.cwd(), "public");
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new ValidationError("Invalid repository path");
  }
  const filePath = path.resolve(publicRoot, `.${decoded}`);
  if (filePath !== publicRoot && !filePath.startsWith(publicRoot + path.sep)) {
    throw new ValidationError("Invalid repository path");
  }
  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat || !stat.isFile()) throw new ValidationError("Repository file was not found");
  if (stat.size > maxBytes) throw new ValidationError("Repository file is too large");
  return fs.readFile(filePath, "utf8");
}

async function readLimitedResponse(response: Response, maxBytes: number): Promise<string> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel();
    throw new Error("Response is too large");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Response is too large");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

async function fetchTextResource(
  rawUrl: string,
  origin: string,
  maxBytes: number,
): Promise<string> {
  const absolute = /^https?:\/\//i.test(rawUrl)
    ? new URL(rawUrl)
    : new URL(rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`, origin);

  const isLocalOrigin = absolute.origin === origin && absolute.pathname.startsWith("/repo/");
  if (rawUrl.startsWith("/repo/") || isLocalOrigin) {
    return readLocalPublic(absolute.pathname, maxBytes);
  }

  if (absolute.protocol !== "https:" && absolute.protocol !== "http:") {
    throw new ValidationError("Repository resources must use HTTP(S)");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const { response } = await safeFetch(
      absolute,
      {
        signal: controller.signal,
        headers: {
          accept: "application/json,text/plain;q=0.9,*/*;q=0.5",
          "user-agent": "CloudPeek/0.1 repository client",
        },
      },
      { maxRedirects: 3 },
    );
    if (!response.ok) {
      throw new ValidationError(`Repository request failed with HTTP ${response.status}`);
    }
    return await readLimitedResponse(response, maxBytes);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    if (controller.signal.aborted) throw new ValidationError("Repository request timed out");
    throw new ValidationError(
      `Could not fetch repository: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

function resolveResourceUrl(value: string, base: string): string {
  if (/^https?:\/\//i.test(value)) return new URL(value).toString();
  if (value.startsWith("//")) return `https:${value}`;
  return new URL(value, base).toString();
}

export async function syncRepository(rawUrl: string, origin: string): Promise<LoadedRepository> {
  const normalized = normalizeRepositoryUrl(rawUrl);
  const absoluteRepoUrl = new URL(normalized, origin).toString();
  const repositoryText = await fetchTextResource(normalized, origin, MAX_REPOSITORY_BYTES);

  let repositoryJson: unknown;
  try {
    repositoryJson = JSON.parse(repositoryText);
  } catch {
    throw new ValidationError("Repository manifest is not valid JSON");
  }

  const parsed = cloudstreamRepositorySchema.safeParse(repositoryJson);
  if (!parsed.success) {
    throw new ValidationError(`Invalid CloudStream repository: ${formatZodError(parsed.error)}`);
  }
  const repository = parsed.data;

  const warnings: string[] = [];
  const pluginEntries: CatalogPlugin[] = [];

  const listUrls = repository.pluginLists.map((listUrl) =>
    resolveResourceUrl(listUrl, absoluteRepoUrl),
  );

  const listResults = await Promise.allSettled(
    listUrls.map(async (listUrl) => {
      const listText = await fetchTextResource(listUrl, origin, MAX_PLUGIN_LIST_BYTES);
      let json: unknown;
      try {
        json = JSON.parse(listText);
      } catch {
        throw new Error(`${listUrl} is not valid JSON`);
      }
      const listParsed = cloudstreamPluginListSchema.safeParse(json);
      if (!listParsed.success) {
        throw new Error(`${listUrl}: ${formatZodError(listParsed.error)}`);
      }
      return listParsed.data.map((plugin) =>
        classifyCloudstreamPlugin(plugin, listUrl, normalized),
      );
    }),
  );

  for (const result of listResults) {
    if (result.status === "fulfilled") {
      pluginEntries.push(...result.value);
    } else {
      warnings.push(
        result.reason instanceof Error ? result.reason.message : String(result.reason),
      );
    }
  }

  if (pluginEntries.length === 0 && warnings.length > 0) {
    throw new ValidationError(`No plugin lists could be loaded: ${warnings.join("; ")}`);
  }

  const seen = new Set<string>();
  const uniquePlugins = pluginEntries.filter((plugin) => {
    const key = `${plugin.internalName}:${plugin.webManifestUrl ?? plugin.artifactUrl ?? plugin.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    repository,
    baseUrl: absoluteRepoUrl,
    catalog: {
      repositoryName: repository.name,
      repositoryDescription: repository.description ?? null,
      repositoryIconUrl: repository.iconUrl ?? null,
      manifestVersion: repository.manifestVersion ?? null,
      plugins: uniquePlugins.slice(0, 500),
      warnings,
      syncedAt: Date.now(),
    },
  };
}

function isSameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

function hashMatches(code: string, expected: string): boolean {
  const normalized = expected.replace(/^sha256-/i, "").toLowerCase();
  return createHash("sha256").update(code, "utf8").digest("hex") === normalized;
}

export interface LoadedWebPlugin {
  manifest: WebPluginManifest;
  code: string;
  manifestUrl: string;
}

export async function loadWebPlugin(
  rawManifestUrl: string,
  origin: string,
): Promise<LoadedWebPlugin> {
  const manifestUrl = resolveResourceUrl(rawManifestUrl, origin);
  const manifestText = await fetchTextResource(manifestUrl, origin, MAX_MANIFEST_BYTES);

  let json: unknown;
  try {
    json = JSON.parse(manifestText);
  } catch {
    throw new ValidationError("Web plugin manifest is not valid JSON");
  }
  const parsed = webPluginManifestSchema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError(`Invalid web plugin manifest: ${formatZodError(parsed.error)}`);
  }
  const manifest = parsed.data;

  const entryUrl = resolveResourceUrl(manifest.entry, manifestUrl);
  if (!isSameOrigin(entryUrl, manifestUrl)) {
    throw new ValidationError("The plugin entry file must be hosted on the same origin as its manifest");
  }

  const code = await fetchTextResource(entryUrl, origin, MAX_PLUGIN_CODE_BYTES);
  if (Buffer.byteLength(code, "utf8") > MAX_PLUGIN_CODE_BYTES) {
    throw new ValidationError("Plugin code is too large");
  }
  if (manifest.sha256 && !hashMatches(code, manifest.sha256)) {
    throw new ValidationError("Plugin SHA-256 checksum does not match its manifest");
  }

  // Compile now so a broken plugin cannot be marked as installed.
  compilePlugin(code, manifest);

  return { manifest, code, manifestUrl };
}

export function parseStoredCatalog(raw: string | null): RepositoryCatalog | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RepositoryCatalog;
    if (!parsed || !Array.isArray(parsed.plugins)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function rebaseOfficialUrl(value: string, origin: string, repositoryUrl: string): string {
  if (!repositoryUrl.startsWith("/")) return value;
  try {
    const parsed = new URL(value);
    return new URL(parsed.pathname, origin).toString();
  } catch {
    return value;
  }
}

export async function installPluginFromRepository(
  repositoryId: string,
  pluginKey: string,
  origin: string,
): Promise<{ manifest: WebPluginManifest; updated: boolean }> {
  const repo = await getRepository(repositoryId);
  if (!repo) throw new ValidationError("Repository not found");
  const catalog = parseStoredCatalog(repo.catalogJson);
  if (!catalog) {
    throw new ValidationError("Sync this repository before installing plugins");
  }
  const plugin = catalog.plugins.find((entry) => entry.key === pluginKey);
  if (!plugin) throw new ValidationError("Plugin is not present in this repository catalog");
  if (!plugin.compatible || !plugin.webManifestUrl) {
    throw new ValidationError(
      plugin.incompatibilityReason ?? "This plugin is not compatible with Cloud Peek",
    );
  }

  const manifestUrl = rebaseOfficialUrl(plugin.webManifestUrl, origin, repo.url);
  const loaded = await loadWebPlugin(manifestUrl, origin);

  const existing = await getRepository(repo.id);
  if (!existing) throw new ValidationError("Repository was removed during installation");

  await saveInstalledPlugin({
    id: loaded.manifest.id,
    repositoryUrl: repo.url,
    manifestJson: JSON.stringify(loaded.manifest),
    code: loaded.code,
  });

  return { manifest: loaded.manifest, updated: true };
}

export function assertManifestIsWebPlugin(raw: unknown): WebPluginManifest {
  return validateManifestInput(raw);
}
