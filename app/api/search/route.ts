import { z } from "zod";
import { route, jsonResponse } from "@/lib/api";
import { searchAll } from "@/lib/providers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  q: z.string().trim().min(1, "Search query is required").max(120),
  page: z.coerce.number().int().min(1).max(50).default(1),
  type: z.enum(["all", "movie", "series"]).default("all"),
});

export async function GET(request: Request) {
  return route(async () => {
    const url = new URL(request.url);
    const parsed = querySchema.parse({
      q: url.searchParams.get("q") ?? "",
      page: url.searchParams.get("page") ?? "1",
      type: url.searchParams.get("type") ?? "all",
    });
    const data = await searchAll(parsed.q, parsed.page, parsed.type);
    return jsonResponse({ ...data, query: parsed.q, page: parsed.page, type: parsed.type });
  });
}
