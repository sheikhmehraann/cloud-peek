import {
  route,
  jsonResponse,
  assertSameOrigin,
  requireAdmin,
  requestOrigin,
} from "@/lib/api";
import { startCommunitySync } from "@/lib/plugins/sync-all";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const communitySync = await startCommunitySync(requestOrigin(request), {
      force: true,
      autoInstall: true,
    });
    return jsonResponse({ communitySync });
  });
}
