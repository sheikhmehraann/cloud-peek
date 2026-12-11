import { route, jsonResponse } from "@/lib/api";
import { getHome } from "@/lib/providers/service";
import { getProfileIdOptional } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return route(async () => {
    const profileId = await getProfileIdOptional();
    const data = await getHome(profileId);
    return jsonResponse(data);
  });
}
