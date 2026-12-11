import { z } from "zod";
import { route, jsonResponse, assertSameOrigin, parseJson } from "@/lib/api";
import { getProfileIdOptional, getOrCreateProfileId } from "@/lib/session";
import {
  addFavorite,
  clearFavorites,
  removeFavorite,
} from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const favoriteSchema = z.object({
  mediaKey: z.string().min(3).max(4096),
  title: z.string().trim().min(1).max(300),
  type: z.enum(["movie", "series"]),
  poster: z.string().max(2048).nullable().optional(),
  providerId: z.string().max(100).nullable().optional(),
  providerName: z.string().max(200).nullable().optional(),
  year: z.number().int().min(1888).max(2200).nullable().optional(),
});

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    const body = favoriteSchema.parse(await parseJson(request));
    const profileId = await getOrCreateProfileId();
    await addFavorite(profileId, {
      mediaKey: body.mediaKey,
      title: body.title,
      type: body.type,
      poster: body.poster ?? null,
      providerId: body.providerId ?? null,
      providerName: body.providerName ?? null,
      year: body.year ?? null,
    });
    return jsonResponse({ ok: true });
  });
}

export async function DELETE(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    const profileId = await getProfileIdOptional();
    if (!profileId) return jsonResponse({ ok: true });
    const url = new URL(request.url);
    if (url.searchParams.get("all") === "1") {
      await clearFavorites(profileId);
      return jsonResponse({ ok: true, cleared: "favorites" });
    }
    const key = url.searchParams.get("key") ?? "";
    if (key.length < 3 || key.length > 4096) {
      return jsonResponse({ error: "Key is required", code: "invalid_request" }, 400);
    }
    await removeFavorite(profileId, key);
    return jsonResponse({ ok: true });
  });
}
