import { z } from "zod";
import { route, jsonResponse } from "@/lib/api";
import { getMediaDetails } from "@/lib/providers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  key: z.string().min(3).max(4096),
});

export async function GET(request: Request) {
  return route(async () => {
    const url = new URL(request.url);
    const parsed = querySchema.parse({ key: url.searchParams.get("key") ?? "" });
    const media = await getMediaDetails(parsed.key);
    return jsonResponse({ media });
  });
}
