import { z } from "zod";
import { createHash } from "node:crypto";
import { ValidationError } from "@/lib/errors";

export const mediaTypeSchema = z.enum(["movie", "series"]);

function httpUrlSchema(max = 4096) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((value) => {
      try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
      } catch {
        return false;
      }
    }, "Must be an absolute HTTP(S) URL");
}

const hostnameSchema = z
  .string()
  .trim()
  .max(253)
  .refine(
    (value) =>
      /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value),
    "Must be a valid domain (wildcards like *.example.com are allowed)",
  );

export const webPluginManifestSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/, "Use lowercase letters, numbers and dashes"),
  name: z.string().trim().min(1).max(120),
  version: z.union([z.string().trim().min(1).max(32), z.number()]).transform(String),
  apiVersion: z.literal(1),
  description: z.string().trim().max(4000).optional(),
  author: z.string().trim().max(300).optional(),
  language: z.string().trim().min(2).max(20).default("en"),
  types: z.array(mediaTypeSchema).min(1).max(2),
  icon: z.string().trim().max(2048).optional(),
  homepage: z.string().trim().max(2048).optional(),
  entry: z.string().trim().min(1).max(512),
  domains: z.array(hostnameSchema).min(1).max(20),
  sha256: z
    .string()
    .trim()
    .regex(/^(?:sha256-)?[a-f0-9]{64}$/i)
    .optional(),
});
export type WebPluginManifest = z.infer<typeof webPluginManifestSchema>;

export const cloudstreamRepositorySchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(4000).optional().nullable(),
    manifestVersion: z.number().int().positive().optional(),
    iconUrl: z.string().trim().max(2048).optional().nullable(),
    pluginLists: z.array(z.string().trim().min(1).max(4096)).min(1).max(10),
  })
  .passthrough();
export type CloudstreamRepository = z.infer<typeof cloudstreamRepositorySchema>;

export const cloudstreamSitePluginSchema = z
  .object({
    // Current CloudStream indexes often omit a display name and only publish
    // internalName, so the name is derived when absent.
    name: z.string().trim().min(1).max(200).optional(),
    internalName: z.string().trim().max(200).optional(),
    version: z.union([z.string(), z.number()]).optional(),
    apiVersion: z.union([z.string(), z.number()]).optional(),
    url: z.string().trim().max(4096).optional(),
    jarUrl: z.string().trim().max(4096).optional(),
    fileUrl: z.string().trim().max(4096).optional(),
    apkUrl: z.string().trim().max(4096).optional(),
    webUrl: z.string().trim().max(4096).optional(),
    status: z.union([z.string(), z.number()]).optional(),
    authors: z.array(z.string()).optional(),
    description: z.string().max(4000).optional().nullable(),
    repositoryUrl: z.string().max(4096).optional().nullable(),
    tvTypes: z.array(z.string()).optional().nullable(),
    language: z.string().max(30).optional().nullable(),
    iconUrl: z.string().max(2048).optional().nullable(),
    fileSize: z.union([z.string(), z.number()]).optional().nullable(),
    fileHash: z.string().max(200).optional().nullable(),
    runtime: z.string().optional(),
  })
  .passthrough();
export type CloudstreamSitePlugin = z.infer<typeof cloudstreamSitePluginSchema>;

export const cloudstreamPluginListSchema = z.array(cloudstreamSitePluginSchema).max(5000);

export interface CatalogPlugin {
  key: string;
  name: string;
  internalName: string;
  version: string;
  description: string | null;
  authors: string[];
  language: string | null;
  iconUrl: string | null;
  types: Array<"movie" | "series">;
  status: "ok" | "down" | "slow" | "beta";
  compatible: boolean;
  incompatibilityReason: string | null;
  webManifestUrl: string | null;
  artifactUrl: string | null;
  repositoryUrl: string;
}

export interface RepositoryCatalog {
  repositoryName: string;
  repositoryDescription: string | null;
  repositoryIconUrl: string | null;
  manifestVersion: number | null;
  plugins: CatalogPlugin[];
  warnings: string[];
  syncedAt: number;
}

function resolveHttpUrl(value: string, base?: string): string | null {
  try {
    if (/^https?:\/\//i.test(value)) return new URL(value).toString();
    if (value.startsWith("//")) return new URL(`https:${value}`).toString();
    if (base) return new URL(value, base).toString();
    return null;
  } catch {
    return null;
  }
}

function mapTypes(tvTypes: string[] | null | undefined): Array<"movie" | "series"> {
  const types = new Set<"movie" | "series">();
  for (const type of tvTypes ?? []) {
    const normalized = type.toLowerCase();
    if (normalized === "movie") types.add("movie");
    else if (["tvseries", "anime", "ova", "cartoon", "documentary", "live"].includes(normalized)) {
      types.add("series");
    }
  }
  if (types.size === 0) {
    types.add("movie");
    types.add("series");
  }
  return (["movie", "series"] as const).filter((type) => types.has(type));
}

function statusFrom(value: string | number | undefined): CatalogPlugin["status"] {
  const status = Number(value);
  if (status === 0) return "down";
  if (status === 2) return "slow";
  if (status === 3) return "beta";
  return "ok";
}

export function classifyCloudstreamPlugin(
  plugin: CloudstreamSitePlugin,
  pluginListUrl: string,
  repositoryUrl: string,
): CatalogPlugin {
  const displayName =
    plugin.name?.trim() || plugin.internalName?.trim() || "Unnamed extension";
  const artifact = plugin.url ?? plugin.jarUrl ?? plugin.fileUrl ?? plugin.apkUrl;
  const artifactUrl = artifact ? resolveHttpUrl(artifact, pluginListUrl) : null;
  const declaredWebUrl = plugin.webUrl ? resolveHttpUrl(plugin.webUrl, pluginListUrl) : null;
  const looksLikeWebManifest =
    !!artifactUrl && /\.webplugin\.json(?:$|[?#])/i.test(artifactUrl);

  const webManifestUrl =
    declaredWebUrl && /\.webplugin\.json(?:$|[?#])/i.test(declaredWebUrl)
      ? declaredWebUrl
      : looksLikeWebManifest
        ? artifactUrl
        : null;

  let compatible = false;
  let incompatibilityReason: string | null = null;

  if (webManifestUrl) {
    compatible = true;
  } else if (artifactUrl && /\.(?:cs3|jar|zip|apk)(?:$|[?#])/i.test(artifactUrl)) {
    incompatibilityReason =
      "Android/JVM CloudStream extension. It relies on Android classes and a DEX class loader, so it cannot run in a browser.";
  } else if (!artifactUrl) {
    incompatibilityReason = "This entry has no downloadable plugin URL.";
  } else {
    incompatibilityReason =
      "Not a Cloud Peek web plugin manifest (.webplugin.json). Compatible repositories can expose a webUrl field.";
  }

  const seed =
    plugin.internalName?.trim() ||
    plugin.name?.trim() ||
    webManifestUrl ||
    artifactUrl ||
    `${repositoryUrl}:${displayName}`;
  const key = createHash("sha256").update(seed).digest("hex").slice(0, 20);

  return {
    key,
    name: displayName,
    internalName: plugin.internalName?.trim() || displayName,
    version: plugin.version === undefined ? "0" : String(plugin.version),
    description: plugin.description?.trim() || null,
    authors: plugin.authors ?? [],
    language: plugin.language?.trim() || null,
    iconUrl: plugin.iconUrl?.trim() || null,
    types: mapTypes(plugin.tvTypes),
    status: statusFrom(plugin.status),
    compatible,
    incompatibilityReason,
    webManifestUrl,
    artifactUrl,
    repositoryUrl,
  };
}

const REPOSITORY_SHORTCODES: Record<string, string> = {
  "864": "https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/builds/repo.json",
  phisher:
    "https://raw.githubusercontent.com/phisher98/cloudstream-extensions-phisher/builds/repo.json",
  mega: "https://raw.githubusercontent.com/self-similarity/MegaRepo/builds/repo.json",
  megarepo: "https://raw.githubusercontent.com/self-similarity/MegaRepo/builds/repo.json",
  aniyomi:
    "https://raw.githubusercontent.com/CranberrySoup/AniyomiCompatExtension/master/repo.json",
  aniyomicompat:
    "https://raw.githubusercontent.com/CranberrySoup/AniyomiCompatExtension/master/repo.json",
  csx: "https://raw.githubusercontent.com/SaurabhKaperwan/CSX/builds/CS.json",
  desi: "https://raw.githubusercontent.com/SaurabhKaperwan/CSX/builds/CS.json",
  french: "https://raw.githubusercontent.com/mouradchaouche/cloudstream-frenchrepo/main/repo.json",
  italian: "https://raw.githubusercontent.com/Gian-Fr/ItalianProvider/builds/repo.json",
};

export function normalizeRepositoryUrl(raw: string): string {
  const value = raw.trim();
  if (!value) throw new ValidationError("Repository URL is required");
  if (value.startsWith("/")) {
    if (value !== "/repo/repository.json") {
      throw new ValidationError(
        "Local repositories are limited to the built-in /repo/repository.json path",
      );
    }
    return value;
  }
  const shortcode = REPOSITORY_SHORTCODES[value.toLowerCase()];
  if (shortcode) return shortcode;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError("Repository URL must be an HTTPS URL or a known short code");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ValidationError("Repository URL must use HTTP(S)");
  }
  if (url.username || url.password) {
    throw new ValidationError("Repository URLs cannot contain credentials");
  }
  // GitHub's raw host serves the same repository file with and without the
  // `/refs/heads/` segment; canonicalising avoids duplicate repositories.
  if (url.hostname === "raw.githubusercontent.com") {
    if (url.pathname.includes("/refs/heads/")) {
      url.pathname = url.pathname.replace("/refs/heads/", "/");
    }
    // GitHub owner and repository names are case-insensitive, so two index
    // entries that differ only by case must resolve to one repository.
    const segments = url.pathname.split("/");
    if (segments.length >= 3) {
      segments[1] = segments[1].toLowerCase();
      segments[2] = segments[2].toLowerCase();
      url.pathname = segments.join("/");
    }
  }
  url.hash = "";
  return url.toString();
}

export function pluginKeyFor(manifest: WebPluginManifest): string {
  return manifest.id;
}

export function validateManifestInput(input: unknown): WebPluginManifest {
  return webPluginManifestSchema.parse(input);
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join(".") || "manifest"}: ${issue.message}`)
    .join("; ");
}
