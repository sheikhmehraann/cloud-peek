import { route, jsonResponse } from "@/lib/api";
import { getProfileIdOptional } from "@/lib/session";
import {
  continueWatching,
  listFavorites,
  listHistory,
} from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return route(async () => {
    const profileId = await getProfileIdOptional();
    if (!profileId) {
      return jsonResponse({ history: [], favorites: [], continue: [] });
    }
    const [history, favorites, continueItems] = await Promise.all([
      listHistory(profileId, 100),
      listFavorites(profileId),
      continueWatching(profileId, 20),
    ]);
    return jsonResponse({ history, favorites, continue: continueItems });
  });
}
