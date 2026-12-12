import { z } from "zod";
import { route, jsonResponse } from "@/lib/api";
import { browseCatalogue } from "@/lib/providers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  type: z.enum(["movie", "series"]).default("movie"),
  sort: z.enum(["popular", "top", "new"]).default("popular"),
  genre: z.string().trim().min(1).max(40).optional(),
  page: z.coerce.number().int().min(1).max(200).default(1),
});

export async function GET(request: Request) {
  return route(async () => {
    const url = new URL(request.url);
    const parsed = querySchema.parse({
      type: url.searchParams.get("type") ?? undefined,
      sort: url.searchParams.get("sort") ?? undefined,
      genre: url.searchParams.get("genre") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
    });
    const page = await browseCatalogue({
      type: parsed.type,
      sort: parsed.sort,
      genre: parsed.genre ?? null,
      page: parsed.page,
    });
    return jsonResponse(page);
  });
}
