import { z } from "zod";
import { route, jsonResponse, assertSameOrigin, parseJson } from "@/lib/api";
import { getProfileIdOptional, getOrCreateProfileId } from "@/lib/session";
import {
  deleteHistoryEntry,
  clearHistory,
  upsertHistory,
} from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const historySchema = z.object({
  mediaKey: z.string().min(3).max(4096),
  title: z.string().trim().min(1).max(300),
  type: z.enum(["movie", "series"]),
  poster: z.string().max(2048).nullable().optional(),
  providerId: z.string().max(100).nullable().optional(),
  providerName: z.string().max(200).nullable().optional(),
  season: z.number().int().min(0).max(500).default(0),
  episode: z.number().int().min(0).max(5000).default(0),
  episodeTitle: z.string().max(300).nullable().optional(),
  position: z.number().finite().min(0).max(2_592_000),
  duration: z.number().finite().min(0).max(2_592_000),
});

export async function PUT(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    const body = historySchema.parse(await parseJson(request));
    const profileId = await getOrCreateProfileId();
    const completed =
      body.duration > 0 &&
      (body.position / body.duration >= 0.95 || body.position >= body.duration - 30);
    await upsertHistory(profileId, {
      ...body,
      poster: body.poster ?? null,
      episodeTitle: body.episodeTitle ?? null,
      completed,
    });
    return jsonResponse({ ok: true, completed });
  });
}

export async function DELETE(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    const profileId = await getProfileIdOptional();
    if (!profileId) return jsonResponse({ ok: true });
    const url = new URL(request.url);
    if (url.searchParams.get("all") === "1") {
      await clearHistory(profileId);
      return jsonResponse({ ok: true, cleared: "history" });
    }
    const parsed = z
      .object({
        key: z.string().min(3).max(4096),
        season: z.coerce.number().int().min(0).max(500).default(0),
        episode: z.coerce.number().int().min(0).max(5000).default(0),
      })
      .parse({
        key: url.searchParams.get("key") ?? "",
        season: url.searchParams.get("season") ?? "0",
        episode: url.searchParams.get("episode") ?? "0",
      });
    await deleteHistoryEntry(profileId, parsed.key, parsed.season, parsed.episode);
    return jsonResponse({ ok: true });
  });
}
