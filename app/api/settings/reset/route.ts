import { route, jsonResponse, assertSameOrigin } from "@/lib/api";
import { getProfileIdOptional, rotateProfileId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    const oldId = await getProfileIdOptional();
    await rotateProfileId(oldId);
    return jsonResponse({ ok: true, message: "Local profile reset" });
  });
}
