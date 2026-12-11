import { route, jsonResponse, adminProtectionEnabled } from "@/lib/api";
import {
  listInstalledPlugins,
  listRepositories,
} from "@/lib/db/queries";
import { getDb } from "@/lib/db";
import { getAppVersion, getSiteUrl } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return route(async () => {
    const db = await getDb();
    const [repositories, plugins] = await Promise.all([
      listRepositories(),
      listInstalledPlugins(false),
    ]);
    return jsonResponse({
      version: getAppVersion(),
      siteUrl: getSiteUrl(),
      database: db.dialect,
      repositories: repositories.length,
      plugins: plugins.length,
      adminProtected: adminProtectionEnabled(),
      cloudRun: process.env.K_SERVICE ?? null,
      region: process.env.GOOGLE_CLOUD_REGION ?? process.env.FUNCTION_REGION ?? null,
    });
  });
}
