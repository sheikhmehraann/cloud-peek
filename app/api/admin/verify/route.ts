import { route, jsonResponse, assertSameOrigin, requireAdmin } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    return jsonResponse({ ok: true });
  });
}
