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
  addRepository,
  getRepository,
  listRepositories,
  removeRepository,
  updateRepository,
  type RepositoryEntry,
} from "@/lib/db/queries";
import {
  normalizeRepositoryUrl,
  parseStoredCatalog,
  syncRepository,
} from "@/lib/plugins/repository";
import {
  dismissCommunityRepository,
  ensureCommunityRepositoriesOnce,
  restoreCommunityRepository,
} from "@/lib/plugins/community";
import {
  installCompatiblePlugins,
  maybeStartCommunitySync,
} from "@/lib/plugins/sync-all";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OFFICIAL_URL = "/repo/repository.json";
const OFFICIAL_STALE_MS = 10 * 60 * 1000;
const MAX_REPOSITORIES = 500;

function presentRepository(row: RepositoryEntry, syncError: string | null = null) {
  const catalog = parseStoredCatalog(row.catalogJson);
  return {
    id: row.id,
    url: row.url,
    name: row.name,
    description: row.description,
    iconUrl: row.iconUrl,
    lastSyncedAt: row.lastSyncedAt,
    syncError: syncError ?? row.syncError,
    catalog,
  };
}

async function loadWithOfficialSync(origin: string) {
  const rows = await listRepositories();
  const output = [];
  for (const row of rows) {
    let current = row;
    let syncError: string | null = null;
    const stale =
      !current.lastSyncedAt || Date.now() - current.lastSyncedAt > OFFICIAL_STALE_MS;
    if (current.url === OFFICIAL_URL && (stale || !current.catalogJson)) {
      try {
        const synced = await syncRepository(current.url, origin);
        await updateRepository(current.id, {
          name: synced.repository.name,
          description: synced.repository.description ?? null,
          iconUrl: synced.repository.iconUrl ?? null,
          catalogJson: JSON.stringify(synced.catalog),
        });
        current = (await getRepository(current.id)) ?? current;
      } catch (error) {
        syncError = error instanceof Error ? error.message : "Repository sync failed";
      }
    }
    output.push(presentRepository(current, syncError));
  }
  return output;
}

export async function GET(request: Request) {
  return route(async () => {
    const origin = requestOrigin(request);
    let communityError: string | null = null;
    try {
      await ensureCommunityRepositoriesOnce();
    } catch (error) {
      communityError = error instanceof Error ? error.message : "Community import failed";
    }
    const communitySync = await maybeStartCommunitySync(origin);
    const repositories = await loadWithOfficialSync(origin);
    return jsonResponse({
      repositories,
      communitySync,
      communityError,
      adminProtected: adminProtectionEnabled(),
    });
  });
}

const addSchema = z.object({
  url: z.string().trim().min(3).max(2048),
});

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const body = addSchema.parse(await parseJson(request));
    const normalized = normalizeRepositoryUrl(body.url);
    await restoreCommunityRepository(normalized);
    const existingRows = await listRepositories();
    if (
      existingRows.length >= MAX_REPOSITORIES &&
      !existingRows.some((row) => row.url === normalized)
    ) {
      throw new AppError(
        `Repository limit reached (${MAX_REPOSITORIES})`,
        409,
        "repository_limit",
      );
    }
    const origin = requestOrigin(request);
    const synced = await syncRepository(normalized, origin);
    const repositoryId = await addRepository({
      url: normalized,
      name: synced.repository.name,
      description: synced.repository.description ?? null,
      iconUrl: synced.repository.iconUrl ?? null,
      catalogJson: JSON.stringify(synced.catalog),
    });
    await installCompatiblePlugins(repositoryId, synced.catalog, origin).catch(() => 0);
    const repositories = await loadWithOfficialSync(origin);
    return jsonResponse({ repositories, catalog: synced.catalog, adminProtected: adminProtectionEnabled() }, 201);
  });
}

export async function DELETE(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!id) throw new AppError("Repository id is required", 400, "invalid_request");
    const repository = await getRepository(id);
    if (!repository) throw new AppError("Repository not found", 404, "not_found");
    if (repository.url === OFFICIAL_URL) {
      throw new AppError("The official repository cannot be removed", 400, "official_repository");
    }
    await removeRepository(id);
    await dismissCommunityRepository(repository.url);
    return jsonResponse({ ok: true });
  });
}
