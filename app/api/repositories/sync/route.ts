import { z } from "zod";
import {
  route,
  jsonResponse,
  assertSameOrigin,
  requireAdmin,
  parseJson,
  requestOrigin,
} from "@/lib/api";
import { getRepository, updateRepository } from "@/lib/db/queries";
import { syncRepository } from "@/lib/plugins/repository";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ id: z.string().min(1).max(100) });

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const body = schema.parse(await parseJson(request));
    const repository = await getRepository(body.id);
    if (!repository) throw new AppError("Repository not found", 404, "not_found");

    const synced = await syncRepository(repository.url, requestOrigin(request));
    await updateRepository(repository.id, {
      name: synced.repository.name,
      description: synced.repository.description ?? null,
      iconUrl: synced.repository.iconUrl ?? null,
      catalogJson: JSON.stringify(synced.catalog),
    });

    return jsonResponse({
      id: repository.id,
      catalog: synced.catalog,
      warnings: synced.catalog.warnings,
    });
  });
}
