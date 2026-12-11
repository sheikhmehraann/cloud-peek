import { z } from "zod";
import { route, jsonResponse } from "@/lib/api";
import { getPlayback } from "@/lib/providers/service";
import { getProfileIdOptional } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  key: z.string().min(3).max(4096),
  season: z.coerce.number().int().min(0).max(500).optional(),
  episode: z.coerce.number().int().min(0).max(5000).optional(),
});

export async function GET(request: Request) {
  return route(async () => {
    const url = new URL(request.url);
    const parsed = querySchema.parse({
      key: url.searchParams.get("key") ?? "",
      season: url.searchParams.get("season") ?? undefined,
      episode: url.searchParams.get("episode") ?? undefined,
    });
    const profileId = await getProfileIdOptional();
    const playback = await getPlayback(
      parsed.key,
      parsed.season ?? null,
      parsed.episode ?? null,
      profileId,
    );
    return jsonResponse(playback);
  });
}
