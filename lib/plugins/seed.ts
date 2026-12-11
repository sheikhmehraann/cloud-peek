import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  formatZodError,
  webPluginManifestSchema,
  type WebPluginManifest,
} from "@/lib/plugins/schema";
import { compilePlugin } from "@/lib/plugins/sandbox";
import { DEFAULT_REPOSITORY_URL } from "@/lib/db";
import {
  getAppSetting,
  listInstalledPlugins,
  saveInstalledPlugin,
  setAppSetting,
} from "@/lib/db/queries";
import { errorMessage } from "@/lib/errors";

const SEED_FLAG = "official_plugin_seeded";
const MANIFEST_FILE = "repo/open-movies.webplugin.json";
const CODE_FILE = "repo/open-movies.plugin.js";

async function readPublicFile(relative: string): Promise<string | null> {
  const root = path.resolve(process.cwd(), "public");
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

async function loadOfficialManifest(): Promise<{
  manifest: WebPluginManifest;
  code: string;
} | null> {
  const manifestText = await readPublicFile(MANIFEST_FILE);
  if (!manifestText) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(manifestText);
  } catch {
    return null;
  }
  const parsed = webPluginManifestSchema.safeParse(raw);
  if (!parsed.success) {
    console.warn(`[plugins] official manifest is invalid: ${formatZodError(parsed.error)}`);
    return null;
  }
  const manifest = parsed.data;

  const code = await readPublicFile(CODE_FILE);
  if (!code) return null;
  if (manifest.sha256) {
    const digest = createHash("sha256").update(code, "utf8").digest("hex");
    if (digest !== manifest.sha256) {
      console.warn("[plugins] official plugin checksum does not match its manifest; skipping seed");
      return null;
    }
  }
  compilePlugin(code, manifest);
  return { manifest, code };
}

/**
 * Installs the first-party "Open Movies" provider on first boot (and refreshes
 * it when the bundled checksum changes) so a fresh deployment can search and
 * stream plugin content immediately. Respects an existing install: if the
 * plugin is present with the same checksum it is left untouched, and a plugin
 * the user disabled stays disabled.
 */
let seedRun: Promise<void> | null = null;
let seededThisProcess = false;

export async function ensureOfficialPlugin(): Promise<void> {
  if (seededThisProcess) return;
  if (seedRun) return seedRun;

  seedRun = (async () => {
    try {
      const loaded = await loadOfficialManifest();
      if (!loaded) return;
      const { manifest, code } = loaded;
      const fingerprint = manifest.sha256 ?? manifest.version;

      if ((await getAppSetting(SEED_FLAG)) === fingerprint) {
        seededThisProcess = true;
        return;
      }

      const installed = await listInstalledPlugins(true);
      const existing = installed.find((plugin) => plugin.id === manifest.id);
      // Keep the official plugin current when the bundled version changes.
      // saveInstalledPlugin preserves the user's enabled/disabled choice.
      await saveInstalledPlugin({
        id: manifest.id,
        repositoryUrl: DEFAULT_REPOSITORY_URL,
        manifestJson: JSON.stringify(manifest),
        code,
      });
      await setAppSetting(SEED_FLAG, fingerprint);
      seededThisProcess = true;
      if (!existing) {
        console.log(`[plugins] seeded official plugin: ${manifest.name} v${manifest.version}`);
      }
    } catch (error) {
      console.warn(`[plugins] could not seed the official plugin: ${errorMessage(error)}`);
    }
  })().finally(() => {
    seedRun = null;
  });

  return seedRun;
}
