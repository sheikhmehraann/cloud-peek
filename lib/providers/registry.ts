import "server-only";
import { internetArchiveProvider } from "@/lib/providers/internet-archive";
import { nasaProvider } from "@/lib/providers/nasa";
import { tedProvider } from "@/lib/providers/ted";
import { wikimediaProvider } from "@/lib/providers/wikimedia";
import { peerTubeProvider } from "@/lib/providers/peertube";
import { appleTvProvider } from "@/lib/providers/apple-tv";
import { stremioProvider } from "@/lib/providers/stremio";
import { localFilesProvider } from "@/lib/providers/local";
import { createPluginProvider } from "@/lib/plugins/provider";
import { ensureOfficialPlugin } from "@/lib/plugins/seed";
import { ensureCommunityRepositoriesOnce } from "@/lib/plugins/community";
import { ensureDefaultAddons } from "@/lib/addons/registry";
import { listInstalledPlugins, getDisabledProviderIds } from "@/lib/db/queries";
import type { Provider } from "@/lib/providers/types";
import { errorMessage } from "@/lib/errors";

const BUILTIN_PROVIDERS: Provider[] = [
  localFilesProvider,
  stremioProvider,
  internetArchiveProvider,
  appleTvProvider,
  wikimediaProvider,
  peerTubeProvider,
  nasaProvider,
  tedProvider,
];

interface RegistrySnapshot {
  signature: string;
  providers: Provider[];
  errors: Record<string, string>;
  disabledIds: string[];
}

interface RegistryGlobal {
  snapshot?: RegistrySnapshot;
}

const globalForRegistry = globalThis as unknown as { __cloudPeekRegistry?: RegistryGlobal };
const registryGlobal: RegistryGlobal = (globalForRegistry.__cloudPeekRegistry ??= {});

async function buildSnapshot(): Promise<RegistrySnapshot> {
  // Import the community directory on the first request so repositories are
  // present by default even before the Providers page is opened.
  void ensureCommunityRepositoriesOnce().catch((error) => {
    console.warn(`[plugins] community import failed: ${errorMessage(error)}`);
  });
  void ensureDefaultAddons().catch((error) => {
    console.warn(`[addons] default import failed: ${errorMessage(error)}`);
  });
  await ensureOfficialPlugin();
  const [installed, disabledIds] = await Promise.all([
    listInstalledPlugins(true),
    getDisabledProviderIds(),
  ]);
  const signature = [
    ...BUILTIN_PROVIDERS.map((provider) => provider.manifest.id),
    ...installed.map((plugin) => `${plugin.id}:${plugin.updatedAt}:${plugin.enabled ? 1 : 0}`),
  ].join("|");

  if (registryGlobal.snapshot?.signature === signature) {
    const snapshot = registryGlobal.snapshot;
    snapshot.disabledIds = disabledIds;
    return snapshot;
  }

  const providers: Provider[] = [...BUILTIN_PROVIDERS];
  const errors: Record<string, string> = {};

  for (const installedPlugin of installed) {
    if (!installedPlugin.enabled) continue;
    try {
      const provider = createPluginProvider(installedPlugin);
      providers.push(provider);
    } catch (error) {
      errors[installedPlugin.id] = errorMessage(error);
    }
  }

  const snapshot: RegistrySnapshot = { signature, providers, errors, disabledIds };
  registryGlobal.snapshot = snapshot;
  return snapshot;
}

export async function getProviderRegistry(): Promise<{
  allProviders: Provider[];
  activeProviders: Provider[];
  errors: Record<string, string>;
  disabledIds: string[];
  signature: string;
}> {
  const snapshot = await buildSnapshot();
  return {
    allProviders: snapshot.providers,
    activeProviders: snapshot.providers.filter(
      (provider) => !snapshot.disabledIds.includes(provider.manifest.id),
    ),
    errors: snapshot.errors,
    disabledIds: snapshot.disabledIds,
    signature: snapshot.signature,
  };
}

export async function getActiveProvider(providerId: string): Promise<Provider> {
  const { activeProviders } = await getProviderRegistry();
  const provider = activeProviders.find((entry) => entry.manifest.id === providerId);
  if (!provider) {
    throw new Error(`Provider ${providerId} is not installed or is disabled`);
  }
  return provider;
}

export async function getAnyProvider(providerId: string): Promise<Provider | null> {
  const { allProviders } = await getProviderRegistry();
  return allProviders.find((entry) => entry.manifest.id === providerId) ?? null;
}

export function invalidateProviderRegistry(): void {
  registryGlobal.snapshot = undefined;
}
