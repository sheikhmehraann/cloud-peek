import { z } from "zod";
import {
  route,
  jsonResponse,
  assertSameOrigin,
  requireAdmin,
  parseJson,
  adminProtectionEnabled,
} from "@/lib/api";
import { listPublicProviders } from "@/lib/providers/service";
import { setProviderEnabled } from "@/lib/db/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return route(async () => {
    const data = await listPublicProviders();
    return jsonResponse({ ...data, adminProtected: adminProtectionEnabled() });
  });
}

const patchSchema = z.object({
  id: z.string().min(2).max(100),
  enabled: z.boolean(),
});

export async function PATCH(request: Request) {
  return route(async () => {
    assertSameOrigin(request);
    requireAdmin(request);
    const body = patchSchema.parse(await parseJson(request));
    await setProviderEnabled(body.id, body.enabled);
    const data = await listPublicProviders();
    return jsonResponse({ ...data, adminProtected: adminProtectionEnabled() });
  });
}
